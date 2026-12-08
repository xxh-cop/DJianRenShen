/**
 * core 层纯类型定义。
 * 不依赖 Phaser 与 DOM，可在 Node 中直接引用。
 * 字段名一律英文，显示给玩家的文字由 UI 层负责翻译。
 */

import type { GameMode } from './mode';

/** 五维属性键 */
export type AttrKey = 'study' | 'skill' | 'exp' | 'social' | 'mood';

/** 专业 */
export type MajorKey = 'computer' | 'finance' | 'medicine' | 'art';

/** 方向路径：就业 / 读研 / 考公 / 自由，未选时为空字符串 */
export type Path = 'job' | 'study' | 'civil' | 'free' | '';

/** 感情态度：主动 / 开放 / 自我，未选时为空字符串 */
export type Romance = 'active' | 'open' | 'self' | '';

/** 学期：秋（上）/ 寒假 / 春（下）/ 暑假 */
export type Term = 'autumn' | 'winter' | 'spring' | 'summer';

/** 可本地化的文本：字符串，或按专业取不同版本 { default, cs, ... } */
export type LocalizedText = string | Record<string, string>;

/** 选择历史 */
export interface HistoryEntry {
  year: number;
  term: Term;
  scene: string;
  /** 事件 id，用于简历等需要回看经历的模块 */
  event?: string;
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
  /** 当前场景在时间轴中的序号 */
  sceneIndex: number;
  /** 当前场景 id（对应 data/scenes.json） */
  sceneId: string;
  distance: number;

  attrs: Record<AttrKey, number>;
  money: number;
  /** 关系值，键为关系对象 id（如 lin、senior、cat） */
  rel: Record<string, number>;

  /** 已满足的标记 */
  flags: string[];
  /** 计数器（如 stayUp、feedCat） */
  counters: Record<string, number>;

  /** 已经出现过的事件 id，用于 once 去重 */
  seenEvents: string[];
  /** 最近触发的事件 id 与分类，用于连锁和同类不连续出现 */
  lastEventId: string;
  lastEventCategory: string;

  path: Path;
  romance: Romance;
  idealType: string;

  history: HistoryEntry[];
  pending: PendingEvent[];
  titles: string[];

