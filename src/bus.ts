import type { GameEvent, Term } from './core/types';

type Handler<P> = (payload: P) => void;

/** 事件开始：画面层停下，UI 层据此打开对话框 */
export interface EventStartPayload {
  eventId: string;
  /** 事件在全局距离上的坐标 */
  at: number;
  sceneId: string;
  event: GameEvent;
}

/** 事件结束：玩家做完选择（或直接关闭）后，画面层恢复前进 */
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

/** 事件表：三层（core / 画面 / ui）只通过 bus 通信 */
export interface GameEvents {
  'event:start': EventStartPayload;
  'event:end': EventEndPayload;
  'scene:start': SceneStartPayload;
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
