/**
 * 秋招面试：题目、选项、紧张值和结果页都放在 HTML 层。
 * 界面只负责显示与收集操作；紧张值、红线封锁和深呼吸结果都在 core/interview.ts。
 */
import type { InterviewOutcome } from '../core/interview';
import type {
  InterviewAnswerPayload,
  InterviewBreathePayload,
  InterviewStartPayload,
} from '../bus';
import { audio } from '../game/Audio';

export interface InterviewHandlers {
  onAnswer: (answer: InterviewAnswerPayload) => void;
  onBreathe: (payload: InterviewBreathePayload) => void;
  onDone: () => void;
}

const PIXEL_FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class Interview {
  private readonly layer: HTMLDivElement;
  private readonly stage: HTMLDivElement;
  private readonly handlers: InterviewHandlers;
  private active = false;
  private phase: 'round' | 'result' = 'round';
  private round: InterviewStartPayload | null = null;
  private inputLockedUntil = 0;
  private lastTension = 0;
  private hasRendered = false;
  private canFinish = false;
  private finishTimer = 0;

  constructor(parent: HTMLElement, handlers: InterviewHandlers) {
    this.handlers = handlers;
    this.layer = document.createElement('div');
    this.layer.className = 'interview-layer hidden';
    this.stage = document.createElement('div');
    this.stage.className = 'interview-stage';
    this.stage.style.fontFamily = PIXEL_FONT;
    this.layer.appendChild(this.stage);
    parent.appendChild(this.layer);

    window.addEventListener('keydown', this.handleKeyDown);
    this.layer.addEventListener('pointerdown', this.handlePointerDown);
  }

  /** 显示一道题；新题锁 0.5 秒，深呼吸后锁 0.45 秒 */
  showRound(payload: InterviewStartPayload): void {
    this.reveal();
    this.clearFinishTimer();
    this.phase = 'round';
    this.round = payload;
    this.canFinish = false;
    this.inputLockedUntil = performance.now() + (payload.breath ? 450 : 500);
    this.renderRound(payload);
  }

  /** 显示评级结果，等玩家点「继续」后交回场景 */
  showResult(outcome: InterviewOutcome): void {
    this.reveal();
    this.clearFinishTimer();
    this.phase = 'result';
    this.canFinish = false;
    this.inputLockedUntil = 0;
    this.renderResult(outcome);
    this.finishTimer = window.setTimeout(() => {
      this.canFinish = true;
    }, 800);
  }

  hide(): void {
    this.active = false;
    this.clearFinishTimer();
    this.layer.classList.add('hidden');
    this.stage.innerHTML = '';
    this.round = null;
    this.inputLockedUntil = 0;
    this.lastTension = 0;
    this.hasRendered = false;
  }

  private reveal(): void {
    this.active = true;
    this.layer.classList.remove('hidden');
  }

  private clearFinishTimer(): void {
    if (this.finishTimer) {
      window.clearTimeout(this.finishTimer);
      this.finishTimer = 0;
    }
  }

  private isInputLocked(): boolean {
    return performance.now() < this.inputLockedUntil;
  }

  private renderRound(payload: InterviewStartPayload): void {
    const { round, breath, mood, breathPercent } = payload;
    const high = round.tension >= round.blockAt;
    const startTension = this.hasRendered ? this.lastTension : round.tension;
    if (high && startTension < round.blockAt) audio.playSfx('interview_tension');
    this.lastTension = round.tension;
    this.hasRendered = true;

    const options = round.options
      .map((option, index) => {
        if (option.locked) {
          return `
            <button class="iv-option locked" type="button" disabled>
              <span class="iv-idx">${index + 1}</span>
              <span class="iv-label">${escapeHtml(option.label)}</span>
              <span class="iv-locked-hint">${escapeHtml(option.lockedHint ?? '条件不足，选不了')}</span>
            </button>`;
        }
        if (option.blocked) {
          return `
            <button class="iv-option blocked" type="button" disabled>
              <span class="iv-idx">${index + 1}</span>
              <span class="iv-label">${escapeHtml(option.label)}</span>
              <span class="iv-blocked-hint">太紧张，说不出口</span>
            </button>`;
        }
        return `
          <button class="iv-option" type="button" data-id="${escapeHtml(option.id)}">
            <span class="iv-idx">${index + 1}</span>
            <span class="iv-label">${escapeHtml(option.label)}</span>
          </button>`;
      })
      .join('');

    let breathResult = '';
    if (breath) {
      const deltaText = breath.delta > 0 ? `+${breath.delta}` : String(breath.delta);
      breathResult = `<span class="iv-breath-result ${breath.ok ? 'calm' : 'panic'}">${
        breath.ok ? '稳住了' : '更慌了'
      } ${deltaText}</span>`;
    }

    const blockedExists = round.options.some((option) => option.blocked);
    const tensionNote = blockedExists
      ? '过了红线：最好的那句到了嘴边，说不出口。'
      : round.slip
        ? '太紧张了，有一句话说乱了。'
        : '';

    const exhausted = round.breathsLeft <= 0;
    const breathLabel = exhausted ? '深呼吸用完了' : `深呼吸 · 还剩 ${round.breathsLeft} 次`;
    const breathNote = exhausted
      ? '剩下的只能靠自己了'
      : `心态 ${mood}：${breathPercent}% 稳住，${100 - breathPercent}% 更慌`;
    const breathNote2 = '每答一题会更紧张，过了红线就说不出最好的那句';

    this.stage.innerHTML = `
      <div class="iv-top">
        <span>秋招面试 · 第 ${round.index + 1} / ${round.total} 问</span>
        <span>紧张值 <b class="iv-tension-value${high ? ' high' : ''}">${round.tension}</b>${breathResult}</span>
      </div>
      <div class="iv-tension">
        <span class="iv-tension-fill${high ? ' high' : round.tension >= 45 ? ' mid' : ''}"></span>
        <span class="iv-tension-line" style="left:${round.blockAt}%"></span>
      </div>
      <div class="iv-ask">${escapeHtml(round.ask)}</div>
      <div class="iv-tension-note">${tensionNote}</div>
      <div class="iv-options">${options}</div>
      <div class="iv-foot">
        <button class="iv-breath" type="button"${exhausted ? ' disabled' : ''}>
          <span class="iv-breath-key">D</span>
          <span class="iv-breath-label">${breathLabel}</span>
        </button>
        <div class="iv-breath-notes">
          <span class="iv-breath-note-line">${breathNote}</span>
          <span class="iv-breath-note-line">${breathNote2}</span>
        </div>
      </div>`;

    const fill = this.stage.querySelector<HTMLElement>('.iv-tension-fill');
    if (fill) {
      fill.style.transition = 'none';
      fill.style.width = `${startTension}%`;
      window.requestAnimationFrame(() => {
        fill.style.transition = '';
        fill.style.width = `${round.tension}%`;
      });
    }
  }

  private renderResult(outcome: InterviewOutcome): void {
    const answers = outcome.answers
      .map(
        (answer, index) => `
        <div class="iv-answer">
          <div class="iv-answer-ask">${index + 1}. ${escapeHtml(answer.ask)}</div>
          <div class="iv-answer-choice">你答：${escapeHtml(answer.choice)}</div>
          <div class="iv-answer-tip">${escapeHtml(answer.tip)}</div>
        </div>`,
      )
      .join('');

    const breathCount = outcome.breaths.length;
    const calmCount = outcome.breaths.filter(Boolean).length;
    const missed = outcome.missedBest > 0
      ? ` · 有 ${outcome.missedBest} 题，最好的那句因为太紧张没说出口`
      : '';
    const meta = `得分 ${outcome.score} · 深呼吸 ${breathCount} 次，稳住 ${calmCount} 次${missed}`;

    this.stage.innerHTML = `
      <div class="iv-result">
        <div class="iv-result-head">
          <span class="iv-result-kicker">面试结束 · 共 ${outcome.answers.length} 问</span>
          <span class="iv-grade iv-grade-${outcome.grade}">${escapeHtml(outcome.title)}</span>
        </div>
        <div class="iv-result-meta">${meta}</div>
        <div class="iv-result-feedback">${escapeHtml(outcome.feedback)}</div>
        <div class="iv-result-advice"><b>现实面试建议</b>${escapeHtml(outcome.advice)}</div>
        <div class="iv-answer-scroll">${answers}</div>
        <button class="iv-continue" type="button">继续（D）</button>
      </div>`;
  }

  private triggerBreathe(): void {
    if (this.phase !== 'round' || !this.round || this.isInputLocked()) return;
    if (this.round.round.breathsLeft <= 0) return;
    this.inputLockedUntil = performance.now() + 450;
    this.handlers.onBreathe({ eventId: this.round.eventId });
  }

  private answer(optionId: string): void {
    if (this.phase !== 'round' || !this.round || this.isInputLocked()) return;
    // 交回场景后本题结束，避免连续点击重复作答
    this.phase = 'result';
    this.handlers.onAnswer({ optionId });
  }

  private finish(): void {
    if (this.phase !== 'result' || !this.canFinish) return;
    this.canFinish = false;
    this.handlers.onDone();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    const key = event.key.toLowerCase();
    if (this.phase === 'result') {
      if (key === 'd') this.finish();
      return;
    }
    if (this.isInputLocked()) return;
    if (key === 'd') {
      event.preventDefault();
      this.triggerBreathe();
      return;
    }
    if (key === '1' || key === '2' || key === '3') {
      const option = this.round?.round.options[Number(key) - 1];
      if (option && !option.locked && !option.blocked) {
        event.preventDefault();
        this.answer(option.id);
      }
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.active) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (this.phase === 'result') {
      if (target.closest('.iv-continue')) this.finish();
      return;
    }

    if (this.isInputLocked()) return;

    if (target.closest('.iv-breath')) {
      event.preventDefault();
      this.triggerBreathe();
      return;
    }

    const option = target.closest<HTMLElement>('.iv-option');
    if (
      option &&
      !option.classList.contains('locked') &&
      !option.classList.contains('blocked') &&
      option.dataset.id
    ) {
      this.answer(option.dataset.id);
    }
  };
}
