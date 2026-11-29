import type { Change, GameEvent, GameState, Term } from './core/types';

type Handler<P> = (payload: P) => void;

/** 所有 bus 事件名集中在这里，避免拼写错误 */
export const BUS = {
  EVENT_START: 'event:start',
  EVENT_CHOICE: 'event:choice',
  EVENT_FEEDBACK: 'event:feedback',
  EVENT_END: 'event:end',
  SCENE_START: 'scene:start',
  STATE_CHANGED: 'state:changed',
  TIMELINE_END: 'timeline:end',
} as const;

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
}

/** 选择反馈文字，交给对话框逐字显示 */
export interface EventFeedbackPayload {
  eventId: string;
  text: string;
}

/** 事件结束：玩家看完反馈后，画面层恢复前进 */
export interface EventEndPayload {
  eventId: string;
  choice?: string;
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
  'scene:start': SceneStartPayload;
  'state:changed': StateChangedPayload;
  'timeline:end': { distance: number };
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
