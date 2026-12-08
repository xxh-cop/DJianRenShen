/**
 * 有效游戏时间聚合：只累计游戏处于活动状态的时间。
 * 纯逻辑：时钟与可见性由浏览器层注入，Node 测试可使用假时钟。
 */
import type { GameMode } from './mode';

export type DurationCategory =
  | 'walk'
  | 'dialog'
  | 'choice'
  | 'minigame'
  | 'transition'
  | 'farewell'
  | 'report'
  | 'other';

export interface DurationSummary {
  mode: GameMode;
  totalSeconds: number;
  byCategory: Record<DurationCategory, number>;
  byYear: Record<string, number>;
  scenes: Record<string, number>;
  vistas: Record<string, number>;
  minigames: Record<string, number>;
  /** 报告打开前的前段时间，便于先生成试玩码 */
  beforeReportSeconds: number;
  /** 被暂停 / 后台排除的毫秒数，仅用于诊断 */
  excludedSeconds: number;
}

const CATEGORIES: DurationCategory[] = [
  'walk', 'dialog', 'choice', 'minigame', 'transition', 'farewell', 'report', 'other',
];

interface Span {
  category: DurationCategory;
  key?: string;
  year?: number;
  sceneId?: string;
  vista?: string;
  minigameId?: string;
}

function emptyCategories(): Record<DurationCategory, number> {
  return Object.fromEntries(CATEGORIES.map((category) => [category, 0])) as Record<DurationCategory, number>;
}

/** 旧调用没有摘要时，用已累计秒数构造一个仅含总量的起点。 */
export function emptyDurationSummary(mode: GameMode, totalSeconds = 0): DurationSummary {
  const byCategory = emptyCategories();
  byCategory.other = totalSeconds;
  return {
    mode,
    totalSeconds,
    byCategory,
    byYear: {},
    scenes: {},
    vistas: {},
    minigames: {},
    beforeReportSeconds: totalSeconds,
    excludedSeconds: 0,
  };
}

function copyMap(target: Map<string, number>, record: Record<string, number> | undefined): void {
  if (!record) return;
  for (const [key, seconds] of Object.entries(record)) {
    if (Number.isFinite(seconds) && seconds > 0) target.set(key, Math.round(seconds * 1000));
  }
}

export class DurationTracker {
  private startedAt: number | null = null;
  private accumulatedMs = 0;
  private excludedMs = 0;
  private active = true;
  private pausedAt: number | null = null;
  private pauseReason: 'hidden' | 'inactive' = 'inactive';
  private span: Span = { category: 'other' };
  private readonly categoryMs = new Map<DurationCategory, number>();
  private readonly yearMs = new Map<string, number>();
  private readonly sceneMs = new Map<string, number>();
  private readonly vistaMs = new Map<string, number>();
  private readonly minigameMs = new Map<string, number>();
  private reportStarted = false;

  constructor(readonly mode: GameMode, private now: () => number = () => performance.now()) {}

  /** 从场景切换前的摘要继续，保留此前的学年 / 场景 / 小游戏分段。 */
  static fromSummary(
    summary: DurationSummary,
    now?: () => number,
  ): DurationTracker {
    const tracker = new DurationTracker(summary.mode, now);
    tracker.excludedMs = Math.max(0, Math.round(summary.excludedSeconds * 1000));
    copyMap(tracker.categoryMs, summary.byCategory);
    copyMap(tracker.yearMs, summary.byYear);
    copyMap(tracker.sceneMs, summary.scenes);
    copyMap(tracker.vistaMs, summary.vistas);
    copyMap(tracker.minigameMs, summary.minigames);
    // totalSeconds 会取整；用分类毫秒恢复，避免跨场景交接时多出最多 0.5 秒。
    tracker.accumulatedMs = [...tracker.categoryMs.values()].reduce((sum, ms) => sum + ms, 0);
    return tracker;
  }

  /** 开始 / 恢复计时；重复 start 不会重复累计。 */
  start(): void {
    if (this.startedAt === null && this.active) this.startedAt = this.now();
  }

  /** 暂停（页面 hidden、切到非游戏界面等），返回本段有效毫秒。 */
  pause(reason: 'hidden' | 'inactive' = 'inactive'): number {
    const now = this.now();
    let elapsed = 0;
    if (this.startedAt !== null) {
      elapsed = Math.max(0, now - this.startedAt);
      this.accumulatedMs += elapsed;
      this.addSpan(elapsed, this.span);
      this.startedAt = null;
    }
    this.pausedAt = now;
    this.pauseReason = reason;
    return elapsed;
  }

