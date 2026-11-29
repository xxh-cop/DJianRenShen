import type { Condition, GameState, NumericOps } from './types';
import type { RNG } from './rng';

function compareOps(value: number, ops: NumericOps): boolean {
  if (ops.gte !== undefined && value < ops.gte) return false;
  if (ops.lte !== undefined && value > ops.lte) return false;
  if (ops.gt !== undefined && value <= ops.gt) return false;
  if (ops.lt !== undefined && value >= ops.lt) return false;
  if (ops.eq !== undefined && value !== ops.eq) return false;
  return true;
}

function checkSingle(cond: Condition, state: GameState, rng?: RNG): boolean {
  if ('all' in cond) {
    return cond.all.every((c) => checkSingle(c, state, rng));
  }
  if ('any' in cond) {
    return cond.any.some((c) => checkSingle(c, state, rng));
  }
  if ('not' in cond) {
    return !checkSingle(cond.not, state, rng);
  }

  if ('attr' in cond) {
    return compareOps(state.attrs[cond.attr], cond);
  }
  if ('money' in cond) {
    return compareOps(state.money, cond);
  }
  if ('rel' in cond) {
    return compareOps(state.rel[cond.rel] ?? 0, cond);
  }
  if ('counter' in cond) {
    return compareOps(state.counters[cond.counter] ?? 0, cond);
  }
  if ('flag' in cond) {
    const present = cond.present ?? true;
    return state.flags.includes(cond.flag) === present;
  }
  if ('year' in cond) {
    return state.year === cond.year;
  }
  if ('term' in cond) {
    return state.term === cond.term;
  }
  if ('scene' in cond) {
    return state.sceneIndex === cond.scene;
  }
  if ('major' in cond) {
    return state.major === cond.major;
  }
  if ('trait' in cond) {
    return state.trait === cond.trait;
  }
  if ('path' in cond) {
    return state.path === cond.path;
  }
  if ('romance' in cond) {
    return state.romance === cond.romance;
  }
  if ('chance' in cond) {
    const roll = rng ? rng.next() : Math.random();
    return roll < cond.chance;
  }

  return false;
}

/** 判断条件是否满足。chance 类条件需要传入 rng。 */
export function check(cond: Condition, state: GameState, rng?: RNG): boolean {
  return checkSingle(cond, state, rng);
}
