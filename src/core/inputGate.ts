/**
 * T3 inputGate：确认键边沿闸门
 *
 * 解决 N31（岔路口自动确认）和 N43（event.repeat 不检查）。
 *
 * 核心思想：界面激活时创建闸门，记录激活时刻和当时哪些键处于按下状态。
 * 只有同时满足以下条件的按键才算有效确认：
 *   1. event.repeat === false（新按键，不是系统自动重复）
 *   2. 如果该键在激活时已按住，必须先经历一次 released()
 *   3. 距离激活至少 150ms（避免激活瞬间的按键穿过）
 *
 * 用法：
 *   const gate = new InputGate();
 *   gate.open(performance.now(), currentlyHeldCodes);   // 界面激活时
 *   const handler = (e: KeyboardEvent) => {
 *     if (gate.consume('advance', performance.now(), e.code, !!e.repeat)) {
 *       // 有效确认
 *     }
 *   };
 *   // 监听 'keyup' 更新 gate.released(e.code)
 *   gate.close();  // 界面关闭时
 *
 * 纯逻辑，无 DOM / Phaser 依赖，tests/inputGate.test.ts 用 tsx 可跑。
 */

export interface InputGateSnapshot {
  openedAt: number;
  /** 激活时已按住的键——这些键必须先经历 released() 才能再 consume */
  initialHeld: Set<string>;
  /** initialHeld 中已经 released 的键——可以 consume 了 */
  released: Set<string>;
  closed: boolean;
  minDelayMs: number;
}

export class InputGate {
  private openedAt = 0;
  private initialHeld = new Set<string>();
  private released = new Set<string>();
  private closed = true;
  private minDelayMs = 150;

  /** 打开闸门。
   * @param nowMs          当前时间戳（performance.now() 或 Date.now()，但要统一）
   * @param heldCodes      激活瞬间已按住的 key code 集合（e.g. new Set(['KeyD', 'Space']))
   * @param minDelayMs     距激活最小延迟，默认 150ms
   */
  open(nowMs: number, heldCodes: Iterable<string>, minDelayMs = 150): void {
    this.openedAt = nowMs;
    this.initialHeld = new Set(heldCodes);
    this.released = new Set();
    this.closed = false;
    this.minDelayMs = minDelayMs;
  }

  /** 尝试消费一个按键事件。
   * @returns true = 有效确认，应触发后续动作
   */
  consume(_tag: string, nowMs: number, code: string, repeat: boolean): boolean {
    // 已关闭的闸门永远返回 false
    if (this.closed) return false;
    // 条件 1：autoRepeat 永远不算
    if (repeat) return false;
    // 条件 3：距激活太近
    if (nowMs - this.openedAt < this.minDelayMs) return false;
    // 条件 2：如果激活时已按住，必须先经历 released
    if (this.initialHeld.has(code) && !this.released.has(code)) return false;
    return true;
  }

  /** 标记某个键已松开（keyup 事件调用） */
  markReleased(code: string): void {
    if (this.initialHeld.has(code)) {
      this.released.add(code);
    }
  }

  /** 关闭闸门 */
  close(): void {
    this.closed = true;
    this.initialHeld.clear();
    this.released.clear();
  }

  /** 检查闸门当前是否开启（for debug / test） */
  get isOpen(): boolean { return !this.closed; }

  snapshot(): InputGateSnapshot {
    return {
      openedAt: this.openedAt,
      initialHeld: new Set(this.initialHeld),
      released: new Set(this.released),
      closed: this.closed,
      minDelayMs: this.minDelayMs,
    };
  }
}
