/**
 * 结局判定：按 priority 从小到大检查，第一个满足条件的生效。
 * 纯逻辑，输入状态、输出结局，方便 Node 脚本直接调用。
 */
import { check } from './conditions';
import type { Condition, GameState } from './types';

export interface EndingDef {
  id: string;
  name: string;
  text: string;
  priority: number;
  condition?: Condition;
  /** 兜底结局：没有条件，永远命中 */
  always?: boolean;
}

/** 返回命中的结局；没有兜底时返回最后一个 */
export function resolveEnding(state: GameState, endings: EndingDef[]): EndingDef {
  if (endings.length === 0) {
    throw new Error('resolveEnding: endings 不能为空');
  }
  const sorted = [...endings].sort((a, b) => a.priority - b.priority);

  for (const ending of sorted) {
    if (ending.always) return ending;
    if (ending.condition && check(ending.condition, state)) return ending;
  }

  return sorted[sorted.length - 1];
}
