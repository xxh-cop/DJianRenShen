/**
 * core 层纯类型定义。
 * 不依赖 Phaser 与 DOM，可在 Node 中直接引用。
 * 字段名一律英文，显示给玩家的文字由 UI 层负责翻译。
 */

/** 五维属性键 */
export type AttrKey = 'study' | 'skill' | 'exp' | 'social' | 'mood';

/** 专业 */
export type MajorKey = 'computer' | 'finance' | 'medicine' | 'art';

/** 方向路径：就业 / 读研 / 考公 / 自由，未选时为空字符串 */
export type Path = 'job' | 'study' | 'civil' | 'free' | '';

/** 感情态度：主动 / 开放 / 自我，未选时为空字符串 */
export type Romance = 'active' | 'open' | 'self' | '';

/** 学期 */
export type Term = 'fall' | 'spring';

/** 选择历史 */
export interface HistoryEntry {
  year: number;
  term: Term;
  scene: string;
  choice?: string;
}

/** 伏笔：在指定时间点触发的事件 */
export interface PendingEvent {
  event: string;
  year: number;
  term: Term;
  scene: string;
}

/** 游戏状态。全部为普通对象 / 数组，可直接序列化为 JSON 存档。 */
export interface GameState {
  major: MajorKey;
  trait: string;
  gender: string;
  name: string;
  seed: number;

  year: number;
  term: Term;
  sceneIndex: number;
  distance: number;

  attrs: Record<AttrKey, number>;
  money: number;
  /** 关系值，键为关系对象 id（如 lin、senior、cat） */
  rel: Record<string, number>;

  /** 已满足的标记 */
  flags: string[];
  /** 计数器（如 stayUp、feedCat） */
  counters: Record<string, number>;

  path: Path;
  romance: Romance;
  idealType: string;

  history: HistoryEntry[];
  pending: PendingEvent[];
  titles: string[];
}

/* ------------------------------ 条件 ------------------------------ */

/** 带比较运算符的数值条件公共字段 */
export interface NumericOps {
  gte?: number;
  lte?: number;
  gt?: number;
  lt?: number;
  eq?: number;
}

export interface AttrCondition extends NumericOps {
  attr: AttrKey;
}

export interface MoneyCondition extends NumericOps {
  money: true;
}

export interface RelCondition extends NumericOps {
  rel: string;
}

export interface CounterCondition extends NumericOps {
  counter: string;
}

/** flag 存在性：{ flag: "met_senior" } 表示已设置 */
export interface FlagCondition {
  flag: string;
  present?: boolean;
}

export interface YearCondition {
  year: number;
}

export interface TermCondition {
  term: Term;
}

export interface SceneCondition {
  scene: number;
}

export interface MajorCondition {
  major: MajorKey;
}

export interface TraitCondition {
  trait: string;
}

export interface PathCondition {
  path: Path;
}

export interface RomanceCondition {
  romance: Romance;
}

/** 概率条件：0～1，由传入的 rng 判定 */
export interface ChanceCondition {
  chance: number;
}

export type SingleCondition =
  | AttrCondition
  | MoneyCondition
  | RelCondition
  | CounterCondition
  | FlagCondition
  | YearCondition
  | TermCondition
  | SceneCondition
  | MajorCondition
  | TraitCondition
  | PathCondition
  | RomanceCondition
  | ChanceCondition;

/** 组合条件：all / any / not 可嵌套 */
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | SingleCondition;

/* ------------------------------ 效果 ------------------------------ */

/** 效果执行后返回的变化列表，供 UI 层做飘字 / 动画。 */
export interface Change {
  /** 数值变化的键名（属性键、money、rel:xxx、counter:xxx） */
  key: string;
  /** 实际变化量（已考虑 0～100 截断） */
  delta?: number;
  /** 非数值变化的值（flag / path / schedule / fx 等） */
  value?: unknown;
}

/** 单个效果。所有字段可选，可同时携带多种变化。 */
export interface Effect {
  attrs?: Partial<Record<AttrKey, number>>;
  money?: number;
  rel?: Record<string, number>;
  /** 要设置的 flag */
  flag?: string[];
  /** 要清除的 flag */
  clearFlag?: string[];
  counter?: Record<string, number>;
  schedule?: PendingEvent;
  path?: Path;
  romance?: Romance;
  title?: string;
  /** 视觉特效名，交给画面层处理，core 只记录 */
  fx?: string;
  /** 小游戏名，交给画面 / UI 层处理 */
  minigame?: string;
}
