import type {
  AttrKey,
  Change,
  Effect,
  GameState,
} from './types';
import { ATTR_MAX, ATTR_MIN } from './state';

const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];

function clampAttr(value: number): number {
  return Math.max(ATTR_MIN, Math.min(ATTR_MAX, Math.round(value)));
}

/**
 * 对状态执行一个效果，返回实际发生的变化列表。
 * 属性会被截断在 0～100，变化量按截断后的实际值计算。
 */
export function apply(effect: Effect, state: GameState): Change[] {
  const changes: Change[] = [];

  if (effect.attrs) {
    for (const key of ATTR_KEYS) {
      const delta = effect.attrs[key];
      if (typeof delta !== 'number') continue;
      const before = state.attrs[key];
      // 规律运动让心态下滑减半；只影响心态，不惩罚其他属性。
      const adjusted =
        key === 'mood' && delta < 0 && (state.counters.exercise ?? 0) >= 3
          ? Math.round(delta / 2)
          : delta;
      const after = clampAttr(before + adjusted);
      if (after !== before) {
        state.attrs[key] = after;
        changes.push({ key, delta: after - before });
      }
    }
  }

  if (typeof effect.money === 'number') {
    state.money += effect.money;
    changes.push({ key: 'money', delta: effect.money });
  }

  if (effect.rel) {
    for (const [key, delta] of Object.entries(effect.rel)) {
      const before = state.rel[key] ?? 0;
      state.rel[key] = before + delta;
      changes.push({ key: `rel:${key}`, delta });
    }
  }

  if (effect.flag) {
    for (const name of effect.flag) {
      if (!state.flags.includes(name)) {
        state.flags.push(name);
      }
      changes.push({ key: `flag:${name}`, value: true });
    }
  }

  if (effect.clearFlag) {
    for (const name of effect.clearFlag) {
      state.flags = state.flags.filter((f) => f !== name);
      changes.push({ key: `flag:${name}`, value: false });
    }
  }

  if (effect.counter) {
    for (const [key, delta] of Object.entries(effect.counter)) {
      const before = state.counters[key] ?? 0;
      state.counters[key] = before + delta;
      changes.push({ key: `counter:${key}`, delta });
    }
  }

  if (effect.schedule) {
    state.pending.push(effect.schedule);
    changes.push({ key: 'schedule', value: effect.schedule });
  }

  if (effect.path !== undefined) {
    state.path = effect.path;
    changes.push({ key: 'path', value: effect.path });
  }

  if (effect.romance !== undefined) {
    state.romance = effect.romance;
    changes.push({ key: 'romance', value: effect.romance });
  }

  if (effect.idealType !== undefined) {
    state.idealType = effect.idealType;
    changes.push({ key: 'idealType', value: effect.idealType });
  }

  if (effect.title) {
    if (!state.titles.includes(effect.title)) {
      state.titles.push(effect.title);
    }
    changes.push({ key: 'title', value: effect.title });
  }

  if (effect.fx) {
    changes.push({ key: 'fx', value: effect.fx });
  }

  if (effect.minigame) {
    changes.push({ key: 'minigame', value: effect.minigame });
  }

  return changes;
}