  /** 是否为二周目：通关后新开一局时为 true，用于显示「似曾相识」角标 */
  newGamePlus?: boolean;
  /** 游玩模式；旧存档缺省为 full */
  mode?: GameMode;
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

/** 事件是否已经出现过（用于简历回看经历） */
export interface EventCondition {
  event: string;
}

/** 年份匹配：数字或数字数组（数组表示属于其中任意一年） */
export interface YearCondition {
  year: number | number[];
}

/** 学期匹配：字符串或数组 */
export interface TermCondition {
  term: Term | Term[];
}

/** 场景匹配：场景 id、场景序号或它们的数组 */
export interface SceneCondition {
  scene: string | number | Array<string | number>;
}

export interface MajorCondition {
  major: MajorKey;
}

export interface TraitCondition {
  trait: string;
}

/** 性别匹配：male / female */
export interface GenderCondition {
  gender: string | string[];
}

export interface PathCondition {
  path: Path | Path[];
}

export interface RomanceCondition {
  romance: Romance | Romance[];
}

export interface IdealTypeCondition {
  idealType: string | string[];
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
  | EventCondition
  | YearCondition
  | TermCondition
  | SceneCondition
  | MajorCondition
  | TraitCondition
  | GenderCondition
  | PathCondition
  | RomanceCondition
  | IdealTypeCondition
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
  idealType?: string;
  title?: string;
  /** 视觉特效名，交给画面层处理，core 只记录 */
  fx?: string;
  /** 小游戏名，交给画面 / UI 层处理 */
  minigame?: string;
}

/* ------------------------------ 事件 ------------------------------ */

/** 事件选项 */
export interface EventOption {
  id: string;
  /** 显示给玩家的选项文字 */
  text: string;
  /** 选项目标签，供报告 / 建议卡使用 */
  tags?: string[];
  /** 选择后执行的效果 */
  effect?: Effect;
  /** 选择后的反馈文字，交给对话框显示 */
  feedback?: string;
}

/** 结尾建议卡用的复盘信息 */
export interface AdviceKey {
  /** 当时的选择场景 */
  replay: string;
  /** 如果没这么做，可能的结果 */
  ifNot?: string;
}

/** 一条剧情事件（来自 data/events/*.json） */
export interface GameEvent {
  id: string;
  /**
   * fixed 由时间轴固定摆位；chain 为剧情连锁，优先于普通随机；
   * random 由调度器补位；payoff 只通过 schedule 伏笔兑现，不进随机池。
   */
  type: 'fixed' | 'random' | 'chain' | 'payoff';
  /** 分类，用于避免同类事件连续出现 */
  category: string;
  title: LocalizedText;
  text: LocalizedText;
  /** 说话人名字，用于对话框头像显示（如室友） */
  speaker?: string;
  /** 对话头像表情；缺省 calm */
  mood?: 'calm' | 'smile' | 'awkward' | 'sad';
  /** 内容来源（匿名说明或「原创」），参赛时用于说明出处 */
  source?: string;
  /** 结尾建议卡的复盘信息 */
  key?: AdviceKey;
  /** 出现条件（年份 / 学期 / 场景等） */
  when?: Condition;
  /** 前置条件（属性 / 关系 / 标记等） */
  require?: Condition;
  /** 状态触发条件，优先级高于普通随机事件 */
  trigger?: Condition;
  /** 连锁：上一个触发的事件 id 等于此值时可优先出现 */
  chainFrom?: string;
  /** 随机权重，默认 1 */
  weight?: number;
  /** 按感情态度调整权重，例如 self 时相遇事件权重降低 */
  romanceWeight?: Partial<Record<Romance, number>>;
  /** 是否只出现一次 */
  once?: boolean;
  /** 选项限时（秒），超时自动采用 timeoutOption */
  timeLimit?: number;
  timeoutOption?: string;
  /** 可选的叙事界面；缺省使用普通对话框 */
  frame?: 'groupchat' | 'call' | 'checklist' | 'wall';
  /** 序章等可直接跳过的事件；跳过仍走第一个选项的既有效果 */
  skippable?: boolean;
  /** 群聊消息，逐条出现 */
  chat?: Array<{ from: string; text: string }>;
  /** 来电界面：来电人、未接通提示、接通后的对白 */
  call?: { caller: string; summary?: string; lines: string[] };
  /** 待办清单：已完成项会被划掉，remaining 用来表现划不完的部分 */
  checklist?: { title?: string; items: Array<{ text: string; done?: boolean }>; remaining?: string };
  /** 校园墙：匿名帖标题、正文与标签 */
  wall?: { author?: string; title: string; posts?: string[]; tag?: string };
  options: EventOption[];
}

/* ------------------------------ 室友线 ------------------------------ */

/** 室友的一种结局定义，与去向结局一样按 priority 判定 */
export interface RoommateOutcome {
  id: string;
  name: string;
  text: string;
  /** 越小越优先；未命中条件时按 priority 升序找，首个 always 兜底 */
  priority: number;
  /** 命中条件；缺省配合 always 使用 */
  condition?: Condition;
  /** 是否无条件命中（兜底结局用） */
  always?: boolean;
}

/** 一位室友的配置 */
export interface RoommateDef {
  /** 关系值键（对应 state.rel），如 juan / chen / lin */
  id: string;
  /** 显示名字（性别中立，男女玩家共用） */
  name: string;
  /** 结局候选，按 priority 升序判定 */
  outcomes: RoommateOutcome[];
}

/** roommates.json 结构：室友结局配置 + 室友连锁事件 */
export interface RoommateData {
  roommates: RoommateDef[];
  events: GameEvent[];
}

/** 一位室友毕业时的结局 */
export interface RoommateResult {
  id: string;
  name: string;
  outcome: RoommateOutcome;
}

/* ------------------------------ 路人气泡 / 内心 OS ------------------------------ */

/** 路人气泡分组：按场景 / 学年 / emo 过滤 */
export interface BubbleGroup {
  scenes?: string[];
  years?: number[];
  /** 道心破碎（心态极低）时使用 */
  emo?: boolean;
  lines: string[];
}

/** 主角内心 OS 分组：按心态分档 */
export interface InnerGroup {
  tier: 'low' | 'mid' | 'high';
  lines: string[];
}

/** bubbles.json 结构 */
export interface BubbleData {
  passersby: BubbleGroup[];
  inner: InnerGroup[];
}
