/**
 * 事件触发时的条件替换：
 * 走到事件的那一刻判断 needs，不满足就改为触发 elseEvent。
 * 不能用 when / require 代替——它们在进入场景时已经判断完，同场景内刚走过报名牌的结果看不到。
 */
import { check } from './conditions';
import type { GameEvent, GameState } from './types';

export function resolveAtTrigger(
  event: GameEvent,
  state: GameState,
  eventsById: ReadonlyMap<string, GameEvent>,
): GameEvent {
  if (!event.needs || !event.elseEvent) return event;
  if (check(event.needs, state)) return event;
  return eventsById.get(event.elseEvent) ?? event;
}
