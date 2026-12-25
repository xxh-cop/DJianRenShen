import type { EndingDef } from './core/endings';
import type { FarewellCastResult } from './core/farewell';
import type { GameMode } from './core/mode';
import type { MinigameResult } from './core/minigames';
import type { InterviewBreathResult, InterviewOutcome, InterviewRoundView } from './core/interview';
import type { FictionalResume, OwnResume } from './core/resume';
import type { TicketStub } from './core/ticket';
import type {
  Change,
  GameEvent,
  GameState,
  MajorKey,
  RoommateResult,
  Term,
} from './core/types';

type Handler<P> = (payload: P) => void;

/** 所有 bus 事件名集中在这里，避免拼写错误 */
export const BUS = {
  EVENT_START: 'event:start',
  EVENT_CHOICE: 'event:choice',
  EVENT_FEEDBACK: 'event:feedback',
  EVENT_END: 'event:end',
  MINIGAME_START: 'minigame:start',
  MINIGAME_END: 'minigame:end',
  HR_START: 'hr:start',
  HR_DONE: 'hr:done',
  HR_HIDE: 'hr:hide',
  INTERVIEW_START: 'interview:start',
  INTERVIEW_ANSWER: 'interview:answer',
  INTERVIEW_BREATHE: 'interview:breathe',
  INTERVIEW_RESULT: 'interview:result',
  INTERVIEW_DONE: 'interview:done',
  INTERVIEW_HIDE: 'interview:hide',
  SCENE_START: 'scene:start',
  YEAR_TICKET: 'ui:year-ticket',
  UI_VIEW: 'ui:view',
  STATE_CHANGED: 'state:changed',
  TIMELINE_END: 'timeline:end',
  UI_SCREEN: 'ui:screen',
  GAME_START: 'game:start',
  SETUP_CONFIRM: 'setup:confirm',
  GAME_ENDED: 'game:ended',
  GAME_PAUSE: 'game:pause',
  GAME_LEAVE: 'game:leave',
  GAME_RESTART: 'game:restart',
  /** 报告页重开：只清当前模式，保留另一模式的存档 */
  GAME_RESTART_MODE: 'game:restart-mode',
  /** T10：序章学长考题前测 */
  QUIZ_PRE_TEST: 'quiz:pre-test',
  QUIZ_PRE_TEST_DONE: 'quiz:pre-test-done',
  /** T10：报告页学长考题复测 */
  QUIZ_POST_TEST: 'quiz:post-test',
  QUIZ_POST_TEST_DONE: 'quiz:post-test-done',
} as const;

/** 当前该显示哪个界面层页面 */
export type ScreenName = 'title' | 'setup' | 'game' | 'preview' | 'farewell' | 'ending';

export interface UiScreenPayload {
  screen: ScreenName;
  hasQuickSave?: boolean;
  gameMode?: GameMode;
}

export interface GameStartPayload {
  mode: 'new' | 'continue';
  gameMode?: GameMode;
}

/** 设置页确认：场景据此生成初始状态 */
export interface SetupConfirmPayload {
  majorId: MajorKey;
  traitId: string;
  gender: string;
  name: string;
  seed: number;
  gameMode?: GameMode;
  /** C6-4：心动线设置，缺省 off（不开启） */
  crushPref?: 'female' | 'male' | 'off';
  /** C7：入学年份（可跳过，缺省 undefined）——.ics 日历导出用 */
  enrollYear?: number;
}

export interface GameEndedPayload {
  ending: EndingDef;
  state: GameState;
  /** 室友毕业去向，可能为空（旧存档 / 未启用） */
  roommates?: RoommateResult[];
  /** 送别长廊里出现的人与他们的送别语 */
  farewell?: FarewellCastResult[];
  /** 前段有效时长（秒）；报告阅读时间在离开报告后补记 */
  durationSeconds?: number;
  gameMode?: GameMode;
  timing?: import('./core/duration').DurationSummary;
  /** 没走完就提前下车，不算结局 */
  early?: boolean;
}

/** 事件开始：画面层停下，UI 层据此打开对话框 */
export interface EventStartPayload {
  eventId: string;
  /** 事件在全局距离上的坐标 */
  at: number;
  sceneId: string;
  event: GameEvent;
}

/** 玩家在界面上选了一个选项；属性修改由画面层交给 core 执行 */
export interface EventChoicePayload {
  eventId: string;
  optionId: string;
  /** 限选待办里玩家勾选的项 id；界面只上报 id，不算效果 */
  picks?: string[];
  /** 序章显式跳过：仍执行选项效果，但不显示选择反馈 */
  skipFeedback?: boolean;
}

/** 选择反馈文字，交给对话框逐字显示 */
export interface EventFeedbackPayload {
  eventId: string;
  text: string;
  skipFeedback?: boolean;
}

/** 事件结束：玩家看完反馈后，画面层恢复前进 */
export interface EventEndPayload {
  eventId: string;
  choice?: string;
}

