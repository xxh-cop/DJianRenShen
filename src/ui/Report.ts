/**
 * 结局报告：可滚动的 HTML 报告，按段落逐步展开，支持逐段跳过。
 * 所有选择逻辑在 core/report.ts，这里只负责显示与交互。
 *
 * T10 学长考题复测：
 *   —— 前测已在 RoadScene 序章完成并存在 state.quizPre；
 *   —— 复测用同一 quizSeed 重新 pickQuiz，保证题序/选项序与前测完全一致（单一事实来源）；
 *   —— 判分用同一个 gradeQuiz 函数，前测复测都走这一个——避免分叉漂移。
 *   —— 经验 100027954：源状态 + 派生值 + 统一出口。
 */
import { bus, BUS } from '../bus';
import type { GameEndedPayload } from '../bus';
import type { AdviceCategory } from '../core/advice';
import { crushAfterstory, crushName } from '../core/farewell';
import { buildReport, reportPlayCodeForDuration } from '../core/report';
import { pickQuiz, gradeQuiz, saveQuizRun } from '../core/quiz';
import { generateICS } from '../core/ics';
import { COUNTDOWN_STAGES, gradeOf } from '../core/countdown';
import type { CountdownStage } from '../core/countdown';
import { enrollYearOf, nextDate } from '../core/reminders';
import type { YearMonth } from '../core/reminders';
import type { TicketStub } from '../core/ticket';
import { ROAD_VIEWS } from '../core/views';
import type { RoadView } from '../core/views';
import { getResumeCard } from '../core/resume';
import { DurationTracker, emptyDurationSummary } from '../core/duration';
import { normalizeGameMode } from '../core/mode';
import { publishRunRecord } from '../core/runRecord';
import type { KeyNodeDef, ReportModel } from '../core/report';
import { unlockAtlas } from '../game/atlas';
import { audio } from '../game/Audio';
import {
  adviceCards,
  endingDefs,
  eventPool,
  farewellData,
  keyNodes,
  majorDefs,
  quizDef,
  reportData,
  resumeData,
  sources,
  titleDefs,
} from '../game/loadStory';
import opportunitiesRaw from '../data/opportunities.json' with { type: 'json' };
import { ShareCard } from './ShareCard';
import { createCountdown } from './Countdown';

const CATEGORY_LABEL: Record<AdviceCategory, string> = {
  major: '专业',
  career: '求职',
  mood: '心态',
  life: '生活',
  social: '社交',
  safety: '防骗',
  love: '关系',
};
const ATTR_LABEL: Record<string, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
};

interface Section {
  root: HTMLDivElement;
  render: () => void;
}

/** 车票上的阶段：大一下 / 大二上 ……（year / term 可能是数组，取第一个） */
function ticketStageLabel(stage: TicketStub['opportunity']['stage']): string {
  const yearRaw = Array.isArray(stage.year) ? stage.year[0] : stage.year;
  const termRaw = Array.isArray(stage.term) ? stage.term[0] : stage.term;
  const year = yearRaw ?? 1;
  const cn = ['一', '二', '三', '四'][year - 1] ?? String(year);
  const half = termRaw === 'autumn' ? '上' : '下';
  return `大${cn}${half}`;
}

export class Report {
  private readonly layer: HTMLDivElement;
  private readonly scroll: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly metaEl: HTMLDivElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly allBtn: HTMLButtonElement;
  private readonly restartBtn: HTMLButtonElement;
  private timing: DurationTracker | null = null;
  private latestPayload: GameEndedPayload | null = null;
  private reportInput: Parameters<typeof buildReport>[0] | null = null;
  private codeEl: HTMLElement | null = null;
  /** T10：前测记录（来自 state.quizPre） */
  private quizPre: import('../core/quiz').QuizRecord | null = null;
  /** T10：前测时用的 Quiz 对象（打乱题序 + 选项序）——复测复用同一个 */
  private quizPicked: ReturnType<typeof pickQuiz> | null = null;
  private readonly onVisibility = (): void => {
    if (!this.timing || this.layer.classList.contains('hidden')) return;
    if (document.hidden) this.timing.setActive(false, 'hidden');
    else if (document.hasFocus()) this.timing.setActive(true);
  };
  private readonly onBlur = (): void => {
    if (this.timing && !this.layer.classList.contains('hidden') && !document.hidden) {
      this.timing.setActive(false, 'inactive');
    }
  };
  private readonly onFocus = (): void => {
    if (this.timing && !this.layer.classList.contains('hidden') && !document.hidden) {
      this.timing.setActive(true);
    }
  };
  private readonly shareCard = new ShareCard();

  private sections: Section[] = [];
  private revealed = 0;
  private model: ReportModel | null = null;
  private early = false;
  private quickMode = false;

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'report-layer hidden';

    const top = document.createElement('div');
    top.className = 'report-top';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'report-title';
    this.metaEl = document.createElement('div');
    this.metaEl.className = 'report-meta';

    top.append(this.titleEl, this.metaEl);

    this.scroll = document.createElement('div');
    this.scroll.className = 'report-scroll';

    const foot = document.createElement('div');
    foot.className = 'report-foot';

