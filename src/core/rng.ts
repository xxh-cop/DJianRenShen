/**
 * 带种子的伪随机数发生器。
 * 同一颗种子产生的序列完全一致，保证一局游戏可复现。
 * core 内禁止使用 Math.random。
 */

/** mulberry32 算法实现 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 带方法封装的 RNG */
export class RNG {
  private readonly nextRaw: () => number;

  constructor(seed: number) {
    this.nextRaw = mulberry32(seed);
  }

  /** [0, 1) 浮点数 */
  next(): number {
    return this.nextRaw();
  }

  /** [min, max] 闭区间整数 */
  int(min: number, max: number): number {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    return Math.floor(this.next() * (hi - lo + 1)) + lo;
  }

  /** 从数组中等概率取一个 */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('RNG.pick: 数组不能为空');
    }
    return items[this.int(0, items.length - 1)];
  }

  /**
   * 加权随机取一个。
   * items: [{ value, weight }]，weight 必须 > 0
   */
  weighted<T>(items: readonly { value: T; weight: number }[]): T {
    let total = 0;
    for (const item of items) {
      if (item.weight <= 0) {
        throw new Error('RNG.weighted: weight 必须大于 0');
      }
      total += item.weight;
    }
    let r = this.next() * total;
    for (const item of items) {
      r -= item.weight;
      if (r < 0) {
        return item.value;
      }
    }
    return items[items.length - 1].value;
  }

  /** 原地 Fisher-Yates shuffle；同一颗 seed 打乱结果一致 */
  shuffle<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }
}