/** 小游戏开始：UI 层收起对话框，画面层切到小游戏场景 */
export interface MinigameStartPayload {
  id: string;
  title: string;
  instruction: string;
}

/** 小游戏结束：属性变化已经写回 state，画面层据此刷新并显示反馈 */
export interface MinigameEndPayload {
  id: string;
  result: MinigameResult;
  changes: Change[];
  eventId: string;
  debug: boolean;
}

/** HR 的 6 秒开始：界面层接管简历滑动、计时与结果页 */
export interface HrStartPayload {
  eventId: string;
  debug: boolean;
  fictional: FictionalResume[];
  own: OwnResume;
  state: GameState;
}

export interface HrDecision {
  id: string;
  passed: boolean;
}

/** HR 的 6 秒结束：界面层交回玩家的判断（自己的简历由 core 判定） */
export interface HrDonePayload {
  eventId: string;
  decisions: HrDecision[];
}

/** 面试：界面层每次显示一道题 */
export interface InterviewStartPayload {
  eventId: string;
  debug: boolean;
  round: InterviewRoundView;
  /** 当前心态，界面用来显示深呼吸概率 */
  mood: number;
  /** 当前心态下深呼吸稳住的概率（0～100） */
  breathPercent: number;
  /** 刚做完一次深呼吸时带上结果，界面显示实际变化 */
  breath?: InterviewBreathResult;
}

/** 面试：玩家选了选项 */
export interface InterviewAnswerPayload {
  optionId: string;
}

/** 面试：玩家点了一次深呼吸 */
export interface InterviewBreathePayload {
  eventId: string;
}

/** 面试：结果页数据 */
export interface InterviewResultPayload {
  eventId: string;
  debug: boolean;
  outcome: InterviewOutcome;
}

/** 面试：界面层关闭 */
export interface InterviewDonePayload {
  eventId: string;
}

/** 进入新场景 */
export interface SceneStartPayload {
  sceneId: string;
  name: string;
  year: number;
  term: Term;
  segmentIndex: number;
  sceneIndex: number;
}

/** T10：序章学长考题前测 */
export interface QuizPreTestPayload {
  state: GameState;
  quizSeed: number;
}

/** T10：前测完成；skip 时 record.skipped=true */
export interface QuizTestDonePayload {
  record: import('./core/quiz').QuizRecord;
}

/** 路上风景：画面最下方一行提示；null 表示收起 */
export interface ViewCaptionPayload {
  title: string;
  hint: string;
  seen?: boolean;
}

/** 状态发生变化，HUD 更新、Toast 飘字 */
export interface StateChangedPayload {
  changes: Change[];
  state: GameState;
}

/** 事件表：三层（core / 画面 / ui）只通过 bus 通信 */
export interface GameEvents {
  'event:start': EventStartPayload;
  'event:choice': EventChoicePayload;
  'event:feedback': EventFeedbackPayload;
  'event:end': EventEndPayload;
  'minigame:start': MinigameStartPayload;
  'minigame:end': MinigameEndPayload;
  'hr:start': HrStartPayload;
  'hr:done': HrDonePayload;
  'hr:hide': Record<string, never>;
  'interview:start': InterviewStartPayload;
  'interview:answer': InterviewAnswerPayload;
  'interview:breathe': InterviewBreathePayload;
  'interview:result': InterviewResultPayload;
  'interview:done': InterviewDonePayload;
  'interview:hide': Record<string, never>;
  'scene:start': SceneStartPayload;
  'state:changed': StateChangedPayload;
  'timeline:end': { distance: number };
  'ui:screen': UiScreenPayload;
  'game:start': GameStartPayload;
  'setup:confirm': SetupConfirmPayload;
  'game:ended': GameEndedPayload;
  'game:pause': { paused: boolean };
  'game:leave': { to: 'title' | 'ticket' };
  'game:restart': Record<string, never>;
  'game:restart-mode': { gameMode: GameMode };
  /** C3 Phase 2：机会路牌首次出现时弹出短提示 */
  'ui:toast': { text: string; duration?: number };
  /** 学年末检票：null 表示收起 */
  'ui:year-ticket': {
    yearLabel: string;
    nextLabel: string;
    stubs: TicketStub[];
    view?: { short: string; color: string; seen: boolean };
  } | null;
  /** 路上风景提示：null 表示收起 */
  'ui:view': ViewCaptionPayload | null;
  /** T10：序章学长考题前测 / 复测 */
  'quiz:pre-test': QuizPreTestPayload;
  'quiz:pre-test-done': QuizTestDonePayload;
  'quiz:post-test': Record<string, never>;
  'quiz:post-test-done': QuizTestDonePayload;
}

/** 极简类型化事件总线，无第三方依赖 */
export class EventBus<Events extends object> {
  private readonly handlers = new Map<keyof Events, Set<Handler<any>>>();

  on<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
  }

  off<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
    this.handlers.get(event)?.delete(handler);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    this.handlers.get(event)?.forEach((handler) => handler(payload));
  }
}

export const bus = new EventBus<GameEvents>();
