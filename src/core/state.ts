import type {
  AttrKey,
  GameState,
  MajorKey,
  Path,
  Romance,
} from './types';
import { RNG } from './rng';

/** 属性上下限 */
export const ATTR_MIN = 0;
export const ATTR_MAX = 100;
/** 所有属性的初始值 */
export const INITIAL_ATTR = 30;

const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];

/** 默认关系对象键，初始为 0 */
const DEFAULT_REL_KEYS = [
  'crushA',
  'juan',
  'chen',
  'lin',
  'senior',
  'cat',
  'parents',
];

/** 默认计数器键，初始为 0 */
const DEFAULT_COUNTER_KEYS = [
  'stayUp',
  'skip',
  'feedCat',
  'parentsCall',
  'pressA',
  'simp',
  'exercise',
  'talk',
  'examPrep',
];

export type Modifier = {
  attrs?: Partial<Record<AttrKey, number>>;
  money?: number;
};

/** 专业修正 */
const MAJOR_MODIFIERS: Record<MajorKey, Modifier> = {
  computer: { attrs: { study: 10, skill: 8 }, money: 5 },
  finance: { attrs: { social: 8, skill: 5 }, money: 10 },
  medicine: { attrs: { study: 12, mood: -5 } },
  art: { attrs: { exp: 12, social: -4 }, money: -8 },
};

/** 开局签：从种子中抽取，给全局加一点随机修正 */
const OPENING_SIGNS: { name: string; modifier: Modifier }[] = [
  { name: '上上签', modifier: { attrs: { mood: 8 }, money: 30 } },
  { name: '上签', modifier: { attrs: { mood: 6 } } },
  { name: '中签', modifier: {} },
  { name: '下签', modifier: { attrs: { mood: -6 }, money: -10 } },
  { name: '霉运签', modifier: { attrs: { mood: -10 }, money: -20 } },
];

/** 性格修正（trait 为字符串，未命中则无修正） */
const TRAIT_MODIFIERS: Record<string, Modifier> = {
  diligent: { attrs: { study: 8 } },
  social: { attrs: { social: 10 } },
  lucky: { money: 20 },
  introvert: { attrs: { social: -8, skill: 5 } },
  nightOwl: { attrs: { mood: -5 } },
};

function clampAttr(value: number): number {
  return Math.max(ATTR_MIN, Math.min(ATTR_MAX, Math.round(value)));
}

function emptyAttrs(): Record<AttrKey, number> {
  return { study: INITIAL_ATTR, skill: INITIAL_ATTR, exp: INITIAL_ATTR, social: INITIAL_ATTR, mood: INITIAL_ATTR };
}

export function applyModifier(state: GameState, mod: Modifier): void {
  if (mod.attrs) {
    for (const key of ATTR_KEYS) {
      const delta = mod.attrs[key];
      if (typeof delta === 'number') {
        state.attrs[key] = clampAttr(state.attrs[key] + delta);
      }
    }
  }
  if (typeof mod.money === 'number') {
    state.money += mod.money;
  }
}

/** 创建一局新游戏的初始状态 */
/** 只生成基础状态，不叠加专业 / 性格 / 开局签修正 */
export function createBaseState(
  major: MajorKey,
  trait: string,
  gender: string,
  name: string,
  seed: number,
): GameState {
  return {
    major,
    trait,
    gender,
    name,
    seed,
    year: 1,
    term: 'autumn',
    sceneIndex: 0,
    sceneId: '',
    distance: 0,
    attrs: emptyAttrs(),
    money: 0,
    rel: Object.fromEntries(DEFAULT_REL_KEYS.map((k) => [k, 0])),
    flags: [],
    counters: Object.fromEntries(DEFAULT_COUNTER_KEYS.map((k) => [k, 0])),
    seenEvents: [],
    lastEventId: '',
    lastEventCategory: '',
    path: '' as Path,
    romance: '' as Romance,
    idealType: '',
    history: [],
    pending: [],
    titles: [],
    /** C3 Phase 2：机会路牌处理结果，缺省为空数组 */
    windows: [],
    /** C5 Phase 1：岔路口选择结果，缺省为空数组 */
    forks: [],
    /** T5：每学期精力 3 点 */
    energy: 3,
    /** C6-4：心动线设置，缺省 'off'（不开启） */
    crushPref: 'off' as const,
    newGamePlus: false,
  };
}

/** 创建一局新游戏的初始状态（含旧版专业 / 性格 / 开局签修正，兼容测试） */
export function createState(
  major: MajorKey,
  trait: string,
  gender: string,
  name: string,
  seed: number,
): GameState {
  const state = createBaseState(major, trait, gender, name, seed);

  applyModifier(state, MAJOR_MODIFIERS[major] ?? {});
  applyModifier(state, TRAIT_MODIFIERS[trait] ?? {});

  // 开局签：用独立 RNG 抽取，不影响游戏主 RNG 的序列。
  const signRng = new RNG(seed ^ 0x9e3779b9);
  const sign = signRng.pick(OPENING_SIGNS);
  applyModifier(state, sign.modifier);
  state.flags.push(`sign_${sign.name}`);

  return state;
}

/** 序列化为 JSON 字符串（存档） */
export function serializeState(state: GameState): string {
  return JSON.stringify(state);
}

/** 从 JSON 字符串反序列化，缺字段时补默认值并截断属性 */
export function deserializeState(json: string): GameState {
  const raw = JSON.parse(json) as Partial<GameState>;
  const base = createState(
    (raw.major as MajorKey) ?? 'computer',
    raw.trait ?? '',
    raw.gender ?? '',
    raw.name ?? '',
    raw.seed ?? 0,
  );
  const merged: GameState = {
    ...base,
    ...raw,
    attrs: { ...base.attrs, ...(raw.attrs ?? {}) },
    rel: { ...base.rel, ...(raw.rel ?? {}) },
    counters: { ...base.counters, ...(raw.counters ?? {}) },
    flags: raw.flags ?? [],
    seenEvents: raw.seenEvents ?? [],
    lastEventId: raw.lastEventId ?? '',
    lastEventCategory: raw.lastEventCategory ?? '',
    history: raw.history ?? [],
    pending: raw.pending ?? [],
    titles: raw.titles ?? [],
    /** C3 Phase 2：机会路牌处理结果，旧存档缺省为空数组 */
    windows: raw.windows ?? [],
  };
  for (const key of ATTR_KEYS) {
    merged.attrs[key] = clampAttr(merged.attrs[key] ?? INITIAL_ATTR);
  }
  return merged;
}

/** 深拷贝一个状态（用于效果应用前的备份 / 回滚） */
export function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export const _internals = { ATTR_KEYS, clampAttr };
