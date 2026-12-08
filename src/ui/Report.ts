/**
 * 结局报告：可滚动的 HTML 报告，按段落逐步展开，支持逐段跳过。
 * 所有选择逻辑在 core/report.ts，这里只负责显示与交互。
 */
import { bus, BUS } from '../bus';
import type { GameEndedPayload } from '../bus';
import type { AdviceCategory } from '../core/advice';
import { crushAfterstory, crushName } from '../core/farewell';
import { buildReport, reportPlayCodeForDuration } from '../core/report';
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
  majorDefs,
  reportData,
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
    };
    this.reportInput = input;
    this.codeEl = null;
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
    if (model.quick) {
      return [
        this.section('你的去向', () => this.renderEnding(model)),
        this.section('三张建议卡', () => this.renderAdvice(model)),
        this.section('分享卡', () => this.renderShare(model)),
      ];
    }
    return [
      this.section('你的去向', () => this.renderEnding(model)),
      this.section('后日谈', () => this.renderAfterstory(model)),
      this.section('人生回放', () => this.renderReplays(model)),
      this.section('建议卡', () => this.renderAdvice(model)),
      this.section('这周就能做的三件小事', () => this.renderTasks(model)),
      this.section('分享卡', () => this.renderShare(model)),
      this.section('图鉴', () => this.renderAtlas(atlas, model)),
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

    const art = document.createElement('div');
    art.className = 'report-illustration';
    art.style.background =
      'linear-gradient(160deg, #1c2740 0%, #3a2f4a 55%, #6b4a48 100%)';
    const artName = document.createElement('div');
    artName.className = 'report-illustration-name';
    artName.textContent = model.ending.name;
    const artHint = document.createElement('div');
    artHint.className = 'report-illustration-hint';
    artHint.textContent = '插画占位 · 最终版在后续阶段替换';
    art.append(artName, artHint);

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

    wrap.append(art, kicker, text, attrs);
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
