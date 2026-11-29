type Handler<P> = (payload: P) => void;

/**
 * 事件表：三层（core / 画面 / ui）只通过 bus 通信。
 * 具体事件在后续阶段按需补充。
 */
export type GameEvents = Record<string, unknown>;

/** 极简类型化事件总线，无第三方依赖 */
export class EventBus<Events extends Record<string, unknown>> {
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
