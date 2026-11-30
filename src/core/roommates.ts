/**
 * 室友线结局解析。
 * 与去向结局一样按 priority 升序判定：命中 condition 或 always 即选中，
 * 都不命中时取最后一个（通常是 always 兜底）。
 */
import { check } from './conditions';
import type { GameState, RoommateData, RoommateResult } from './types';

export function resolveRoommateOutcomes(
  state: GameState,
  data: RoommateData,
): RoommateResult[] {
  return data.roommates.map((rm) => {
    const sorted = [...rm.outcomes].sort((a, b) => a.priority - b.priority);
    const matched = sorted.find(
      (o) => o.always || (!!o.condition && check(o.condition, state)),
    );
    const outcome = matched ?? sorted[sorted.length - 1];
    return { id: rm.id, name: rm.name, outcome };
  });
}