    this.nextBtn = document.createElement('button');
    this.nextBtn.type = 'button';
    this.nextBtn.className = 'report-btn primary';
    this.nextBtn.addEventListener('click', () => this.revealNext());

    this.allBtn = document.createElement('button');
    this.allBtn.type = 'button';
    this.allBtn.className = 'report-btn';
    this.allBtn.textContent = '全部展开';
    this.allBtn.addEventListener('click', () => this.revealAll());

    this.restartBtn = document.createElement('button');
    this.restartBtn.type = 'button';
    this.restartBtn.className = 'report-btn primary hidden';
    this.restartBtn.textContent = '再走一次';
    this.restartBtn.addEventListener('click', () => {
      if (this.early) {
        this.finishTiming();
        bus.emit(BUS.GAME_LEAVE, { to: 'title' });
        return;
      }
      const mode = this.timing?.mode ?? normalizeGameMode(this.latestPayload?.gameMode);
      this.finishTiming();
      bus.emit(BUS.GAME_RESTART_MODE, { gameMode: mode });
    });

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('focus', this.onFocus);
    foot.append(this.nextBtn, this.allBtn, this.restartBtn);
    this.layer.append(top, this.scroll, foot);
    parent.appendChild(this.layer);
  }

  show(payload: GameEndedPayload): void {
    const mode = normalizeGameMode(payload.gameMode ?? payload.state.mode);
    this.early = payload.early === true;
    this.quickMode = mode === 'quick';
    this.timing = DurationTracker.fromSummary(
      payload.timing ?? emptyDurationSummary(mode, payload.durationSeconds ?? 0),
    );
    this.timing.startReport();
    if (!document.hasFocus() || document.hidden) this.timing.setActive(false, document.hidden ? 'hidden' : 'inactive');
    const crushText = crushAfterstory(payload.state, farewellData);
    const input: Parameters<typeof buildReport>[0] = {
      state: payload.state,
      ending: payload.ending,
      endings: endingDefs,
      events: eventPool,
      majorNames: Object.fromEntries(majorDefs.map((major) => [major.id, major.name])),
      titles: titleDefs,
      adviceCards,
      reportData,
      roommates: payload.roommates ?? [],
      farewell: payload.farewell ?? [],
      crushAfterstory: crushText
        ? { name: crushName(payload.state), role: '心动的人', text: crushText }
        : null,
      singleAfterstory: farewellData.single,
      durationSeconds: payload.timing?.totalSeconds ?? payload.durationSeconds ?? 0,
      quick: mode === 'quick',
      /* C7 */
      keyNodes,
      sources,
      enrollYear: payload.state.enrollYear,
    };
    this.reportInput = input;
    this.codeEl = null;

    // T10：初始化 Quiz 复测数据——用 state.quizSeed 重新 pickQuiz，保证与前测题序/选项序完全一致
    this.quizPre = payload.state.quizPre ?? null;
    const seed = payload.state.quizSeed;
    if (this.quizPre && seed !== undefined && !this.quizPre.skipped) {
      this.quizPicked = pickQuiz(quizDef, seed, 3, true);
    } else {
      this.quizPicked = null;
    }

    const model = buildReport(input);
    this.model = model;
    this.latestPayload = payload;
    if (!this.early) {
      unlockAtlas(payload.ending.id, model.titles.map((title) => title.name));
    }

    if (this.early) {
      this.titleEl.textContent = '你提前下车了';
      const cn = ['一', '二', '三', '四'][payload.state.year - 1] ?? String(payload.state.year);
      this.metaEl.textContent = `走到大${cn} · 后面的机会还没遇到 · 从标题页可以接着走`;
    } else {
      this.titleEl.textContent = model.mainTitle;
      const minutes = Math.max(1, Math.round(model.durationSeconds / 60));
      this.metaEl.textContent =
        `${model.ending.name} · 人生编号 NO.${model.share.seed.toString(36).toUpperCase()} · ${minutes} 分钟`;
    }
    this.restartBtn.textContent = this.early ? '回到标题' : '再走一次';

    this.scroll.replaceChildren();
    this.sections = this.buildSections(model);
    this.revealed = 0;
    this.nextBtn.classList.remove('hidden');
    this.allBtn.classList.toggle('hidden', mode === 'quick');
    this.layer.classList.remove('hidden');
    this.scroll.scrollTop = 0;
    if (mode === 'quick') {
      // 快速报告不做逐段展开动画：去向、建议与分享入口一次呈现。
      this.revealAll();
      this.nextBtn.classList.add('hidden');
    } else {
      this.revealNext();
    }
  }

  hide(): void {
    if (!this.layer.classList.contains('hidden')) this.finishTiming();
    this.layer.classList.add('hidden');
  }

  private finishTiming(): void {
    if (!this.timing || !this.model) return;
    this.timing.finishReport();
    const summary = this.timing.snapshot();
    const payload = this.latestPayload;
    const finalPlayCode = this.reportInput
      ? reportPlayCodeForDuration(this.reportInput, summary.totalSeconds)
      : this.model.playCode;
    if (this.codeEl) this.codeEl.textContent = finalPlayCode;
    this.model.playCode = finalPlayCode;
    if (!this.early) {
      publishRunRecord({
        mode: summary.mode,
        playCode: finalPlayCode,
        endingId: this.model.ending.id,
        titleId: this.model.titles[0]?.id,
        seed: this.model.share.seed,
        major: payload?.state.major ?? '',
        durationSeconds: summary.totalSeconds,
        timing: summary,
        history: (payload?.state.history ?? []).map((entry) => ({
          year: entry.year,
          term: entry.term,
          scene: entry.scene,
          event: entry.event,
          choice: entry.choice,
        })),
        vistaIds: Object.keys(summary.vistas),
        minigameIds: Object.keys(summary.minigames),
        updatedAt: new Date().toISOString(),
      });
    }
    console.log(`[duration] ${JSON.stringify(summary)}`);
    this.timing = null;
  }

  /**
   * T15：单列竖排，按 story-v2 第十节的板块顺序。
   * ① 毕业车票 ② 你的去向 ③ 四个人的四条路 ④ 你的简历 ⑤ 学长的考题复测
   * ⑥ 心动对象 ⑦ 下一步建议 ⑧ 我的毕业倒计时 ⑨ 导出与分享
   */
  private buildSections(model: ReportModel): Section[] {
    const numerals = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];
    const sections: Section[] = [];
    const add = (title: string, render: () => HTMLElement): void => {
      const mark = numerals[sections.length] ?? '';
      sections.push(this.section(`${mark} ${title}`, render));
    };
    if (this.early) {
      add('到现在为止的车票', () => this.renderTicket(model));
      add('我的毕业倒计时', () => this.renderCountdown());
      return sections;
    }
    add('毕业车票', () => this.renderTicket(model));
    add('你的去向', () => this.renderEnding(model));
    add('四个人的四条路', () => this.renderFourPaths(model));
    add('你的简历', () => this.renderResume());
    if (this.quizPicked && this.quizPre) add('学长的考题 · 复测', () => this.renderQuizPost(model));
    if (model.crush) add('心动对象', () => this.renderCrush(model));
    add('下一步建议', () => this.renderAdvice(model));
    add('我的毕业倒计时', () => this.renderCountdown());
    add('导出与分享', () => this.renderShare(model));
    return sections;
  }

  private section(title: string, render: () => HTMLElement): Section {
    const root = document.createElement('div');
    root.className = 'report-section hidden';

    const head = document.createElement('div');
    head.className = 'report-section-head';
    const label = document.createElement('span');
    label.textContent = title;
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'report-skip';
    if (this.quickMode) skip.classList.add('hidden');
    skip.textContent = '跳过这段';
    skip.addEventListener('click', () => {
      root.classList.add('skipped');
      this.revealNext();
    });
    head.append(label, skip);
    root.appendChild(head);

    const body = document.createElement('div');
    body.className = 'report-section-body';
    root.appendChild(body);

    let rendered = false;
    return {
      root,
      render: () => {
        if (rendered) return;
        rendered = true;
        body.appendChild(render());
      },
    };
  }

  private revealNext(): void {
    if (!this.model) return;
    if (this.revealed >= this.sections.length) {
      this.finish();
      return;
    }
    const section = this.sections[this.revealed];
    this.revealed += 1;
    section.root.classList.remove('hidden');
    section.render();
    this.scroll.appendChild(section.root);
    section.root.scrollIntoView({ block: 'end', behavior: 'smooth' });

    this.nextBtn.textContent =
      this.revealed >= this.sections.length
        ? '看完了'
        : `下一段（${this.revealed + 1}/${this.sections.length}）`;
    if (this.revealed >= this.sections.length) this.finish();
  }

  private revealAll(): void {
    if (!this.model) return;
    while (this.revealed < this.sections.length) {
      const section = this.sections[this.revealed];
      this.revealed += 1;
      section.root.classList.remove('hidden');
      section.render();
      this.scroll.appendChild(section.root);
    }
    this.finish();
  }

  private finish(): void {
    this.nextBtn.classList.add('hidden');
    this.allBtn.classList.add('hidden');
    this.restartBtn.classList.remove('hidden');
  }

  /* ------------------------------ 各段内容 ------------------------------ */

  /** D：毕业车票 —— 每遇到一个机会印一道，点一道看详情，再按年级存进日历 */
  private renderTicket(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-ticket-wrap';
    const stubs = model.share.stubs;

    const ticket = document.createElement('div');
    ticket.className = 'report-ticket';

    const main = document.createElement('div');
    main.className = 'report-ticket-main';

    const header = document.createElement('div');
    header.className = 'report-ticket-header';
    const school = document.createElement('span');
    school.className = 'report-ticket-school';
    school.textContent = '江州大学';
    const range = document.createElement('span');
    range.className = 'report-ticket-range';
    range.textContent = '2022.09 → 2026.06';
    const endingName = document.createElement('span');
    endingName.className = 'report-ticket-ending';
    endingName.textContent = this.early ? '还在路上' : model.ending.name;
    header.append(school, range, endingName);

    const barcode = document.createElement('div');
    barcode.className = 'report-ticket-barcode';
    const yearLabels = ['大一', '大二', '大三', '大四'];
    const stubsByYear: Array<Array<{ stub: TicketStub; index: number }>> = [[], [], [], []];
    stubs.forEach((stub, index) => {
      const rawYear = stub.opportunity.stage.year;
      const yearRaw = Array.isArray(rawYear) ? rawYear[0] : rawYear;
      const year = Math.min(4, Math.max(1, yearRaw ?? 1));
      stubsByYear[year - 1]!.push({ stub, index });
    });

    const counts = document.createElement('div');
    counts.className = 'report-ticket-counts';
    const caughtCount = stubs.filter((stub) => stub.status === 'caught').length;
    const countsText = document.createElement('span');
    countsText.className = 'report-ticket-count-text';
    countsText.textContent = `停下来 ${caughtCount} 次 · 走过去 ${stubs.length - caughtCount} 次`;
    const viewShelf = document.createElement('div');
    viewShelf.className = 'report-ticket-views';
    counts.append(countsText, viewShelf);

    main.append(header, barcode, counts);

    const stubCol = document.createElement('div');
    stubCol.className = 'report-ticket-stub';
    const nameEl = document.createElement('div');
    nameEl.className = 'report-ticket-name';
    nameEl.textContent = this.latestPayload?.state.name ?? '';
    const majorEl = document.createElement('div');
    majorEl.className = 'report-ticket-major';
    majorEl.textContent = model.majorName;
    const codeEl = document.createElement('div');
    codeEl.className = 'report-ticket-code';
    codeEl.textContent = `人生编号 NO.${model.share.seed.toString(36).toUpperCase()}`;
    stubCol.append(nameEl, majorEl, codeEl);

    ticket.append(main, stubCol);

    const detail = document.createElement('div');
    detail.className = 'report-ticket-detail hidden';
    const buttons: HTMLButtonElement[] = [];
    const viewButtons: Array<{ button: HTMLButtonElement; view: RoadView }> = [];

    const selectStub = (index: number): void => {
      viewButtons.forEach((item) => item.button.classList.remove('selected'));
      buttons.forEach((button, buttonIndex) => button.classList.toggle('selected', buttonIndex === index));
      detail.replaceChildren();
      const stub = stubs[index];
      if (!stub) {
        detail.classList.add('hidden');
        return;
      }
      detail.classList.remove('hidden');
      const opp = stub.opportunity;

      const title = document.createElement('div');
      title.className = 'report-ticket-detail-title';
      const statusText = stub.status === 'caught'
        ? '赶上了'
        : stub.status === 'missed'
          ? '走过去了'
          : '那时还不够条件';
      title.textContent = `${ticketStageLabel(opp.stage)} · ${opp.name} · ${statusText}`;
      detail.appendChild(title);

      const inGame = document.createElement('div');
      inGame.className = 'report-ticket-detail-game';
      if (stub.status === 'caught') {
        inGame.textContent = `游戏里：${opp.takeText}`;
      } else if (stub.status === 'missed') {
        inGame.textContent = `游戏里：${opp.missedLater ?? opp.missText ?? ''}`;
      } else {
        inGame.textContent = opp.lockedText ?? '';
      }
      detail.appendChild(inGame);

      if (opp.nodeId) {
        const node = keyNodes.find((item) => item.id === opp.nodeId);
        if (node) {
          const real = document.createElement('div');
          real.className = 'report-ticket-detail-real';
          real.append(document.createTextNode(`现实里：${node.when}`));
          const domain = node.official?.domain?.trim() ?? '';
          if (domain) {
            const link = document.createElement('a');
            link.className = 'report-ticket-link';
            link.href = `https://${domain}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = node.official?.name || domain;
            real.append(document.createTextNode(' '), link);
          }
          detail.appendChild(real);
        }
      }
    };

    const selectView = (view: RoadView, seen: boolean): void => {
      buttons.forEach((button) => button.classList.remove('selected'));
      viewButtons.forEach((item) => item.button.classList.toggle('selected', item.view.kind === view.kind));
      detail.replaceChildren();
      detail.classList.remove('hidden');
      const title = document.createElement('div');
      title.className = 'report-ticket-detail-title';
      title.textContent = `${yearLabels[view.year - 1] ?? ''} · ${view.name} · ${seen ? '停下来看了' : '走过去了'}`;
      detail.appendChild(title);
      const body = document.createElement('div');
      body.className = 'report-ticket-detail-game';
      body.textContent = seen
        ? view.seen
        : '你一直按着 D，没有停。再来一局，到那里可以松开手看一会儿。';
      detail.appendChild(body);
    };

    const seenKinds = new Set(model.share.views);
    const currentYear = this.latestPayload?.state.year ?? 4;
    for (const view of ROAD_VIEWS) {
      const seen = seenKinds.has(view.kind);
      if (this.early && view.year >= currentYear && !seen) continue;
      const stamp = document.createElement('button');
      stamp.type = 'button';
      stamp.className = `report-ticket-view ${seen ? 'seen' : 'unseen'}`;
      stamp.textContent = view.short;
      if (seen) stamp.style.background = view.color;
      stamp.setAttribute('aria-label', `${yearLabels[view.year - 1] ?? ''} ${view.name}`);
      stamp.addEventListener('click', () => selectView(view, seen));
      viewShelf.appendChild(stamp);
      viewButtons.push({ button: stamp, view });
    }

    stubsByYear.forEach((items, yearIndex) => {
      if (items.length === 0) return;
      const group = document.createElement('div');
      group.className = 'report-ticket-year';
      group.style.flexGrow = String(items.length);
      group.style.maxWidth = `${items.length * 36 - 2}px`;
      const groupBars = document.createElement('div');
      groupBars.className = 'report-ticket-year-bars';
      for (const { stub, index } of items) {
        const mark = document.createElement('button');
        mark.type = 'button';
        mark.className = `report-ticket-mark ${stub.status}`;
        mark.style.animationDelay = `${index * 80}ms`;
        mark.setAttribute('aria-label', `${ticketStageLabel(stub.opportunity.stage)} ${stub.opportunity.name}`);
        mark.addEventListener('click', () => selectStub(index));
        groupBars.appendChild(mark);
        buttons[index] = mark;
      }
      const yearLabel = document.createElement('div');
      yearLabel.className = 'report-ticket-year-label';
      yearLabel.textContent = yearLabels[yearIndex] ?? '';
      group.append(groupBars, yearLabel);
      barcode.appendChild(group);
    });
    if (this.early) {
      const rest = document.createElement('div');
      rest.className = 'report-ticket-rest';
      rest.style.cssText = 'flex: 1 1 0; height: 44px; border: 1px dashed #c9b48c; font-size: 11px; color: #8a6f4f; display: flex; align-items: center; justify-content: center;';
      rest.textContent = '后面的还没印';
      barcode.appendChild(rest);
    }

    const defaultIndex = stubs.findIndex(
      (stub) => stub.status !== 'caught' && Boolean(stub.opportunity.nodeId),
    );
    if (defaultIndex >= 0) selectStub(defaultIndex);

    wrap.append(ticket, detail, this.renderTicketCalendar(stubs));
    return wrap;
  }

  private renderTicketCalendar(stubs: TicketStub[]): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-ticket-calendar';

    // 没赶上的机会对应节点去重；没有时改用这一局所有节点
    const collectNodes = (onlyMissed: boolean): KeyNodeDef[] => {
      const ids: string[] = [];
      const seen = new Set<string>();
      for (const stub of stubs) {
        const id = stub.opportunity.nodeId;
        if (!id || seen.has(id)) continue;
        if (onlyMissed && stub.status === 'caught') continue;
        seen.add(id);
        ids.push(id);
      }
      return ids
        .map((id) => keyNodes.find((node) => node.id === id))
        .filter((node): node is KeyNodeDef => Boolean(node));
    };

    const walkedStubs = stubs.filter((stub) => stub.status !== 'caught');
    const missedNodes = collectNodes(true);
    const datedMissedNodes = missedNodes.filter((node) => Boolean(node.remind));
    const nodes = missedNodes.length > 0 ? missedNodes : collectNodes(false);
    const question = document.createElement('div');
    question.className = 'report-ticket-question';
    if (walkedStubs.length === 0) {
      question.textContent = '这一局都赶上了。现实里的时间也存一份？你现在读几年级？';
    } else if (datedMissedNodes.length > 0) {
      question.textContent = `走过去的这些里，有 ${datedMissedNodes.length} 件现实里有报名时间。你现在读几年级？`;
    } else {
      question.textContent = '走过去的这些没有固定报名时间。赶上的那些，现实里几月报名？你现在读几年级？';
    }

    const chips = document.createElement('div');
    chips.className = 'report-ticket-chips';
    const list = document.createElement('div');
    list.className = 'report-ticket-dates';

    const today = new Date();
    let enrollYear = 0;
    let datedItems: { node: KeyNodeDef; date: YearMonth }[] = [];

    const icsBtn = document.createElement('button');
    icsBtn.type = 'button';
    icsBtn.className = 'report-btn report-btn-secondary report-ticket-ics hidden';
    icsBtn.textContent = '加进我的日历（.ics）';
    icsBtn.addEventListener('click', () => {
      if (datedItems.length === 0) return;
      const ics = generateICS(
        { enrollYear, nodes: datedItems.map((item) => item.node) },
        today,
      );
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '毕业车票_提醒.ics';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    const chipEls: HTMLButtonElement[] = [];
    for (const st of COUNTDOWN_STAGES) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'report-ticket-chip';
      chip.textContent = st.label;
      chip.addEventListener('click', () => {
        chipEls.forEach((el) => el.classList.toggle('active', el === chip));
        list.replaceChildren();
        icsBtn.classList.add('hidden');
        this.countdownStage = st.id;
        this.countdownStageSync?.(st.id);
        enrollYear = enrollYearOf(gradeOf(st.id), today);
        const dated: { node: KeyNodeDef; date: YearMonth }[] = [];
        const passed: KeyNodeDef[] = [];
        for (const node of nodes) {
          const next = node.remind ? nextDate(node.remind, enrollYear, today) : null;
          if (next) dated.push({ node, date: next });
          else passed.push(node);
        }
        dated.sort((a, b) => a.date.year - b.date.year || a.date.month - b.date.month);
        datedItems = dated;
        for (const item of dated) {
          const row = document.createElement('div');
          row.className = 'report-ticket-date';
          row.textContent = `${item.date.year} 年 ${item.date.month} 月　${item.node.title}`;
          list.appendChild(row);
        }
        for (const node of passed) {
          const row = document.createElement('div');
          row.className = 'report-ticket-date passed';
          row.textContent = `你这一届已经过了　${node.title}`;
          list.appendChild(row);
        }
        if (dated.length > 0) icsBtn.classList.remove('hidden');
      });
      chips.appendChild(chip);
      chipEls.push(chip);
    }

    const note = document.createElement('div');
    note.className = 'report-ticket-note';
    note.textContent = '具体日期以当年官方公告为准。';

    wrap.append(question, chips, list, icsBtn, note);
    return wrap;
  }

  private renderEnding(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-ending';

    // F0 止血：插画占位暂时关闭，改为纯文字标题卡（没有真实插画就不渲染假图）
    const titleCard = document.createElement('div');
    titleCard.className = 'report-ending-title';
    const titleName = document.createElement('div');
    titleName.className = 'report-ending-title-name';
    // F8：优先用 ending.title（可能和 mainTitle 不同——title 是结局卡名字，mainTitle 是全局人生标题）
    titleName.textContent = model.ending.title ?? model.ending.name;
    const titleSub = document.createElement('div');
    titleSub.className = 'report-ending-title-sub';
    // F8：优先用 ending.subtitle；未提供时回退 ending.text 第一句
    const subText = model.ending.subtitle
      ?? model.ending.text?.split(/[。\n]/)[0]?.trim()
      ?? '';
    titleSub.textContent = subText;
    titleCard.append(titleName, titleSub);

    const kicker = document.createElement('div');
    kicker.className = 'report-kicker';
    kicker.textContent = '三年后';

    const text = document.createElement('div');
    text.className = 'report-story';
    text.textContent = model.threeYears;

    const attrs = document.createElement('div');
    attrs.className = 'report-attrs';
    for (const key of ['study', 'skill', 'exp', 'social', 'mood']) {
      const item = document.createElement('span');
      item.textContent = `${ATTR_LABEL[key]} ${model.share.attrs[key as keyof typeof model.share.attrs]}`;
      attrs.appendChild(item);
    }

    wrap.append(titleCard, kicker, text, attrs);

    // T15：关键一步
    if (model.deciderNode) {
      const decider = document.createElement('div');
      decider.className = 'report-decider';
      decider.textContent = `关键一步：${model.deciderNode}`;
      wrap.appendChild(decider);
    }
    return wrap;
  }

  /* -------------------- T15：② 四个人的四条路 -------------------- */

  private renderFourPaths(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-fourpaths';

    const legend = document.createElement('div');
    legend.className = 'report-muted report-path-legend';
    legend.textContent = '✓ 赶上　✗ 错过　🔒 没准备好';
    wrap.appendChild(legend);

    for (const row of model.fourPaths ?? []) {
      const item = document.createElement('div');
      item.className = 'report-path-row';
      if (row.isYou) item.classList.add('is-you');

      const head = document.createElement('div');
      head.className = 'report-path-head';
      const name = document.createElement('span');
      name.className = 'report-path-name';
      name.textContent = row.isYou ? `${row.name}（你）` : row.name;
      const route = document.createElement('span');
      route.className = 'report-path-route';
      route.textContent = row.route;
      const result = document.createElement('span');
      result.className = 'report-path-result';
      result.textContent = row.result;
      head.append(name, route, result);

      const nodes = document.createElement('div');
      nodes.className = 'report-path-nodes';
      const ICON: Record<string, string> = { caught: '✓', missed: '✗', locked: '🔒' };
      for (const node of row.nodes) {
        const chip = document.createElement('span');
        chip.className = `report-path-node ${node.status}`;
        chip.textContent = `${ICON[node.status]} ${node.label}`;
        nodes.appendChild(chip);
      }

      item.append(head, nodes);
      wrap.appendChild(item);
    }
    return wrap;
  }

  /* -------------------- T15：③ 你的简历 -------------------- */

  private renderResume(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-resume';

    const state = this.latestPayload?.state;
    if (!state) {
      const empty = document.createElement('div');
      empty.className = 'report-muted';
      empty.textContent = '本局没有简历数据。';
      wrap.appendChild(empty);
      return wrap;
    }
    const card = getResumeCard(state, resumeData, (opportunitiesRaw as any).opportunities);
    if (card.empty || card.lines.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-muted';
      empty.textContent = '这四年没走出几段经历，简历还是一张白纸。';
      wrap.appendChild(empty);
      return wrap;
    }

    const list = document.createElement('div');
    list.className = 'report-resume-lines';
    card.lines.forEach((line, index) => {
      const row = document.createElement('div');
      row.className = 'report-resume-line';
      if (card.highlighted.includes(index)) row.classList.add('highlight');
      row.textContent = line;
      list.appendChild(row);
    });
    wrap.appendChild(list);

    if (card.missing) {
      const missing = document.createElement('div');
      missing.className = 'report-resume-missing';
      missing.textContent = `HR 的视线停了一下，没找到：${card.missing}`;
      wrap.appendChild(missing);
    }
    const tip = document.createElement('div');
    tip.className = 'report-resume-tip';
    tip.textContent = `改写建议：${card.tip}`;
    wrap.appendChild(tip);
    return wrap;
  }

  /* -------------------- T15：⑤ 心动对象 -------------------- */

  private renderCrush(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-crush';
    if (!model.crush) return wrap;
    const name = document.createElement('div');
    name.className = 'report-crush-name';
    name.textContent = model.crush.name;
    const text = document.createElement('div');
    text.className = 'report-crush-text';
    text.textContent = model.crush.text;
    wrap.append(name, text);
    return wrap;
  }

  /* -------------------- T15：⑦ 我的毕业倒计时 -------------------- */

  private countdownStage: CountdownStage = 'year2';
  /** 车票里选了年级后，同步已渲染的“毕业倒计时” */
  private countdownStageSync: ((stage: CountdownStage) => void) | null = null;

  private renderCountdown(): HTMLElement {
    const countdown = createCountdown(this.countdownStage);
    this.countdownStageSync = countdown.setStage;
    return countdown.el;
  }

  private renderAdvice(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    for (const card of model.advice) {
      const item = document.createElement('div');
      item.className = 'report-advice';
      const tag = document.createElement('span');
      tag.className = 'report-advice-tag';
      tag.textContent = CATEGORY_LABEL[card.category];
      const advice = document.createElement('div');
      advice.className = 'report-advice-title';
      advice.textContent = card.advice;
      const how = document.createElement('div');
      how.className = 'report-advice-text';
      how.textContent = `怎么做：${card.how}`;
      const where = document.createElement('div');
      where.className = 'report-advice-text';
      where.textContent = `可以找谁：${card.where}`;
      item.append(tag, advice, how, where);
      wrap.appendChild(item);
    }
    return wrap;
  }

  private renderShare(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-share';

    const holder = document.createElement('div');
    holder.className = 'report-share-img';
    holder.textContent = '分享卡生成中……';
    wrap.appendChild(holder);

    void this.shareCard
      .render(model.share)
      .then((url) => {
        audio.playSfx('share_card');
        holder.replaceChildren();
        const img = document.createElement('img');
        img.src = url;
        img.alt = 'D 键人生分享卡';
        img.className = 'report-share-preview';
        holder.appendChild(img);

        // N22：触屏端"长按保存"，桌面端"下载图片"
        const isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        if (isTouch) {
          const hint = document.createElement('div');
          hint.className = 'report-muted';
          hint.textContent = '长按图片保存到相册';
          holder.appendChild(hint);
        } else {
          const download = document.createElement('a');
          download.className = 'report-btn report-btn-secondary';
          download.href = url;
          download.download = `D键人生_分享卡_${model.share.seed.toString(36).toUpperCase()}.png`;
          download.textContent = '下载图片';
          holder.appendChild(download);
        }
      })
      .catch((error) => {
        console.warn('[report] 分享卡生成失败', error);
        holder.textContent = '分享卡生成失败，可以先复制下面的试玩码。';
      });

    const codeRow = document.createElement('div');
    codeRow.className = 'report-code-row';
    const code = document.createElement('code');
    code.className = 'report-code';
    code.textContent = model.playCode;
    this.codeEl = code;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'report-btn';
    copy.textContent = '复制试玩码';
    copy.addEventListener('click', () => {
      void this.copyText(model.playCode).then((ok) => {
        copy.textContent = ok ? '已复制' : '复制失败';
        window.setTimeout(() => {
          copy.textContent = '复制试玩码';
        }, 1600);
      });
    });
    codeRow.append(code, copy);
    wrap.appendChild(codeRow);

    return wrap;
  }

  /**
   * T10：学长考题复测 section。
   * —— inline HTML 渲染，不复用 Quiz UI 组件（那是 popup 层）。
   * —— 统一用 gradeQuiz 判分，前测/复测同函数同规则，不会漂移。
   */
  private renderQuizPost(_model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-quiz';

    const quiz = this.quizPicked!;
    const pre = this.quizPre!;
    const preScore = gradeQuiz(quiz, pre.optionIds);

    // 引导文案
    const intro = document.createElement('p');
    intro.className = 'report-muted';
    intro.textContent = `程远坐在台阶上翻你的简历：「答一遍，看看有没有比上次明白点什么。」（你序章时对了 ${preScore.score}/${preScore.total} 题）`;
    wrap.appendChild(intro);

    const postIds: (string | null)[] = new Array(quiz.questions.length).fill(null);
    const questionWraps: HTMLElement[] = [];

    quiz.questions.forEach((q, idx) => {
      const qWrap = document.createElement('div');
      qWrap.className = 'report-quiz-q';

      const qTitle = document.createElement('div');
      qTitle.className = 'report-quiz-prompt';
      qTitle.textContent = `${idx + 1}. ${q.original.prompt}`;
      qWrap.appendChild(qTitle);

      const prevChoice = pre.optionIds[idx];
      if (prevChoice) {
        const prevLabel = document.createElement('div');
        prevLabel.className = 'report-quiz-prev';
        const prevText = q.options.find((o) => o.id === prevChoice)?.text ?? '（未知）';
        prevLabel.textContent = `序章时你选了：「${prevText}」`;
        qWrap.appendChild(prevLabel);
      }

      const optsWrap = document.createElement('div');
      optsWrap.className = 'report-quiz-opts';

      q.options.forEach((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'report-quiz-opt';
        btn.textContent = opt.text;
        btn.addEventListener('click', () => {
          // 切换选择
          postIds[idx] = opt.id;
          optsWrap.querySelectorAll('.report-quiz-opt').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          checkAllAnswered();
        });
        optsWrap.appendChild(btn);
      });

      qWrap.appendChild(optsWrap);
      questionWraps.push(qWrap);
      wrap.appendChild(qWrap);
    });

    // 提交按钮 + 结果区
    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'report-btn primary quiz-submit disabled';
    submitBtn.textContent = '提交复测';
    submitBtn.disabled = true;
    wrap.appendChild(submitBtn);

    const resultEl = document.createElement('div');
    resultEl.className = 'report-quiz-result hidden';
    wrap.appendChild(resultEl);

    const checkAllAnswered = () => {
      const allAnswered = postIds.every((id) => id !== null);
      if (allAnswered) {
        submitBtn.disabled = false;
        submitBtn.classList.remove('disabled');
      }
    };

    submitBtn.addEventListener('click', () => {
      if (submitBtn.disabled) return;
      submitBtn.classList.add('hidden');
      const result = gradeQuiz(quiz, postIds);
      renderResult(preScore, result);
      this.saveQuizPost(postIds, result);
    });

    const renderResult = (
      preResult: { score: number; total: number; details: boolean[] },
      postResult: { score: number; total: number; details: boolean[] },
    ) => {
      resultEl.classList.remove('hidden');

      // 总分对比
      const totalEl = document.createElement('div');
      totalEl.className = 'report-quiz-score';
      const delta = postResult.score - preResult.score;
      const deltaText = delta === 0
        ? '和序章时一样'
        : delta > 0
          ? `进步了 ${delta} 题 ✓`
          : `退步了 ${-delta} 题`;
      totalEl.innerHTML = `序章 <b>${preResult.score}/${preResult.total}</b> → 现在 <b>${postResult.score}/${postResult.total}</b>（${deltaText}）`;
      resultEl.appendChild(totalEl);

      // 每题解释
      quiz.questions.forEach((q, idx) => {
        const row = document.createElement('div');
        row.className = `report-quiz-explain ${postResult.details[idx] ? 'ok' : 'bad'}`;
        const status = document.createElement('div');
        status.className = 'report-quiz-explain-status';
        status.textContent = postResult.details[idx] ? '✓ 答对了' : '✗ 答错了';
        row.appendChild(status);

        const correctText = q.options.find((o) => o.id === q.original.correctId)?.text;
        const pickedText = q.options.find((o) => o.id === postIds[idx])?.text ?? '（未选）';

        const explain = document.createElement('div');
        explain.className = 'report-quiz-explain-text';
        explain.innerHTML = `<b>正确答案</b>：${correctText ?? ''}<br>
          <b>你选的</b>：${pickedText}<br>
          <b>学长说</b>：${q.original.explain}`;
        row.appendChild(explain);

        // 官方入口（从 sources.json 按 sourceIds 查）
        if (q.original.sourceIds.length > 0) {
          const sourcesMatch = sources.filter((s) => q.original.sourceIds.includes(s.id));
          if (sourcesMatch.length > 0) {
            const srcRow = document.createElement('div');
            srcRow.className = 'report-quiz-source';
            sourcesMatch.forEach((s) => {
              const a = document.createElement('a');
              a.href = s.url;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              a.textContent = `📎 ${s.name}`;
              srcRow.appendChild(a);
            });
            row.appendChild(srcRow);
          }
        }
        resultEl.appendChild(row);
      });
    };

    return wrap;
  }

  /** T10：复测完成后，存 state.quizPost + localStorage 匿名存档 */
  private saveQuizPost(
    optionIds: (string | null)[],
    gradeResult: { score: number; total: number; details: boolean[] },
  ): void {
    const state = this.latestPayload?.state;
    if (!state) return;

    state.quizPost = { optionIds, order: this.quizPre?.order ?? [], score: gradeResult.score };

    // localStorage 匿名存档
    const mode = normalizeGameMode(this.latestPayload?.gameMode ?? state.mode);
    const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    saveQuizRun({
      runId,
      timestamp: Date.now(),
      mode,
      major: state.major,
      pre: this.quizPre,
      post: { optionIds, order: this.quizPre?.order ?? [], score: gradeResult.score },
      version: 1,
    });
  }

  private async copyText(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // 回退到 textarea
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
