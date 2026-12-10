/**
 * 岔路口（C5）纯逻辑层。
 * 不依赖 Phaser 与 DOM，Node 可直接引用。
 *
 * 状态机：
 *   接近岔路口 at - 主角自动减速停下 → forkActive=true，waiting=true
 *   ↑/S (或 W/↓) 切换高亮分支（或触屏点击）
 *   D (前进键) → 确认选中分支 → 应用 effect + flag → 室友沿其他路退场
 *   选中后继续走
 *
 * 分支不隐藏——条件不满足的分支显示为 locked（灰色，带 hint 文字），
 * 仍可切换高亮，但按 D 时会判定 blocked 不确认。
 */
import { check } from './conditions';
import { apply } from './effects';
import type { GameMode } from './mode';
import type { ForkBranch, ForkResult, ForkSign } from './types';
import type { GameState } from './types';

/** 岔路口状态（渲染层每帧查询） */
export type ForkStatus = 'inactive' | 'approaching' | 'active' | 'chosen';

/** 查询当前 state 下的可用岔路口 */
export function forksForScene(
  forkList: ForkSign[],
  state: GameState,
  mode: GameMode,
): ForkSign[] {
  const { year, term, sceneId } = state;
  return forkList.filter((f) => {
    if (f.modes && !f.modes.includes(mode)) return false;
    const years = Array.isArray(f.year) ? f.year : [f.year];
    if (!years.includes(year)) return false;
    const terms = Array.isArray(f.term) ? f.term : [f.term];
    if (!terms.includes(term)) return false;
    if (f.scene !== sceneId) return false;
    // 已经选过的岔路口跳过（防止进场景重复触发）
    if ((state.forks ?? []).some((r) => r.forkId === f.id)) return false;
    return true;
  });
}

/** 查询某岔路口在当前 local distance 下的状态（approaching 启动渲染，active 停住交互） */
export function forkStatus(
  fork: ForkSign,
  state: GameState,
  localDistance: number,
): ForkStatus {
  if ((state.forks ?? []).some((r) => r.forkId === fork.id)) return 'chosen';
  if (localDistance >= fork.at - 120) return 'active';
  if (localDistance >= fork.at - 280) return 'approaching';
  return 'inactive';
}

/** 某分支条件是否满足 */
export function branchReady(branch: ForkBranch, state: GameState): boolean {
  return !branch.require || check(branch.require, state);
}

/**
 * 选择分支——应用 effect / flag，写 state.forks。
 * 只允许 ready 分支被选；非 ready 分支可高亮但不能确认。
 */
export function chooseBranch(
  fork: ForkSign,
  branch: ForkBranch,
  state: GameState,
): ForkResult | null {
  if (!branchReady(branch, state)) return null;
  // 去重锁（同一岔路口只能选一次）
  if ((state.forks ?? []).some((r) => r.forkId === fork.id)) return null;

  if (branch.effect) apply(branch.effect, state);
  if (branch.flag && !state.flags.includes(branch.flag)) state.flags.push(branch.flag);

  const result: ForkResult = {
    forkId: fork.id,
    branchId: branch.id,
    year: state.year,
    term: state.term,
  };
  state.forks = state.forks ?? [];
  state.forks.push(result);
  return result;
}

/** 查询岔路口的已选分支（结局判定用） */
export function findForkResult(state: GameState, forkId: string): ForkResult | undefined {
  return (state.forks ?? []).find((r) => r.forkId === forkId);
}
