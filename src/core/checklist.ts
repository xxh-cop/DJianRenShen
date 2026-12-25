/**
 * 限选待办清单：纯逻辑，不依赖 DOM / Phaser。
 * 事件数据里 checklist.pick > 0 时，玩家从可见且未完成的项里选最多 pick 件。
 */
import { check } from './conditions';
import { apply } from './effects';
import type { Change, GameEvent, GameState } from './types';

type ChecklistItem = NonNullable<GameEvent['checklist']>['items'][number];

/** 去掉 when 不满足的项 */
export function visibleItems(event: GameEvent, state: GameState): ChecklistItem[] {
  return (event.checklist?.items ?? []).filter((item) => !item.when || check(item.when, state));
}

/** 可见、有 id、并且不是 done 的项 */
export function pickableItems(event: GameEvent, state: GameState): ChecklistItem[] {
  return visibleItems(event, state).filter((item) => Boolean(item.id) && !item.done);
}

/** 只认 pickableItems 里的 id，最多 pick 个，逐个执行 effect */
export function applyPicks(event: GameEvent, picks: string[], state: GameState): Change[] {
  const limit = event.checklist?.pick ?? 0;
  if (limit <= 0) return [];
  const allowed = new Map(pickableItems(event, state).map((item) => [item.id!, item]));
  const chosen: string[] = [];
  for (const id of picks) {
    if (chosen.includes(id) || !allowed.has(id)) continue;
    chosen.push(id);
    if (chosen.length >= limit) break;
  }
  const changes: Change[] = [];
  for (const id of chosen) {
    const item = allowed.get(id);
    if (item?.effect) changes.push(...apply(item.effect, state));
  }
  return changes;
}
