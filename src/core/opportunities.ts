/**
 * T5 机会系统核心（纯逻辑，无 DOM/Phaser 依赖）。
 *
 * 单一更新入口 + 绝对距离戳（deadline 按 distance），不会出现暂停时持续消耗的 bug。
 * 状态：upcoming → open_ready / open_blocked → taken / missed
 *
 * 状态判定统一由 opportunityStatus() 做；所有路径（渲染、交互、结算）都调用这一个函数。
 */
import opportunitiesData from '../data/opportunities.json';
import type { OpportunityResumeLine } from './resume';
import type { GameState, Condition, Change, Effect } from './types';
import { check as checkCondition } from './conditions';
import { apply } from './effects';

export interface OpportunityStage { year: number | number[]; term: string | string[]; }

export interface Opportunity {
  id: string;
  name: string;
  stage: OpportunityStage;
  scene: string;
  /** 可进入的位置（距离 distance，沿走路线） */
  at: number;
  /** 窗口长度（沿 distance 方向，超过则截止） */
  span: number;
  deadline?: number;
  kind: string;
  cost: 0 | 1 | 2;
  paths?: Array<'study' | 'job' | 'civil' | 'free'>;
  requires?: Condition;
  lockedText?: string;
  unlocks?: string[];
  effects?: Effect;
  takeText: string;
  missText: string;
  take?: { mode: string };
  resumeLine?: OpportunityResumeLine;
  companion?: string;
  nodeId?: string;
  /** 现实里的月份（路牌上方小字，如 "3 月"） */
  month?: string;
  /** 错过时，毕业车票上留下的那句话 */
  missedLater?: string;
  /** 这件事已经不需要了的条件（满足时不记错过） */
  skipIf?: Condition;
  neverExpires?: boolean;
  /** T10：对应学长考题 quiz 的 id 数组，路牌显示「学长的考题 · 答案在这里」 */
  quizIds?: string[];
  previewWith?: string;
}

export type OpportunityStatus =
  | 'upcoming'
  | 'previewed'
  | 'open_ready'
  | 'open_blocked'
  | 'taken'
  | 'missed';

export interface OpportunityRecord {
  id: string;
  status: 'taken' | 'missed';
  energyCost?: number;
  attrsDelta?: Record<string, number>;
  flagsSet?: string[];
}

export interface SemesterOpportunitySummary {
  year: number;
  term: string;
  total: number;
  taken: number;
  missed: number;
  energyUsed: number;
  energyStart: number;
  energyLeft: number;
}

/** GameState.energy 默认值 */
export const ENERGY_PER_TERM = 3;
export const ENERGY_MAX = 3;

/** 按 year/term/scene 过滤 */
export function opportunitiesForScene(year: number, term: string, scene: string): Opportunity[] {
  return allOpportunities().filter((o) => matchStage(o, year, term) && o.scene === scene);
}

export function opportunitiesForYearTerm(year: number, term: string): Opportunity[] {
  return allOpportunities().filter((o) => matchStage(o, year, term));
}

export function allOpportunities(): Opportunity[] {
  return (opportunitiesData as any).opportunities as Opportunity[];
}

function matchStage(o: Opportunity, year: number, term: string): boolean {
  const y = Array.isArray(o.stage.year) ? o.stage.year : [o.stage.year];
  const t = Array.isArray(o.stage.term) ? o.stage.term : [o.stage.term];
  return y.includes(year) && t.includes(term);
}

/** 机会的终点距离（截止距离）。neverExpires 的永不截止。 */
export function opportunityDeadline(o: Opportunity): number | null {
  if (o.neverExpires) return null;
  return (o.deadline ?? (o.at + o.span));
}

/** 状态机判定（统一入口）。 */
export function opportunityStatus(
  o: Opportunity,
  currentDistance: number,
  state: GameState,
): OpportunityStatus {
  const taken = state.flags.includes(`opt_${o.id}_taken`);
  if (taken) return 'taken';

  const deadline = opportunityDeadline(o);
  if (deadline !== null && currentDistance > deadline) return 'missed';

  const start = o.at;
  // 进入屏幕范围（at - 120 作为预告距离）
  if (currentDistance < start - 120) {
    if (o.previewWith && state.flags.includes(o.previewWith)) return 'previewed';
    return 'upcoming';
  }

  if (checkCondition(o.requires ?? { all: [] }, state)) return 'open_ready';
  return 'open_blocked';
}

