/**
 * 机会路牌（Window Sign）纯逻辑层。
 * 不依赖 Phaser 与 DOM，Node 可直接引用。
 *
 * 核心状态机：
 *   upcoming    —— 路牌还没进入视野（distance < at）
 *   open_ready  —— 进入开放区间 [at, at+span] 且 require 满足
 *   open_blocked —— 进入开放区间 [at, at+span] 但 require 不满足
 *   taken       —— 已被 takeWindow() 处理过（去重锁）
 *   missed      —— distance > at+span 且未 taken
 *
 * 渲染层 RoadScene.update(distance) 每帧调用 statusOf() 得到当前状态，
 * 根据状态决定路牌显示样式 + 是否允许 W 键/触屏触发 takeWindow()。
 */
import { check } from './conditions';
import { apply } from './effects';
import type { GameMode } from './mode';
import type { GameState, WindowResult, WindowSign, WindowStatus } from './types';

/** 路牌开放路程默认值 */
export const DEFAULT_WINDOW_SPAN = 400;

/** 判断路牌当前是否在场景内该出现（年份/学期/场景条件匹配 + 模式匹配） */
export function windowsForScene(
  signList: WindowSign[],
  state: GameState,
  mode: GameMode,
): WindowSign[] {
  const { year, term, sceneId } = state;
  return signList.filter((sign) => {
    // 模式过滤
    if (sign.modes && !sign.modes.includes(mode)) return false;
    // 年份
    const years = Array.isArray(sign.year) ? sign.year : [sign.year];
    if (!years.includes(year)) return false;
    // 学期
    const terms = Array.isArray(sign.term) ? sign.term : [sign.term];
    if (!terms.includes(term)) return false;
    // 场景
    if (sign.scene !== sceneId) return false;
    return true;
  });
}

/**
 * 查询某块路牌在当前 state + local distance 下的状态。
 *
 * 判定顺序（优先级从高到低）：
 *   1. state.windows 里已有 result → 直接返回 taken / missed
 *   2. localDistance > at + span → missed（走过开放区间）
 *   3. localDistance < at → upcoming（还没出现）
 *   4. localDistance ∈ [at, at + span] 且 require 满足 → open_ready
 *   5. localDistance ∈ [at, at + span] 且 require 不满足 → open_blocked
 */
export function windowStatus(
  sign: WindowSign,
  state: GameState,
  localDistance: number,
): WindowStatus {
  const takenRecord = findRecord(state, sign.id);
  if (takenRecord) return takenRecord.result;

  const span = sign.span ?? DEFAULT_WINDOW_SPAN;
  if (localDistance >= sign.at + span) return 'missed';
  if (localDistance < sign.at) return 'upcoming';

  const requireOk = !sign.require || check(sign.require, state);
  return requireOk ? 'open_ready' : 'open_blocked';
}

/** state.windows 里查某块路牌的已有 result；缺省 windows 为空数组（兼容旧存档） */
export function findRecord(state: GameState, signId: string): WindowResult | undefined {
  return (state.windows ?? []).find((r) => r.id === signId);
}

/** 走进去：应用 onTake 效果，写 state.windows[id]=taken，去重锁 */
export function takeWindow(
  sign: WindowSign,
  state: GameState,
  localDistance: number,
): WindowResult {
  const existing = findRecord(state, sign.id);
  if (existing) return existing; // 去重：同一路牌不重复处理

  if (sign.onTake) apply(sign.onTake, state);

  const record: WindowResult = {
    id: sign.id,
    result: 'taken',
    year: state.year,
    term: state.term,
    at: localDistance,
  };

  state.windows = state.windows ?? [];
  state.windows.push(record);
  return record;
}

/** 错过：应用 onMiss 效果，写 state.windows[id]=missed，去重锁 */
export function missWindow(
  sign: WindowSign,
  state: GameState,
  localDistance: number,
  reason: 'blocked' | 'passed' = 'passed',
): WindowResult {
  const existing = findRecord(state, sign.id);
  if (existing) return existing;

  if (sign.onMiss) apply(sign.onMiss, state);

  const record: WindowResult = {
    id: sign.id,
    result: 'missed',
    year: state.year,
    term: state.term,
    at: localDistance,
    reason,
  };

  state.windows = state.windows ?? [];
  state.windows.push(record);
  return record;
}

/**
 * 检查某个 local distance（路牌 at / at+span）跟场景内已有事件标记（fixed + 均分随机）
 * 是否有至少 minGap 的间隔。供 validate 静态检查 + RoadScene 运行时调度器参考。
 *
 * @param signAt 路牌 local distance
 * @param sceneLength 场景长度
 * @param fixed 时间轴里的 fixed events 列表（local at）
 * @param randomSlots 时间轴里的 slots 数（均分位置由 scheduler.ts 公式算出）
 * @param minGap 最小间隔，默认 160
 */
export function windowHasMinGap(
  signAt: number,
  sceneLength: number,
  fixed: { at: number; event: string }[],
  randomSlots: number,
  minGap = 160,
): { ok: boolean; conflict?: { at: number; kind: 'fixed' | 'random' } } {
  // 时间轴 fixed events
  for (const f of fixed) {
    if (Math.abs(signAt - f.at) < minGap) {
      return { ok: false, conflict: { at: f.at, kind: 'fixed' } };
    }
  }
  // scheduler.ts 的随机事件均分：localAt = length * (i+1) / (slots+1)
  for (let i = 0; i < randomSlots; i++) {
    const localAt = Math.round((sceneLength * (i + 1)) / (randomSlots + 1));
    if (Math.abs(signAt - localAt) < minGap) {
      return { ok: false, conflict: { at: localAt, kind: 'random' } };
    }
  }
  return { ok: true };
}
