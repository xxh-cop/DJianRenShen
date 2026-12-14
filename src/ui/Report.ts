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
import { DurationTracker, emptyDurationSummary } from '../core/duration';
import { normalizeGameMode } from '../core/mode';
import { publishRunRecord } from '../core/runRecord';
import type { ReportModel } from '../core/report';
import { loadAtlas, unlockAtlas } from '../game/atlas';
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
  sources,
  titleDefs,
} from '../game/loadStory';
import { ShareCard } from './ShareCard';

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

export class Report {
  private readonly layer: HTMLDivElement;
  private readonly scroll: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly metaEl: HTMLDivElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly allBtn: HTMLButtonElement;
  private readonly restartBtn: HTMLButtonElement;
  private readonly fullFromQuickBtn: HTMLButtonElement;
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
    this.restartBtn.className = 'report-btn hidden';
    this.restartBtn.textContent = '再走一次';
    this.restartBtn.addEventListener('click', () => {
      const mode = this.timing?.mode ?? normalizeGameMode(this.latestPayload?.gameMode);
      this.finishTiming();
      bus.emit(BUS.GAME_RESTART_MODE, { gameMode: mode });
    });

    this.fullFromQuickBtn = document.createElement('button');
    this.fullFromQuickBtn.type = 'button';
    this.fullFromQuickBtn.className = 'report-btn primary hidden';
    this.fullFromQuickBtn.textContent = '想看完整四年？开始完整模式';
    this.fullFromQuickBtn.addEventListener('click', () => {
      this.finishTiming();
      bus.emit(BUS.QUICK_TO_FULL, {});
    });

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('focus', this.onFocus);
    foot.append(this.nextBtn, this.allBtn, this.restartBtn, this.fullFromQuickBtn);
    this.layer.append(top, this.scroll, foot);
    parent.appendChild(this.layer);
  }

  show(payload: GameEndedPayload): void {
    const mode = normalizeGameMode(payload.gameMode ?? payload.state.mode);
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
    const atlas = unlockAtlas(payload.ending.id, model.titles.map((title) => title.name));

    this.titleEl.textContent = model.mainTitle;
    const minutes = Math.max(1, Math.round(model.durationSeconds / 60));
    this.metaEl.textContent =
      `${model.ending.name} · 人生编号 NO.${model.share.seed.toString(36).toUpperCase()} · ${minutes} 分钟`;

    this.scroll.replaceChildren();
    this.sections = this.buildSections(model, atlas);
    this.revealed = 0;
    this.nextBtn.classList.remove('hidden');
    this.allBtn.classList.toggle('hidden', mode === 'quick');
    this.fullFromQuickBtn.classList.add('hidden');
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
    console.log(`[duration] ${JSON.stringify(summary)}`);
    this.timing = null;
  }

  private buildSections(
    model: ReportModel,
    atlas: ReturnType<typeof loadAtlas>,
  ): Section[] {
    const three = this.buildThreeScreens(model);
    if (model.quick) {
      return [
        this.section('你的去向', () => this.renderEnding(model)),
        this.section('三张建议卡', () => this.renderAdvice(model)),
        this.section('分享卡', () => this.renderShare(model)),
        ...three, // C7：快速报告也加三屏（翻页呈现）
      ];
    }
    const sections: Section[] = [
      this.section('你的去向', () => this.renderEnding(model)),
      this.section('后日谈', () => this.renderAfterstory(model)),
      this.section('人生回放', () => this.renderReplays(model)),
      ...(this.quizPicked && this.quizPre
        ? [this.section('学长的考题 · 复测', () => this.renderQuizPost(model))]
        : []),
      this.section('建议卡', () => this.renderAdvice(model)),
      this.section('这周就能做的三件小事', () => this.renderTasks(model)),
      this.section('分享卡', () => this.renderShare(model)),
      this.section('图鉴', () => this.renderAtlas(atlas, model)),
      ...three, // C7：完整模式也加三屏
    ];
    // F8：sources 为空时不显示"资料来自"
    if (model.sources && model.sources.length > 0) {
      sections.push(this.section('资料来源', () => this.renderSources(model)));
    }
    return sections;
  }

  /** C7：三屏 section 组装（你的四年路线图 / 时间窗口 / 关键节点清单） */
  private buildThreeScreens(model: ReportModel): Section[] {
    if (!model.threeScreen) return [];
    return [
      this.section('你的四年', () => this.renderRoadmap(model)),
      this.section('时间窗口', () => this.renderWindows(model)),
      this.section('关键节点清单', () => this.renderKeyNodes(model)),
    ];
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
    this.fullFromQuickBtn.classList.toggle('hidden', !this.model?.quick);
  }

  /* ------------------------------ 各段内容 ------------------------------ */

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
    return wrap;
  }

  private renderAfterstory(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    for (const item of model.afterstory) {
      const card = document.createElement('div');
      card.className = 'report-after';
      const name = document.createElement('div');
      name.className = 'report-after-name';
      name.textContent = `${item.name} · ${item.role}`;
      const text = document.createElement('div');
      text.className = 'report-after-text';
      text.textContent = item.text;
      card.append(name, text);
      wrap.appendChild(card);
    }
    if (model.afterstory.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-muted';
      empty.textContent = '有些人没有出现，但他们都在自己的路上。';
      wrap.appendChild(empty);
    }
    return wrap;
  }

  private renderReplays(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    for (const replay of model.replays) {
      const card = document.createElement('div');
      card.className = 'report-replay';
      const q = document.createElement('div');
      q.className = 'report-replay-q';
      q.textContent = replay.replay;
      const a = document.createElement('div');
      a.className = 'report-replay-a';
      a.textContent = `你选了：${replay.choice}`;
      const hint = document.createElement('div');
      hint.className = 'report-replay-hint';
      hint.textContent = `如果当时……${replay.ifNot}`;
      card.append(q, a, hint);
      wrap.appendChild(card);
    }
    if (model.replays.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-muted';
      empty.textContent = '这一局走得太快，没留下太多可以回头的瞬间。';
      wrap.appendChild(empty);
    }
    return wrap;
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

  private renderTasks(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-tasks';
    model.smallTasks.forEach((task, index) => {
      const item = document.createElement('div');
      item.className = 'report-task';
      const no = document.createElement('span');
      no.className = 'report-task-no';
      no.textContent = String(index + 1);
      const text = document.createElement('span');
      text.textContent = task;
      item.append(no, text);
      wrap.appendChild(item);
    });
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
        const hint = document.createElement('div');
        hint.className = 'report-muted';
        hint.textContent = '长按图片保存到相册';
        holder.append(img, hint);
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

    // C7：导入日历按钮（只有开局填了入学年份才显示）
    if (model.enrollYear && model.keyNodes && model.keyNodes.length > 0) {
      const icsBtn = document.createElement('button');
      icsBtn.type = 'button';
      icsBtn.className = 'report-btn report-btn-secondary';
      icsBtn.textContent = '📅 导出日历 (.ics)';
      icsBtn.addEventListener('click', () => {
        const ics = generateICS({ enrollYear: model.enrollYear!, nodes: model.keyNodes! });
        const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `人生节点_${model.enrollYear}.ics`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      wrap.appendChild(icsBtn);
    } else if (!model.enrollYear) {
      const hint = document.createElement('div');
      hint.className = 'report-muted';
      hint.textContent = '※ 开局未填写入学年份，无法换算具体日历日期';
      wrap.appendChild(hint);
    }

    return wrap;
  }

  private renderAtlas(atlas: ReturnType<typeof loadAtlas>, model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');

    const stat = document.createElement('div');
    stat.className = 'report-atlas-stat';
    stat.textContent =
      `结局 ${atlas.endings.length}/${endingDefs.length} · ` +
      `称号 ${atlas.titles.length}/${titleDefs.length}`;
    wrap.appendChild(stat);

    const list = document.createElement('div');
    list.className = 'report-atlas-list';
    for (const title of model.titles) {
      const item = document.createElement('span');
      item.className = 'report-atlas-chip';
      item.textContent = title.name;
      list.appendChild(item);
    }
    wrap.appendChild(list);

    const note = document.createElement('div');
    note.className = 'report-muted';
    note.textContent = '结局与称号会记录在这台设备上，换设备不会同步。';
    wrap.appendChild(note);
    return wrap;
  }

  /* ---------------- C7：三屏 & 资料来源渲染 ---------------- */

  /** 简单 HTML escape（剧情数据里若有引号不会打断 innerHTML） */
  private escapeHTML(s: string): string {
    return s.replace(/[&<>"']/g, (c) => {
      const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return map[c] ?? c;
    });
  }

  /** Screen A：你的四年路线图 —— SVG 绘制
   *
   * 布局规则（per-stage 基准线 + 岔路自动折行）：
   *   1. 每个 stage 的基准 y = ROW_TOP + i * ROW_H（stage 标签就在这条线）
   *   2. 岔路每 FORKS_PER_ROW=4 个一折行，折行子行往下偏移 FORK_ROW_H=32px
   *   3. 节点圆点 + 室友卡片只在第一子行（cy=基准 y）
   *   4. 时间轴不再全局一条：每个有岔路/室友的 stage 画一条短横线
   *   5. viewBox VIEW_H 由"每个 stage 最大子行数"累加得到（prepass 算）
   */
  private renderRoadmap(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-roadmap';

    if (!model.roadmap || model.roadmap.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-empty';
      empty.textContent = '本局没有三年路线图数据';
      wrap.appendChild(empty);
      return wrap;
    }

    // 颜色映射（稳定 · 不随机）
    const FORK_COLOR: Record<string, string> = {
      kaoyan: '#67C23A', baoyan: '#9B59B6', job: '#409EFF', gwy: '#E6A23C',
    };
    const forkColor = (id: string): string => FORK_COLOR[id] ?? '#909399';

    // ==== SVG 常量 ====
    const STAGE_COL_W = 70;      // 左侧 stage 标签列宽
    const NODE_X = STAGE_COL_W + 40;   // 节点圆点 x
    const ROW_H = 40;            // 每行高度
    const ROW_TOP = 10;          // 第一行顶
    const NODE_R = 6;            // 节点圆点半径
    const FORK_GAP = 80;         // 岔路菱形（同一行内）的间距
    const FORKS_PER_ROW = 4;     // 每行最多岔路数（用户指定 >4 才折行）
    const FORK_ROW_H = 32;       // 折行子行间距
    const FORK_ROW_OFFSET = 8;   // 第一子行相对 stage 基准线的下偏移
    const ROOM_OFFSET = 160;     // 节点到室友卡片起点的预留
    const ROOM_CARD_MAX_W = 180; // foreignObject 室友卡片最大宽
    const CARD_GAP = 10;         // 室友卡片间距
    const RIGHT_MARGIN = 30;     // 右侧留白
    const BOTTOM_MARGIN = 30;    // 底部留白
    const MIN_W = 840;           // 最小 viewBox 宽

    // ---- 第一遍：算每个 stage 的子行数 + 全局 maxX / maxY ----
    const rows = model.roadmap;

    // 每个 stage 最多多少岔路子行（用于算 VIEW_H）
    const stageSubRowCounts: number[] = rows.map((stage) => {
      if (stage.forks.length === 0) return 0;
      return Math.ceil(stage.forks.length / FORKS_PER_ROW);
    });

    // 为了让折行后的岔路不挤到下一个 stage，扩展 ROW_H 取更大值
    // 基础 ROW_H + 有岔路的 stage 需要的额外子行空间
    let VIEW_H = ROW_TOP;
    for (let i = 0; i < rows.length; i++) {
      const extraForkSpace = (stageSubRowCounts[i] - 1) * FORK_ROW_H;
      VIEW_H += Math.max(ROW_H, ROW_H + extraForkSpace);
    }
    VIEW_H += BOTTOM_MARGIN;

    // maxX：和之前一样，但岔路最后一个菱形的 x 现在是"最后一行最后一个"
    const maxX = rows.reduce((acc, stage) => {
      let rowMaxX = NODE_X;
      if (stage.forks.length > 0 || stage.roommates.length > 0) {
        // 岔路最后一行、最后一个菱形的 x（折行后同一行内间距还是 FORK_GAP）
        const forkInLastRow = stage.forks.length % FORKS_PER_ROW || FORKS_PER_ROW;
        const lastForkX = NODE_X + 20 + forkInLastRow * FORK_GAP;
        rowMaxX = Math.max(rowMaxX, lastForkX);
        // 室友卡片（和之前一样，按全部岔路的占位预留）
        if (stage.roommates.length > 0) {
          const roomStartX = NODE_X + ROOM_OFFSET + FORKS_PER_ROW * FORK_GAP;
          const lastRoomX = roomStartX + stage.roommates.length * (ROOM_CARD_MAX_W + CARD_GAP) - CARD_GAP;
          rowMaxX = Math.max(rowMaxX, lastRoomX);
        }
      }
      return Math.max(acc, rowMaxX + RIGHT_MARGIN);
    }, MIN_W);

    const SVG_W = Math.round(maxX);

    // 外层 scroll 容器
    const scroll = document.createElement('div');
    scroll.className = 'report-roadmap-scroll';
    scroll.style.overflowX = 'auto';
    scroll.style.overflowY = 'hidden';
    scroll.style.borderRadius = '6px';

    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${SVG_W} ${VIEW_H}`);
    svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
    svg.setAttribute('class', 'report-roadmap-svg');
    svg.style.width = `${SVG_W}px`;
    svg.style.height = `${VIEW_H}px`;
    svg.style.display = 'block';
    svg.style.overflow = 'visible';

    // ---- 第二遍：逐行渲染 ----
    rows.forEach((stage, i) => {
      const baseY = ROW_TOP + i * ROW_H + stageSubRowCounts.slice(0, i).reduce((acc, n) => acc + Math.max(0, n - 1) * FORK_ROW_H, 0);

      // stage 标签（左侧）
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', '0');
      label.setAttribute('y', String(baseY + 4));
      label.setAttribute('class', 'report-roadmap-stage-label');
      label.setAttribute('text-anchor', 'start');
      label.textContent = stage.stage;
      svg.appendChild(label);

      const hasVisual = stage.forks.length > 0 || stage.roommates.length > 0;

      if (hasVisual) {
        // ---- per-stage 时间轴（短横线，贯穿到最右元素）----
        let axisEndX = NODE_X + 10 + stage.forks.length * FORK_GAP;
        if (stage.roommates.length > 0) {
          const roomEndX = NODE_X + ROOM_OFFSET + FORKS_PER_ROW * FORK_GAP + stage.roommates.length * (ROOM_CARD_MAX_W + CARD_GAP);
          axisEndX = Math.max(axisEndX, roomEndX);
        }
        const shortAxis = document.createElementNS(NS, 'line');
        shortAxis.setAttribute('x1', String(NODE_X - 10));
        shortAxis.setAttribute('y1', String(baseY));
        shortAxis.setAttribute('x2', String(Math.min(axisEndX, SVG_W - 10)));
        shortAxis.setAttribute('y2', String(baseY));
        shortAxis.setAttribute('stroke', '#555');
        shortAxis.setAttribute('stroke-width', '1');
        shortAxis.setAttribute('stroke-dasharray', '3 2');
        shortAxis.setAttribute('opacity', '0.5');
        svg.appendChild(shortAxis);

        // ---- 节点圆点 ----
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(NODE_X));
        dot.setAttribute('cy', String(baseY));
        dot.setAttribute('r', String(NODE_R));
        dot.setAttribute('fill', '#ffd76a');
        dot.setAttribute('stroke', '#333');
        dot.setAttribute('stroke-width', '1');
        svg.appendChild(dot);

        // ---- 岔路：按 FORKS_PER_ROW 自动折行 ----
        if (stage.forks.length > 0) {
          const diamondSize = 10;
          for (let k = 0; k < stage.forks.length; k++) {
            const fork = stage.forks[k];
            const subRow = Math.floor(k / FORKS_PER_ROW);
            const colInRow = k % FORKS_PER_ROW;
            const cy = baseY + FORK_ROW_OFFSET + subRow * FORK_ROW_H;
            const cx = NODE_X + 20 + colInRow * FORK_GAP;

            const color = forkColor(fork.branchId);
            const diamond = document.createElementNS(NS, 'polygon');
            diamond.setAttribute('points', `${cx},${cy - diamondSize} ${cx + diamondSize},${cy} ${cx},${cy + diamondSize} ${cx - diamondSize},${cy}`);
            diamond.setAttribute('fill', color);
            diamond.setAttribute('stroke', '#333');
            diamond.setAttribute('stroke-width', '1');
            svg.appendChild(diamond);

            const txt = document.createElementNS(NS, 'text');
            txt.setAttribute('x', String(cx));
            txt.setAttribute('y', String(cy - diamondSize - 4));
            txt.setAttribute('class', 'report-roadmap-fork-label');
            txt.setAttribute('text-anchor', 'middle');
            txt.textContent = fork.label;
            svg.appendChild(txt);
          }
        }

        // ---- 室友卡片（永远跟第一子行对齐：cy = baseY）----
        if (stage.roommates.length > 0) {
          const roomStartX = NODE_X + ROOM_OFFSET + FORKS_PER_ROW * FORK_GAP;
          const connector = document.createElementNS(NS, 'line');
          connector.setAttribute('x1', String(NODE_X + 10));
          connector.setAttribute('y1', String(baseY));
          connector.setAttribute('x2', String(roomStartX));
          connector.setAttribute('y2', String(baseY));
          connector.setAttribute('stroke', '#777');
          connector.setAttribute('stroke-width', '1');
          connector.setAttribute('stroke-dasharray', '2 2');
          svg.appendChild(connector);

          let rxCursor = roomStartX;
          for (const rm of stage.roommates) {
            const cardW = ROOM_CARD_MAX_W;
            const cardH = 36;

            const fo = document.createElementNS(NS, 'foreignObject');
            fo.setAttribute('x', String(rxCursor));
            fo.setAttribute('y', String(baseY - cardH / 2));
            fo.setAttribute('width', String(cardW));
            fo.setAttribute('height', String(cardH));

            const div = document.createElement('div');
            div.className = 'report-roommate-card';
            div.style.width = '100%';
            div.style.height = '100%';
            div.style.boxSizing = 'border-box';
            div.style.padding = '3px 6px';
            div.style.background = '#1f2a3a';
            div.style.border = '1px solid #4a9eff';
            div.style.borderRadius = '4px';
            div.style.overflow = 'hidden';
            div.style.whiteSpace = 'normal';
            div.style.lineHeight = '1.3';
            div.innerHTML =
              `<span class="report-roommate-name" style="color:#4a9eff;font-size:11px;font-weight:bold;">${this.escapeHTML(rm.name)}</span>` +
              `<span class="report-roommate-where" style="color:#b0c8d8;font-size:10px;"> → ${this.escapeHTML(rm.wentTo)}</span>`;

            fo.appendChild(div);
            svg.appendChild(fo);
            rxCursor += cardW + CARD_GAP;
          }
        }
      }
    });

    scroll.appendChild(svg);
    wrap.appendChild(scroll);

    // 图例
    const legend = document.createElement('div');
    legend.className = 'report-roadmap-legend';
    const items: Array<[string, string, string]> = [
      ['kaoyan', '考研', '#67C23A'],
      ['baoyan', '保研', '#9B59B6'],
      ['job', '就业', '#409EFF'],
      ['gwy', '考公', '#E6A23C'],
    ];
    for (const [, label, color] of items) {
      const span = document.createElement('span');
      span.className = 'report-roadmap-legend-item';
      const sw = document.createElement('span');
      sw.className = 'report-roadmap-legend-swatch';
      sw.style.backgroundColor = color;
      sw.style.display = 'inline-block';
      sw.style.width = '12px';
      sw.style.height = '12px';
      sw.style.marginRight = '4px';
      sw.style.borderRadius = '2px';
      span.appendChild(sw);
      span.append(`岔路：${label}`);
      legend.appendChild(span);
    }
    wrap.appendChild(legend);

    return wrap;
  }

  /** Screen B：时间窗口（本局路牌结果） */
  private renderWindows(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-windows';

    const subtitle = document.createElement('div');
    subtitle.className = 'report-muted';
    subtitle.textContent = '本局出现过的机会路牌；具体时间以当年官方通知为准';
    wrap.appendChild(subtitle);

    if (!model.windows || model.windows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-empty';
      empty.textContent = '本局没有机会路牌数据';
      wrap.appendChild(empty);
      return wrap;
    }

    for (const w of model.windows) {
      const row = document.createElement('div');
      row.className = 'report-window-row';
      const result = w.result === 'caught' ? '赶上' : '错过';
      const cls = w.result === 'caught' ? 'caught' : 'missed';

      const label = document.createElement('span');
      label.className = `report-window-result ${cls}`;
      label.textContent = result;
      row.appendChild(label);

      const text = document.createElement('span');
      text.className = 'report-window-title';
      text.textContent = w.title;
      row.appendChild(text);

      // 错过的话牌 → 显示 keyNode 提示
      if (w.result === 'missed' && w.when) {
        const tip = document.createElement('div');
        tip.className = 'report-window-tip';
        tip.innerHTML = `📅 ${w.when}`;
        if (w.prepare) {
          const p = document.createElement('div');
          p.className = 'report-window-tip';
          p.textContent = `准备：${w.prepare}`;
          row.appendChild(p);
        }
        if (w.official) {
          const o = document.createElement('div');
          o.className = 'report-window-tip';
          o.textContent = `官方：${w.official.name}`;
          row.appendChild(o);
        }
        row.appendChild(tip);
      }

      wrap.appendChild(row);
    }

    const footer = document.createElement('div');
    footer.className = 'report-muted report-window-footer';
    footer.textContent = '具体时间以当年官方通知为准';
    wrap.appendChild(footer);
    return wrap;
  }

  /** Screen C：关键节点清单（按岔路 tags 排序 + 错过标记） */
  private renderKeyNodes(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-keynodes';

    if (!model.keyNodes || model.keyNodes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-empty';
      // F8：没有 verified 节点时显示"资料整理中"（内容团队还在核实日期/来源）
      empty.textContent = '关键节点资料整理中';
      wrap.appendChild(empty);
      return wrap;
    }

    // 按 stage 分组
    const byStage = new Map<string, typeof model.keyNodes>();
    for (const kn of model.keyNodes) {
      const arr = byStage.get(kn.stage) ?? [];
      arr.push(kn);
      byStage.set(kn.stage, arr);
    }

    for (const [stage, nodes] of byStage) {
      const stageDiv = document.createElement('div');
      stageDiv.className = 'report-keynodes-stage';
      const h = document.createElement('div');
      h.className = 'report-keynodes-stage-title';
      h.textContent = stage;
      stageDiv.appendChild(h);

      for (const kn of nodes) {
        const item = document.createElement('div');
        item.className = 'report-keynode-item';
        if (kn.matched) item.classList.add('matched');
        if (kn.missedWindow) item.classList.add('missed');

        const title = document.createElement('span');
        title.className = 'report-keynode-title';
        title.textContent = kn.title;
        item.appendChild(title);

        const tags = document.createElement('span');
        tags.className = 'report-keynode-tags';
        tags.textContent = kn.tags.map((t) => `#${t}`).join(' ');
        item.appendChild(tags);

        const desc = document.createElement('div');
        desc.className = 'report-keynode-desc';
        desc.textContent = `${kn.when} · ${kn.prepare}`;
        item.appendChild(desc);

        if (kn.matched) {
          const mark = document.createElement('span');
          mark.className = 'report-keynode-mark matched-mark';
          mark.textContent = '匹配你的岔路';
          item.appendChild(mark);
        }
        if (kn.missedWindow) {
          const mark = document.createElement('span');
          mark.className = 'report-keynode-mark missed-mark';
          mark.textContent = '对应机会路牌错过';
          item.appendChild(mark);
        }

        stageDiv.appendChild(item);
      }
      wrap.appendChild(stageDiv);
    }
    return wrap;
  }

  /** 资料来源面板 */
  private renderSources(model: ReportModel): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'report-sources';

    const intro = document.createElement('div');
    intro.className = 'report-muted';
    intro.textContent = '剧情根据公开资料归纳改编';
    wrap.appendChild(intro);

    if (!model.sources || model.sources.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'report-empty';
      empty.textContent = '暂无资料来源列表';
      wrap.appendChild(empty);
      return wrap;
    }

    const list = document.createElement('div');
    list.className = 'report-sources-list';
    for (const s of model.sources) {
      const row = document.createElement('div');
      row.className = 'report-source-row';
      const a = document.createElement('a');
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.href = s.url;
      a.textContent = s.name;
      row.appendChild(a);
      const dom = document.createElement('span');
      dom.className = 'report-source-domain';
      dom.textContent = s.domain;
      row.appendChild(dom);
      list.appendChild(row);
    }
    wrap.appendChild(list);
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