/** 进入机会：结算精力 + 效果 + 写变化列表。精力不足时硬撑，心态 -10。 */
export interface TakeResult {
  ok: boolean;
  changes: Change[];
  message?: string;
  hardPush?: boolean;
  blockedReason?: string;
  record?: OpportunityRecord;
}

export function tryTakeOpportunity(o: Opportunity, state: GameState): TakeResult {
  if (o.requires && !checkCondition(o.requires, state)) {
    return { ok: false, changes: [], blockedReason: o.lockedText ?? '条件未满足' };
  }
  if (o.paths && o.paths.length > 0 && state.path && !o.paths.includes(state.path as any)) {
    return { ok: false, changes: [], blockedReason: '这条机会可能不适合你当前走的路' };
  }

  const currentEnergy = state.energy ?? ENERGY_PER_TERM;
  const enough = currentEnergy >= o.cost;
  const actualCost = enough ? o.cost : currentEnergy;

  const changes: Change[] = [];

  // 精力结算
  changes.push({ key: 'energy', value: (state.energy ?? 0) - actualCost });
  if (!enough) changes.push({ key: 'mood', delta: -10 });

  // 机会自带的 effect
  if (o.effects && Object.keys(o.effects).length > 0) {
    const effChanges = apply(o.effects, state);
    changes.push(...effChanges);
  }

  // 固定解锁标记
  changes.push({ key: `flag:opt_${o.id}_taken`, value: true });
  changes.push({ key: `flag:opt_${o.id}_done`, value: true });
  changes.push({ key: `flag:${o.id}`, value: true }); // T8：裸 id 也设，endings 条件直接读机会 id
  if (o.unlocks) {
    for (const f of o.unlocks) changes.push({ key: `flag:${f}`, value: true });
  }

  const attrsDelta: Record<string, number> = {};
  const flagsSet: string[] = [];
  for (const c of changes) {
    if (c.key === 'mood' || c.key === 'study' || c.key === 'skill' || c.key === 'exp' ||
        c.key === 'social' || c.key === 'money' || c.key.startsWith('rel:')) {
      if (c.delta) attrsDelta[c.key] = (attrsDelta[c.key] ?? 0) + c.delta;
    }
    if (c.key.startsWith('flag:') && c.value === true) flagsSet.push(c.key.slice(5));
  }

  return {
    ok: true,
    changes,
    hardPush: !enough,
    record: {
      id: o.id,
      status: 'taken',
      energyCost: actualCost,
      attrsDelta: Object.keys(attrsDelta).length > 0 ? attrsDelta : undefined,
      flagsSet: flagsSet.length > 0 ? flagsSet : undefined,
    },
  };
}

/** 某个机会是否在当前学期 + 路线下展示 */
export function isOpportunityActive(o: Opportunity, year: number, term: string, path?: string): boolean {
  if (!matchStage(o, year, term)) return false;
  if (o.paths && o.paths.length > 0 && path && !o.paths.includes(path as any)) return false;
  return true;
}

/** 错过的机会（distance > deadline 且没 taken） */
export function computeMissedOpportunities(state: GameState): Opportunity[] {
  const missed: Opportunity[] = [];
  for (const o of allOpportunities()) {
    if (state.flags.includes(`opt_${o.id}_taken`)) continue;
    if (o.neverExpires) continue;
    const dl = opportunityDeadline(o);
    if (dl !== null && state.distance > dl) missed.push(o);
  }
  return missed;
}

/** 学期小结 */
export function semesterOpportunitySummary(
  year: number,
  term: string,
  stateAtStart: GameState,
  stateAtEnd: GameState,
): SemesterOpportunitySummary {
  const all = opportunitiesForYearTerm(year, term);
  let taken = 0, missed = 0, energyUsed = 0;
  for (const o of all) {
    if (stateAtEnd.flags.includes(`opt_${o.id}_taken`)) {
      taken++;
      energyUsed += o.cost;
    } else if (!o.neverExpires) {
      const dl = opportunityDeadline(o);
      if (dl !== null && stateAtEnd.distance > dl) missed++;
    }
  }
  return {
    year, term,
    total: all.length,
    taken, missed,
    energyUsed,
    energyStart: stateAtStart.energy ?? ENERGY_PER_TERM,
    energyLeft: stateAtEnd.energy ?? 0,
  };
}
