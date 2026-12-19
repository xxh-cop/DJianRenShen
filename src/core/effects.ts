import type {
  AttrKey,
  Change,
  Effect,
  GameState,
} from './types';
import { ATTR_MAX, ATTR_MIN } from './state';
import { MODE_CONFIG } from './mode';

const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];

function clampAttr(value: number): number {
  return Math.max(ATTR_MIN, Math.min(ATTR_MAX, Math.round(value)));
}

/**
 * 对状态执行一个效果，返回实际发生的变化列表。
 * 属性会被截断在 0～100，变化量按截断后的实际值计算。
 * F11 B46：快速模式 effectMultiplier 作用于 attrs/rel/counter/money。
 */
export function apply(effect: Effect, state: GameState): Change[] {
  const changes: Change[] = [];

  // F11 B46：读取当前模式的效果倍率（full=1, quick=1.6）
  const multiplier = state.mode ? MODE_CONFIG[state.mode].effectMultiplier : 1;

  if (effect.attrs) {
    for (const key of ATTR_KEYS) {
      const rawDelta = effect.attrs[key];
      if (typeof rawDelta !== 'number') continue;
      const delta = multiplier !== 1 ? Math.round(rawDelta * multiplier) : rawDelta;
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
    const moneyDelta = multiplier !== 1 ? Math.round(effect.money * multiplier) : effect.money;
    state.money += moneyDelta;
    changes.push({ key: 'money', delta: moneyDelta });
  }

  if (effect.rel) {
    for (const [key, rawDelta] of Object.entries(effect.rel)) {
      const delta = multiplier !== 1 ? Math.round(rawDelta * multiplier) : rawDelta;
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
    for (const [key, rawDelta] of Object.entries(effect.counter)) {
      const delta = multiplier !== 1 ? Math.round(rawDelta * multiplier) : rawDelta;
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
    // 路线 flag 统一由 effects 写入，保证岔路口/事件/结局判定读到同一份标记
    if (effect.path) {
      const pathFlag = `path_${effect.path}`;
      if (!state.flags.includes(pathFlag)) state.flags.push(pathFlag);
    }
    changes.push({ key: 'path', value: effect.path });
  }

  if (typeof effect.energy === 'number') {
    state.energy = Math.max(0, Math.min(3, (state.energy ?? 3) + effect.energy));
    changes.push({ key: 'energy', value: state.energy });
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
