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

/** 可本地化的文本：字符串 / 最多 2 段的两拍正文 / 按专业取不同版本；两拍用于 C6 增加情境 */
export type LocalizedText =
  | string
  | string[]
  | Record<string, string | string[]>;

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

  /** T5：每学期精力（3 点），用来决定能进几个机会 */
  energy?: number;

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
  /** C3 Phase 2：机会路牌处理结果（走进去 / 错过），供结局判定和报告读取 */
  windows?: WindowResult[];
  /** C5 Phase 1：岔路口选择结果，供结局判定和 FarewellScene 展示室友分离 */
  forks?: ForkResult[];
  /** C6-4：心动线设置；缺省 'off'，开启后 crush 事件走指定性别分支 */
  crushPref?: 'female' | 'male' | 'off';
  /** C7：入学年份（开局可跳过，缺省 undefined）——.ics 日历导出换算具体月份用 */
  enrollYear?: number;

  /** T10：学长考题抽题用的 seed（从 state.seed 派生，保证前测复测打乱一致） */
  quizSeed?: number;
  /** T10：学长考题前测答题记录；跳过时 skipped=true 且 optionIds 全 null */
  quizPre?: import('./quiz').QuizRecord | null;
  /** T10：学长考题复测答题记录 */
  quizPost?: import('./quiz').QuizRecord | null;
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
  /** 精力变化（负数为消耗，用于「陪阿卷去心理中心」这类事件） */
  energy?: number;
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
  /** C6-1：只在这些场景出现；缺省表示所有场景都可能 */
  where?: string[];
  /** 出现条件（年份 / 学期 / 场景等） */
  when?: Condition;
  /** 前置条件（属性 / 关系 / 标记等） */
  require?: Condition;
  /** 走到事件那一刻判断：不满足则改为触发 elseEvent */
  needs?: Condition;
  /** needs 不满足时改为触发的事件 id */
  elseEvent?: string;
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
  /** 待办清单：已完成项会被划掉，remaining 用来表现划不完的部分；pick>0 时变成限选待办 */
  checklist?: {
    title?: string;
    items: Array<{
      text: string;
      done?: boolean;
      id?: string;
      note?: string;
      when?: Condition;
      effect?: Effect;
    }>;
    remaining?: string;
    pick?: number;
  };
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

/* ------------------------------ 机会路牌 ------------------------------ */

/** 路牌状态：核心状态机枚举 */
export type WindowStatus = 'upcoming' | 'open_ready' | 'open_blocked' | 'taken' | 'missed';

/** 路牌处理结果（写进 state.windows，供结局报告读取） */
export interface WindowResult {
  id: string;
  /** taken = 走进了，missed = 走过开放区间或条件不满足且未选 */
  result: 'taken' | 'missed';
  year: number;
  term: Term;
  /** 实际走到的 local distance，供报告精确复盘 */
  at: number;
  /** 条件不满足时的实际状态（仅 missed 时有值） */
  reason?: 'blocked' | 'passed';
}

/** windows.json 单条目：机会路牌完整定义 */
export interface WindowSign {
  /** 唯一 id，如 "intern_summer_2024" */
  id: string;
  /** 路牌上的短名，≤8 字，占位写 TODO(content) */
  name: string;
  year: number | number[];
  term: Term | Term[];
  /** 出现的场景 id（local distance 基准） */
  scene: string;
  /** 场景内出现位置（local distance） */
  at: number;
  /** 开放路程，默认 400px */
  span?: number;
  /** 准备条件，复用 Condition 语法 */
  require?: Condition;
  /** 准备不足时的一句提示，≤20 字，占位写 TODO(content) */
  hint?: string;
  /** 走进去的效果，复用 Effect 语法 */
  onTake?: Effect;
  /** 错过的轻微数值效果（如 mood -3），复用 Effect 语法 */
  onMiss?: Effect;
  /** 走进去后触发的事件 id（可选），复用现有事件流程 */
  takeEvent?: string;
  /** 结局报告里的复盘信息 */
  report?: {
    /** 相对时间，如 "大三下学期春季" */
    when: string;
    /** 提前多久准备、准备什么 */
    prepare: string;
    /** 官方入口名称和主域名 */
    official: string;
  };
  /** 资料卡编号数组 */
  sourceCards?: string[];
  /** 内容是否已核实 */
  verified?: boolean;
  /** 出现模式：quick / full / both（缺省 both） */
  modes?: Array<'quick' | 'full'>;
}

/** windows.json 顶层结构 */
export interface WindowData {
  windows: WindowSign[];
}

/* ------------------------------ 岔路口 ------------------------------ */

/** 岔路口单分支 */
export interface ForkBranch {
  id: string;
  /** 路牌上的分支名，≤6 字；占位 TODO(content) */
  label: string;
  /** 一句说明（≤30 字） */
  description?: string;
  /** 生涯规划讲座后显示的关键节点（≤16 字） */
  keyNode?: string;
  /** 可选条件——不满足时显示锁定灰色 + hint，不隐藏 */
  require?: Condition;
  /** 选择后效果 */
  effect?: Effect;
  /** 选择后打上的 flag（供结局判定） */
  flag?: string;
  /** 对应同路人室友 id（juan/chen/lin）—— 岔路口分开 */
  companion?: string;
  /** 视觉上的车道提示：上斜 / 平直 / 下斜 / 更陡下斜（N56 四路岔路口） */
  laneHint: 'up' | 'mid' | 'down' | 'deep';
  /** 条件不满足时显示的短提示，≤16 字 */
  hint?: string;
}

/** 岔路口定义（forks.json 单条目） */
export interface ForkSign {
  id: string;
  year: number | number[];
  term: Term | Term[];
  scene: string;
  at: number;
  branches: ForkBranch[];
  modes?: Array<'quick' | 'full'>;
}

/** 岔路口选择结果（写进 state.forks，供结局 + FarewellScene 读取） */
export interface ForkResult {
  forkId: string;
  branchId: string;
  year: number;
  term: Term;
}

/** forks.json 顶层 */
export interface ForkData {
  forks: ForkSign[];
}