  resume(): void {
    const now = this.now();
    if (this.pauseReason === 'hidden' && this.pausedAt !== null) {
      this.excludedMs += Math.max(0, now - this.pausedAt);
    }
    this.pausedAt = null;
    this.active = true;
    this.start();
  }

  setActive(active: boolean, reason: 'hidden' | 'inactive' = 'inactive'): void {
    if (active) {
      this.resume();
      return;
    }
    if (this.active || this.startedAt !== null) this.pause(reason);
    this.active = false;
  }

  /** 切换当前分段；会先结算上一段。 */
  setSpan(span: Partial<Span> & { category: DurationCategory }): void {
    if (this.startedAt !== null) {
      const now = this.now();
      const elapsed = Math.max(0, now - this.startedAt);
      this.accumulatedMs += elapsed;
      this.addSpan(elapsed, this.span);
      this.startedAt = now;
    }
    this.span = { ...span };
  }

  setContext(context: { year?: number; sceneId?: string; vista?: string }): void {
    this.span = { ...this.span, ...context };
  }

  startReport(): void {
    if (this.reportStarted) return;
    this.reportStarted = true;
    this.setSpan({ category: 'report' });
    if (this.startedAt === null && this.active) this.start();
  }

  /** 报告关闭 / 重开 / 转完整时调用；幂等。 */
  finishReport(): void {
    if (!this.reportStarted) return;
    this.pause('inactive');
    this.reportStarted = false;
    this.active = false;
  }

  get totalMs(): number {
    const current = this.startedAt === null ? 0 : Math.max(0, this.now() - this.startedAt);
    return this.accumulatedMs + current;
  }

  get totalSeconds(): number {
    return Math.round(this.totalMs / 1000);
  }

  get beforeReportSeconds(): number {
    const currentReport = this.span.category === 'report' && this.startedAt !== null
      ? Math.max(0, this.now() - this.startedAt)
      : 0;
    const report = (this.categoryMs.get('report') ?? 0) + currentReport;
    return Math.max(0, Math.round((this.totalMs - report) / 1000));
  }

  snapshot(): DurationSummary {
    // 先把当前段计入只读副本，不改变 startedAt，避免每帧产生额外计时漂移。
    const current = this.startedAt === null ? 0 : Math.max(0, this.now() - this.startedAt);
    const totals = new Map(this.categoryMs);
    this.addTo(totals, this.span.category, current);
    const byCategory = emptyCategories();
    for (const category of CATEGORIES) byCategory[category] = roundSeconds(totals.get(category) ?? 0);
    const reportMs = (this.categoryMs.get('report') ?? 0)
      + (this.span.category === 'report' ? current : 0);
    return {
      mode: this.mode,
      totalSeconds: roundSeconds(this.totalMs),
      byCategory,
      byYear: mapSeconds(this.yearMs, this.span, current, 'year'),
      scenes: mapSeconds(this.sceneMs, this.span, current, 'sceneId'),
      vistas: mapSeconds(this.vistaMs, this.span, current, 'vista'),
      minigames: mapSeconds(this.minigameMs, this.span, current, 'minigameId'),
      beforeReportSeconds: Math.max(0, Math.round((this.totalMs - reportMs) / 1000)),
      excludedSeconds: roundSeconds(this.excludedMs),
    };
  }

  private addSpan(ms: number, span: Span): void {
    if (ms <= 0) return;
    this.addTo(this.categoryMs, span.category, ms);
    if (span.year !== undefined) this.addTo(this.yearMs, String(span.year), ms);
    if (span.sceneId) this.addTo(this.sceneMs, span.sceneId, ms);
    if (span.vista) this.addTo(this.vistaMs, span.vista, ms);
    if (span.minigameId) this.addTo(this.minigameMs, span.minigameId, ms);
  }

  private addTo(map: Map<string, number>, key: string, ms: number): void {
    map.set(key, (map.get(key) ?? 0) + ms);
  }
}

function roundSeconds(ms: number): number {
  return Math.round(ms) / 1000;
}

function mapSeconds(
  stored: Map<string, number>,
  span: Span,
  current: number,
  key: 'year' | 'sceneId' | 'vista' | 'minigameId',
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [id, ms] of stored) result[id] = roundSeconds(ms);
  const value = span[key];
  if (value !== undefined && current > 0) {
    const id = String(value);
    result[id] = roundSeconds((stored.get(id) ?? 0) + current);
  }
  return result;
}
