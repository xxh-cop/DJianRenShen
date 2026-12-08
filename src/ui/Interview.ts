/**
 * 秋招面试：题目、选项、紧张值和结果页都放在 HTML 层。
 * 选项是文字密集内容，HTML 能给出更清晰的字号与换行；
 * 「按住 D 深呼吸」既支持键盘，也支持按住界面上的呼吸条（手机）。
 * Phaser 场景只负责暂停主场景、维护 core 里的答题会话与写回结果。
 */
import type { InterviewOutcome } from '../core/interview';
import type { InterviewAnswerPayload, InterviewStartPayload } from '../bus';
import { audio } from '../game/Audio';

export interface InterviewHandlers {
  onAnswer: (answer: InterviewAnswerPayload) => void;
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
  private breatheMs = 0;
  private holdStart: number | null = null;
  private raf = 0;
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
    window.addEventListener('keyup', this.handleKeyUp);
    this.layer.addEventListener('pointerdown', this.handlePointerDown);
    this.layer.addEventListener('pointerup', this.handlePointerUp);
    this.layer.addEventListener('pointercancel', this.handlePointerUp);
    this.layer.addEventListener('pointerleave', this.handlePointerUp);
  }

  /** 显示一道题；每次进入新题都会重置深呼吸计时 */
  showRound(payload: InterviewStartPayload): void {
    this.reveal();
    this.clearFinishTimer();
    this.stopBreathe();
    this.phase = 'round';
    this.round = payload;
    this.breatheMs = 0;
    this.canFinish = false;
    this.renderRound(payload);
  }

  /** 显示评级结果，等玩家点「继续」后交回场景 */
  showResult(outcome: InterviewOutcome): void {
    this.reveal();
    this.stopBreathe();
    this.clearFinishTimer();
    this.phase = 'result';
    this.canFinish = false;
    this.renderResult(outcome);
    this.finishTimer = window.setTimeout(() => {
      this.canFinish = true;
    }, 800);
  }

  hide(): void {
    this.active = false;
    this.stopBreathe();
    this.clearFinishTimer();
    this.layer.classList.add('hidden');
    this.stage.innerHTML = '';
    this.round = null;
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

  private renderRound(payload: InterviewStartPayload): void {
    const { round, slipAt } = payload;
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
        return `
          <button class="iv-option" type="button" data-id="${escapeHtml(option.id)}">
            <span class="iv-idx">${index + 1}</span>
            <span class="iv-label">${escapeHtml(option.label)}</span>
          </button>`;
      })
      .join('');

    this.stage.innerHTML = `
      <div class="iv-top">
        <span>秋招面试 · 第 ${round.index + 1} / ${round.total} 问</span>
        <span>紧张值 <b class="iv-tension-value">${round.tension}</b></span>
      </div>
      <div class="iv-tension"><span class="iv-tension-fill"></span></div>
      <div class="iv-ask">${escapeHtml(round.ask)}</div>
      ${round.slip ? '<div class="iv-slip">紧张值太高，你有一句话被说错话的版本替换了。</div>' : ''}
      <div class="iv-options">${options}</div>
      <div class="iv-foot">
        <button class="iv-breath" type="button">
          <span class="iv-breath-key">D</span>
          <span>按住深呼吸</span>
        </button>
        <span class="iv-foot-note">紧张值 ${slipAt} 以上容易说错话</span>
      </div>`;
    this.paintTension();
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

    this.stage.innerHTML = `
      <div class="iv-result">
        <div class="iv-result-head">
          <span class="iv-result-kicker">面试结束 · 共 ${outcome.answers.length} 问</span>
          <span class="iv-grade iv-grade-${outcome.grade}">${escapeHtml(outcome.title)}</span>
        </div>
        <div class="iv-result-meta">得分 ${outcome.score} · 结束时紧张值 ${outcome.tension}</div>
        <div class="iv-result-feedback">${escapeHtml(outcome.feedback)}</div>
        <div class="iv-result-advice"><b>现实面试建议</b>${escapeHtml(outcome.advice)}</div>
        <div class="iv-answer-scroll">${answers}</div>
        <button class="iv-continue" type="button">继续（D）</button>
      </div>`;
  }

  /** 当前紧张值：题面值减去深呼吸降低的部分，只用于显示 */
  private tensionNow(): number {
    if (!this.round) return 0;
    const breathe = (this.currentBreatheMs() / 1000) * this.round.breathePerSecond;
    return Math.max(0, Math.min(100, Math.round(this.round.round.tension - breathe)));
  }

  private currentBreatheMs(): number {
    return (
      this.breatheMs + (this.holdStart !== null ? performance.now() - this.holdStart : 0)
    );
  }

  private paintTension(): void {
    if (!this.round) return;
    const value = this.tensionNow();
    if (value >= (this.round.slipAt ?? 70) && Date.now() % 1600 < 40) audio.playSfx('interview_tension');
    const slipAt = this.round.slipAt;
    const fill = this.stage.querySelector<HTMLElement>('.iv-tension-fill');
    if (fill) {
      fill.style.width = `${value}%`;
      fill.classList.toggle('high', value >= slipAt);
      fill.classList.toggle('mid', value >= 45 && value < slipAt);
    }
    const label = this.stage.querySelector<HTMLElement>('.iv-tension-value');
    if (label) {
      label.textContent = String(value);
      label.classList.toggle('high', value >= slipAt);
    }
  }

  private startBreathe(): void {
    if (this.phase !== 'round' || this.holdStart !== null) return;
    this.holdStart = performance.now();
    this.stage.querySelector('.iv-breath')?.classList.add('holding');
    const tick = (): void => {
      if (this.holdStart === null) return;
      this.paintTension();
      this.raf = window.requestAnimationFrame(tick);
    };
    this.raf = window.requestAnimationFrame(tick);
  }

  private stopBreathe(): void {
    if (this.holdStart !== null) {
      this.breatheMs += performance.now() - this.holdStart;
      this.holdStart = null;
    }
    if (this.raf) {
      window.cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    this.stage.querySelector('.iv-breath')?.classList.remove('holding');
    this.paintTension();
  }

  private answer(optionId: string): void {
    if (this.phase !== 'round' || !this.round) return;
    this.stopBreathe();
    const breatheMs = Math.round(this.breatheMs);
    // 交回场景后本题结束，避免连续点击重复作答
    this.phase = 'result';
    this.handlers.onAnswer({ optionId, breatheMs });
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
    if (key === 'd') {
      event.preventDefault();
      this.startBreathe();
      return;
    }
    if (key === '1' || key === '2' || key === '3') {
      const option = this.round?.round.options[Number(key) - 1];
      if (option && !option.locked) {
        event.preventDefault();
        this.answer(option.id);
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (!this.active) return;
    if (event.key.toLowerCase() === 'd') this.stopBreathe();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.active) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (this.phase === 'result') {
      if (target.closest('.iv-continue')) this.finish();
      return;
    }

    if (target.closest('.iv-breath')) {
      event.preventDefault();
      this.startBreathe();
      return;
    }

    const option = target.closest<HTMLElement>('.iv-option');
    if (option && !option.classList.contains('locked') && option.dataset.id) {
      this.answer(option.dataset.id);
    }
  };

  private readonly handlePointerUp = (): void => {
    this.stopBreathe();
  };
}
