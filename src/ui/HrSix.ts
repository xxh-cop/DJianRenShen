/**
 * HR 的 6 秒：简历滑动、6 秒计时和结果页都放在 HTML 层。
 * 简历是文字密集型内容，HTML 的排版、换行与滚动在 640×360 缩放下更清晰；
 * Phaser 场景只负责暂停主场景、接收结果并把属性变化写回 core。
 */
import type { FictionalResume, OwnResume } from '../core/resume';
import type { HrDecision, HrStartPayload } from '../bus';

const CARD_SECONDS = 6;
const INTRO_MS = 2000;
const SWITCH_MS = 320;

export type HrComplete = (decisions: HrDecision[]) => void;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class HrSix {
  private readonly layer: HTMLDivElement;
  private readonly stage: HTMLDivElement;
  private active = false;
  private phase: 'intro' | 'card' | 'own' | 'result' = 'intro';
  private cards: FictionalResume[] = [];
  private own: OwnResume | null = null;
  private decisions: HrDecision[] = [];
  private timer?: number;
  private switchTimer?: number;
  private finishTimer?: number;
  private cardLocked = false;
  private canFinish = false;
  private complete?: HrComplete;

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'hr-layer hidden';
    this.stage = document.createElement('div');
    this.stage.className = 'hr-stage';
    this.layer.appendChild(this.stage);
    parent.appendChild(this.layer);

    window.addEventListener('keydown', this.handleKeyDown);
    this.layer.addEventListener('pointerdown', this.handlePointerDown);
  }

  /** 打开 HR 小游戏；玩家看完结果页后通过 complete 交回判断 */
  show(payload: HrStartPayload, complete: HrComplete): void {
    this.reset();
    this.active = true;
    this.complete = complete;
    this.cards = payload.fictional.slice();
    this.own = payload.own;
    this.layer.classList.remove('hidden');
    this.renderIntro();
    this.timer = window.setTimeout(() => this.nextCard(), INTRO_MS);
  }

  hide(): void {
    this.active = false;
    this.clearTimers();
    this.layer.classList.add('hidden');
    this.stage.innerHTML = '';
  }

  private currentCard: FictionalResume | null = null;
  /** 展示过的虚构简历，顺序与 decisions 一致 */
  private shown: FictionalResume[] = [];

  private reset(): void {
    this.clearTimers();
    this.phase = 'intro';
    this.decisions = [];
    this.cardLocked = false;
    this.canFinish = false;
    this.cards = [];
    this.shown = [];
    this.currentCard = null;
    this.own = null;
    this.stage.innerHTML = '';
  }

  private clearTimers(): void {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    if (this.switchTimer !== undefined) window.clearTimeout(this.switchTimer);
    if (this.finishTimer !== undefined) window.clearTimeout(this.finishTimer);
    this.timer = undefined;
    this.switchTimer = undefined;
    this.finishTimer = undefined;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    if (event.key !== 'd' && event.key !== 'D') return;
    event.preventDefault();
    // B38 intro 期间忽略 D —— 等 phase='card' 才真正接受
    if (this.phase === 'intro') return;
    this.advance();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.active) return;
    const target = event.target as HTMLElement | null;
    if (this.phase === 'result') {
      // 结果页可以滚动，只有点「继续」才结束
      if (target && target.closest('.hr-continue') && this.canFinish) {
        this.finish();
      }
      return;
    }
    this.advance();
  };

  /** D / 点击：卡片阶段表示通过；自己的简历和结果页表示继续 */
  private advance(): void {
    if (this.phase === 'card') {
      this.judgeCurrent(true);
      return;
    }
    if (this.phase === 'own') {
      this.showResult();
      return;
    }
    if (this.phase === 'result' && this.canFinish) {
      this.finish();
    }
  }

  private renderIntro(): void {
    this.phase = 'intro';
    this.stage.innerHTML = `
      <div class="hr-intro">
        <div class="hr-intro-kicker">招聘会 · HR 视角</div>
        <div class="hr-intro-title">HR 的 6 秒</div>
        <div class="hr-intro-text">简历会从右边滑进来，每份只停 6 秒。</div>
        <div class="hr-intro-text">觉得合格就按 <b>D</b>，不按就自动淘汰。</div>
        <div class="hr-intro-foot">最后一份，是你自己的简历。</div>
      </div>`;
  }

  private nextCard(): void {
    const card = this.cards.shift();
    if (!card) {
      this.showOwnCard();
      return;
    }

    this.phase = 'card';
    this.cardLocked = false;
    this.currentCard = card;
    this.shown.push(card);
    this.renderCard(card);
    this.timer = window.setTimeout(() => this.judgeCurrent(false), CARD_SECONDS * 1000);
  }

  private renderCard(card: FictionalResume): void {
    this.stage.innerHTML = `
      <div class="hr-paper hr-slide">
        <div class="hr-paper-head">
          <span class="hr-name">${escapeHtml(card.name)}</span>
          <span class="hr-tag">${escapeHtml(card.tag)}</span>
        </div>
        <div class="hr-sub">${escapeHtml(card.headline)}</div>
        <div class="hr-body">${this.sectionsHtml(card.sections)}</div>
        <div class="hr-timer"><span class="hr-bar"></span></div>
        <div class="hr-hint">按 <b>D</b> / 点屏幕 = 通过 · 6 秒后自动淘汰</div>
      </div>`;
    this.startBar();
  }

  private sectionsHtml(sections: { title: string; lines: string[] }[]): string {
    return sections
      .map(
        (section) => `
        <div class="hr-section">
          <div class="hr-section-title">${escapeHtml(section.title)}</div>
          ${section.lines
            .map((line) => `<div class="hr-line">${escapeHtml(line)}</div>`)
            .join('')}
        </div>`,
      )
      .join('');
  }

  private startBar(): void {
    const bar = this.stage.querySelector<HTMLElement>('.hr-bar');
    if (!bar) return;
    // 强制一次回流，让宽度过渡从 100% 开始
    void bar.offsetWidth;
    bar.style.transition = `width ${CARD_SECONDS}s linear`;
    bar.style.width = '0%';
  }

  private judgeCurrent(passed: boolean): void {
    if (this.phase !== 'card' || this.cardLocked) return;
    this.cardLocked = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;

    const paper = this.stage.querySelector<HTMLElement>('.hr-paper');
    if (paper) {
      paper.classList.add(passed ? 'hr-verdict-pass' : 'hr-verdict-reject');
      const hint = paper.querySelector<HTMLElement>('.hr-hint');
      if (hint) hint.textContent = passed ? '你按下了通过' : '6 秒到，自动淘汰';
    }
    this.decisions.push({ id: this.currentId(), passed });
    this.switchTimer = window.setTimeout(() => this.nextCard(), SWITCH_MS);
  }

  private currentId(): string {
    return this.currentCard?.id ?? '';
  }

  private showOwnCard(): void {
    if (!this.own) return;
    this.phase = 'own';
    this.currentCard = null;
    const own = this.own;
    const sections = own.empty
      ? `<div class="hr-empty">${escapeHtml(own.emptyHint)}</div>`
      : own.sections
          .map(
            (section) => `
          <div class="hr-section">
            <div class="hr-section-title">${escapeHtml(section.title)}</div>
            ${section.entries
              .map(
                (entry) => `
                <div class="hr-entry">
                  <div class="hr-entry-title">${entry.time ? `<span class="hr-time">${escapeHtml(entry.time)}</span>` : ''}${escapeHtml(entry.title)}</div>
                  ${entry.bullets.map((line) => `<div class="hr-line">· ${escapeHtml(line)}</div>`).join('')}
                </div>`,
              )
              .join('')}
          </div>`,
          )
          .join('');

    this.stage.innerHTML = `
      <div class="hr-paper hr-slide hr-own-paper">
        <div class="hr-paper-head">
          <span class="hr-name">${escapeHtml(own.name)}</span>
          <span class="hr-tag">这是你的简历</span>
        </div>
        <div class="hr-sub">${escapeHtml(own.headline)}</div>
        <div class="hr-body">
          <div class="hr-section">
            <div class="hr-section-title">教育背景</div>
            <div class="hr-line">${escapeHtml(own.education)}</div>
          </div>
          ${sections}
        </div>
        <div class="hr-timer"><span class="hr-bar"></span></div>
        <div class="hr-hint">HR 正在用同样的 6 秒看它…</div>
      </div>`;
    this.startBar();
    this.timer = window.setTimeout(() => this.showResult(), CARD_SECONDS * 1000);
  }

  private showResult(): void {
    if (this.phase === 'result' || !this.own) return;
    this.clearTimers();
    this.phase = 'result';
    this.canFinish = false;

    const rows = this.decisions.map((decision, index) => {
      const card = this.shown[index];
      if (!card) return '';
      const right = decision.passed === (card.verdict === 'pass');
      const mine = decision.passed ? '通过' : '淘汰';
      const truth = card.verdict === 'pass' ? '通过' : '淘汰';
      return `
        <div class="hr-review ${right ? 'hr-review-right' : 'hr-review-wrong'}">
          <div class="hr-review-head">
            <span class="hr-review-name">${escapeHtml(card.name)}</span>
            <span class="hr-review-call">你：${mine} · HR：${truth}</span>
          </div>
          <div class="hr-review-verdict">${escapeHtml(card.verdictText)}</div>
          <div class="hr-review-analysis">${escapeHtml(card.analysis)}</div>
        </div>`;
    });

    const own = this.own;
    const ownState = own.passed ? '过筛' : '未过筛';
    const ownClass = own.passed ? 'hr-own-pass' : 'hr-own-fail';
    const matches = this.decisions.filter((decision, index) => {
      const card = this.shown[index];
      return card && decision.passed === (card.verdict === 'pass');
    }).length;

    this.stage.innerHTML = `
      <div class="hr-result">
        <div class="hr-result-title">6 秒结束 · 你筛了 ${this.shown.length} 份，判断对了 ${matches} 份</div>
        <div class="hr-result-scroll">
          ${rows.join('')}
          <div class="hr-own-result ${ownClass}">
            <div class="hr-own-head">
              <span>你的简历</span>
              <span class="hr-own-badge">${ownState}</span>
            </div>
            <div class="hr-own-score">得分 ${own.score} / 门槛 ${own.threshold} · 经历 ${own.minExp > 0 ? `${own.minExp}+` : '不限'}</div>
            <div class="hr-review-verdict">${escapeHtml(own.verdictText)}</div>
            <div class="hr-review-analysis">${escapeHtml(own.advice)}</div>
          </div>
        </div>
        <button class="hr-continue" type="button">继续（D）</button>
      </div>`;

    this.finishTimer = window.setTimeout(() => {
      this.canFinish = true;
    }, 900);
  }

  private finish(): void {
    if (!this.active) return;
    const decisions = this.decisions.slice();
    const complete = this.complete;
    this.hide();
    complete?.(decisions);
  }
}
