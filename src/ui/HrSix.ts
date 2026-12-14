/**
 * HR 的 6 秒：简历滑动、6 秒计时和结果页都放在 HTML 层。
 * 简历是文字密集型内容，HTML 的排版、换行与滚动在 640×360 缩放下更清晰；
 * Phaser 场景只负责暂停主场景、接收结果并把属性变化写回 core。
 */
import type { FictionalResume, OwnResume } from '../core/resume';
import { dwellWeightFor, analyzeResumeGap } from '../core/resume';
import type { GameState } from '../core/types';
import type { HrDecision, HrStartPayload } from '../bus';

const CARD_SECONDS = 6;
const CARD_MS = CARD_SECONDS * 1000;
const INTRO_MS = 2000;
const SWITCH_MS = 320;
/** 扫过一行普通行（弱停留） */
const DWEAK_MS = 60;
/** 停在 strong / 有数字的行 */
const DWEAK_STRONG_MS = 380;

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
  private state: GameState | null = null;
  private decisions: HrDecision[] = [];
  private timer?: number;
  private switchTimer?: number;
  private finishTimer?: number;
  private cardLocked = false;
  private canFinish = false;
  private complete?: HrComplete;
  /** T9：视线动画 */
  private sweep?: EyeSweep;
  /** T9：视线停留结论（结果页用） */
  private sweepAnalysis?: { topDwell: string[]; missing: string | null; tip: string };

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
    this.state = payload.state;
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
    this.sweep?.stop();
    this.timer = undefined;
    this.switchTimer = undefined;
    this.finishTimer = undefined;
    this.sweep = undefined;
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
      </div>
      <div class="hr-eyebox"></div>`;
    this.startBar();
    this.sweep = new EyeSweep(this.stage.querySelector('.hr-paper')!, CARD_MS);
    this.sweep.start();
  }

  private sectionsHtml(sections: { title: string; lines: string[] }[], own?: OwnResume): string {
    return sections
      .map(
        (section) => `
        <div class="hr-section">
          <div class="hr-section-title">${escapeHtml(section.title)}</div>
          ${section.lines
            .map((line) => {
              // T9：每行加 data-dwell，视线动画用
              const dynEntry = own?.dynamicEntries.find((d) => d.text === line);
              const w = dynEntry ? dynEntry.dwellWeight : dwellWeightFor(line, false);
              const strong = dynEntry?.strong ?? false;
              return `<div class="hr-line${strong ? ' hr-line-strong' : ''}" data-dwell="${w}">${escapeHtml(line)}</div>`;
            })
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

    // T9：用统一 sectionsHtml（给每行 data-dwell）
    const body = own.empty
      ? `<div class="hr-empty">${escapeHtml(own.emptyHint)}</div>`
      : this.sectionsHtml(
          own.sections.map((s) => ({
            title: s.title,
            lines: s.entries.map((e) => e.title), // entries.title 就是动态条目 text
          })),
          own,
        );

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
            <div class="hr-line" data-dwell="0">${escapeHtml(own.education)}</div>
          </div>
          ${body}
        </div>
        <div class="hr-timer"><span class="hr-bar"></span></div>
        <div class="hr-hint">HR 正在用同样的 6 秒看它…</div>
      </div>
      <div class="hr-eyebox"></div>`;
    this.startBar();

    // T9：启动视线动画 + 6 秒后收集停留结论
    this.sweep = new EyeSweep(this.stage.querySelector('.hr-paper')!, CARD_MS);
    this.sweep.onDone = (visitedIndices) => this.collectSweepAnalysis(visitedIndices);
    this.sweep.start();
    this.timer = window.setTimeout(() => this.showResult(), CARD_SECONDS * 1000);
  }

  /** T9：视线停完后，收集 top2 停留行 + missing + tip */
  private collectSweepAnalysis(visitedIndices: number[]): void {
    if (!this.own) return;
    const topIdx = visitedIndices.slice(-2); // EyeSweep 按 dwell 排序 visited，最后两个就是最重的
    const topText = topIdx
      .map((i) => this.stage.querySelectorAll('.hr-line')[i]?.textContent?.trim() ?? '')
      .filter((t) => t);
    // 用真实 state（path、attrs.study 都是 analyzeResumeGap 需要的）
    const state = this.state ?? { attrs: { study: 50 }, path: 'job' } as GameState;
    const { missing, tip } = analyzeResumeGap(state, this.own);
    this.sweepAnalysis = { topDwell: topText, missing, tip };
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

    const sweep = this.sweepAnalysis;
    const sweepHtml = sweep
      ? `<div class="hr-sweep-analysis">
          <div class="hr-sweep-title">HR 的 6 秒视线</div>
          ${sweep.topDwell.length > 0 ? `<div class="hr-sweep-row">停得最久：${sweep.topDwell.map((t) => `<b>${escapeHtml(t)}</b>`).join(' · ')}</div>` : ''}
          ${sweep.missing ? `<div class="hr-sweep-row">缺了一项：<b>${escapeHtml(sweep.missing)}</b></div>` : ''}
          <div class="hr-sweep-row">改写建议：${escapeHtml(sweep.tip)}</div>
        </div>`
      : '';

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
            ${sweepHtml}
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

// ═══════════════════════════════════════════════════════════
// T9：HR 视线分段动画（ExperienceRecall 100031044 提醒用分段时间线）
//   - 扫过普通行 ~60ms（快速掠过）
//   - 停留 strong/有数字行 ~380ms（停下来看）
//   - 总时长硬限 totalMs，扫不完就停在最后一行
//   - 不走 CSS transition（单条匀速扫 = 无重点）
// ═══════════════════════════════════════════════════════════

class EyeSweep {
  private readonly paper: HTMLElement;
  private readonly totalMs: number;
  private rafId = 0;
  private startTs = 0;
  private visited: Array<{ idx: number; dwell: number }> = [];
  /** 给 HrSix 回调：排序后 top2 停留行 */
  public onDone?: (visitedIndices: number[]) => void;

  constructor(paper: HTMLElement, totalMs: number) {
    this.paper = paper;
    this.totalMs = totalMs;
  }

  start(): void {
    this.startTs = performance.now();
    this.visited = [];
    const box = document.createElement('div');
    box.className = 'hr-eye-highlight';
    this.paper.appendChild(box);
    this.rafId = requestAnimationFrame((t) => this.frame(t, box, 0));
  }

  stop(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    const box = this.paper.querySelector('.hr-eye-highlight');
    box?.remove();
  }

  private frame(now: number, box: HTMLElement, lineIdx: number): void {
    if (!this.paper.isConnected) { this.stop(); return; }
    const elapsed = now - this.startTs;
    if (elapsed >= this.totalMs || lineIdx >= this.lineCount()) {
      box.remove();
      if (this.onDone) {
        // 按停留时长排序 → top2
        const sorted = this.visited
          .sort((a, b) => b.dwell - a.dwell)
          .map((v) => v.idx);
        this.onDone(sorted);
      }
      return;
    }
    const line = this.paper.querySelectorAll<HTMLElement>('.hr-line')[lineIdx];
    if (!line) {
      this.rafId = requestAnimationFrame((t) => this.frame(t, box, lineIdx + 1));
      return;
    }
    // 移动高亮框到这行
    const r = line.getBoundingClientRect();
    const paperR = this.paper.getBoundingClientRect();
    box.style.top = `${r.top - paperR.top - 2}px`;
    box.style.left = `${r.left - paperR.left - 4}px`;
    box.style.width = `${r.width + 8}px`;
    box.style.height = `${r.height + 4}px`;
    // 停留时长：strong 行按 dwellWeight 分配，普通行 60ms
    const dwell = this.dwellFor(line);
    this.visited.push({ idx: lineIdx, dwell });
    // 跳到下一行
    const nextAt = Math.min(dwell, this.totalMs - elapsed);
    setTimeout(() => {
      this.rafId = requestAnimationFrame((t) => this.frame(t, box, lineIdx + 1));
    }, nextAt);
  }

  private lineCount(): number {
    return this.paper.querySelectorAll('.hr-line').length;
  }

  private dwellFor(line: HTMLElement): number {
    const w = Number(line.dataset.dwell ?? '0');
    if (line.classList.contains('hr-line-strong') || w >= 4) return DWEAK_STRONG_MS;
    if (w >= 2) return 160;
    return DWEAK_MS;
  }
}
