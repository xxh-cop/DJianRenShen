/**
 * 结局判定：按 priority 从小到大检查，第一个满足条件的生效。
 * 纯逻辑，输入状态、输出结局，方便 Node 脚本直接调用。
 * F11 B46：快速模式优先用 quickCondition，没有时回退 condition。
 */
import { check } from './conditions';
import type { Condition, GameState } from './types';
import type { GameMode } from './mode';

export interface EndingDef {
  id: string;
  name: string;
  /** F8：报告顶部标题；未提供时回退 name */
  title?: string;
  /** F8：副标题（一句故事钩子）；未提供时回退 text 第一句 */
  subtitle?: string;
  text: string;
  priority: number;
  condition?: Condition;
  /** F11 B46：快速模式专用阈值（事件量减半，所以阈值按 ×0.8 降低） */
  quickCondition?: Condition;
  /** 兜底结局：没有条件，永远命中 */
  always?: boolean;
}

/** 返回命中的结局；没有兜底时返回最后一个 */
export function resolveEnding(
  state: GameState,
  endings: EndingDef[],
  mode: GameMode = 'full',
): EndingDef {
  if (endings.length === 0) {
    throw new Error('resolveEnding: endings 不能为空');
  }
  const sorted = [...endings].sort((a, b) => a.priority - b.priority);

  for (const ending of sorted) {
    if (ending.always) return ending;
    // F11 B46：快速模式优先用 quickCondition
    const cond = mode === 'quick' && ending.quickCondition
      ? ending.quickCondition
      : ending.condition;
    if (cond && check(cond, state)) return ending;
  }

  return sorted[sorted.length - 1];
}
