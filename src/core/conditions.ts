import type { AttrKey, Condition, GameState, NumericOps } from './types';
import type { RNG } from './rng';

/** 条件对象中可识别的键。同一对象里出现多个键时，按「且」计算。 */
const PRIMARY_KEYS = [
  'all',
  'any',
  'not',
  'attr',
  'money',
  'rel',
  'counter',
  'flag',
  'event',
  'year',
  'term',
  'scene',
  'major',
  'trait',
  'gender',
  'path',
  'romance',
  'idealType',
  'chance',
  'crushPref',
] as const;

type PrimaryKey = (typeof PRIMARY_KEYS)[number];

/** 支持 值 或 值数组 的匹配 */
function matchesValue<T>(actual: T, expected: T | readonly T[]): boolean {
  return Array.isArray(expected) ? (expected as readonly T[]).includes(actual) : actual === expected;
}

function compareOps(value: number, ops: NumericOps): boolean {
  if (ops.gte !== undefined && value < ops.gte) return false;
  if (ops.lte !== undefined && value > ops.lte) return false;
  if (ops.gt !== undefined && value <= ops.gt) return false;
  if (ops.lt !== undefined && value >= ops.lt) return false;
  if (ops.eq !== undefined && value !== ops.eq) return false;
  return true;
}

function checkScene(state: GameState, expected: string | number | Array<string | number>): boolean {
  const list = Array.isArray(expected) ? expected : [expected];
  return list.some((value) =>
    typeof value === 'number' ? state.sceneIndex === value : state.sceneId === value,
  );
}

function checkKey(key: PrimaryKey, cond: Record<string, any>, state: GameState, rng?: RNG): boolean {
  switch (key) {
    case 'all':
      return (cond.all as Condition[]).every((c) => check(c, state, rng));
    case 'any':
      return (cond.any as Condition[]).some((c) => check(c, state, rng));
    case 'not':
      return !check(cond.not as Condition, state, rng);
    case 'attr':
      return compareOps(state.attrs[cond.attr as AttrKey], cond);
    case 'money':
      return compareOps(state.money, cond);
    case 'rel':
      return compareOps(state.rel[cond.rel as string] ?? 0, cond);
    case 'counter':
      return compareOps(state.counters[cond.counter as string] ?? 0, cond);
    case 'flag':
      return state.flags.includes(cond.flag as string) === (cond.present ?? true);
    case 'event':
      return state.seenEvents.includes(cond.event as string);
    case 'year':
      return matchesValue(state.year, cond.year);
    case 'term':
      return matchesValue(state.term, cond.term);
    case 'scene':
      return checkScene(state, cond.scene);
    case 'major':
      return state.major === cond.major;
    case 'trait':
      return state.trait === cond.trait;
    case 'gender':
      return matchesValue(state.gender, cond.gender);
    case 'path':
      return matchesValue(state.path, cond.path as string | string[]);
    case 'romance':
      return matchesValue(state.romance, cond.romance as string | string[]);
    case 'idealType':
      return matchesValue(state.idealType, cond.idealType);
    case 'chance': {
      const roll = rng ? rng.next() : Math.random();
      return roll < (cond.chance as number);
    }
    case 'crushPref':
      return matchesValue(state.crushPref ?? 'off', cond.crushPref as string | string[]);
    default:
      return false;
  }
}

/**
 * 判断条件是否满足。
 * 同一个对象里写多个条件键（如 { year: [1], term: "autumn", scene: ["dorm"] }）时按「且」处理。
 * chance 类条件需要传入 rng 才能复现。
 */
export function check(cond: Condition, state: GameState, rng?: RNG): boolean {
  if (!cond || typeof cond !== 'object') return false;
  const record = cond as Record<string, any>;
  const keys = PRIMARY_KEYS.filter((key) => key in record);
  if (keys.length === 0) return false;
  return keys.every((key) => checkKey(key, record, state, rng));
}
