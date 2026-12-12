/** 游戏模式：完整四年 / 精选快速路线。纯逻辑，Node 与浏览器共用。 */
export const GAME_MODES = ['full', 'quick'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export interface ModeConfig {
  id: GameMode;
  label: string;
  saveKey: string;
  /** 与 RoadScene 的学年速度、医学加速相乘
   *  F4 A'：quick walkSpeedMul 旧 1.3 → 新 1.2（让大四 quick 比值 1.52 → 1.29） */
  walkSpeedMul: number;
  /** 对话框逐字间隔；完整模式保持 24ms */
  typeIntervalMs: number;
  report: 'full' | 'quick';
  /** 模拟中的报告阅读预算；实际游戏另行计时 */
  reportSeconds: number;
  /** 模拟中送别长廊与结束操作预算 */
  farewellSeconds: number;
  /** F11 B46：快速模式事件数量减半，属性效果按此放大补偿。
   *  full=1.0（不放大）, quick=1.6（让快速模式单次事件效果有冲击力）。
   *  仅作用于 attrs/rel/counter/money，不动 flag/path/romance 等离散字段。 */
  effectMultiplier: number;
}

export const MODE_CONFIG: Record<GameMode, ModeConfig> = {
  full: {
    id: 'full',
    label: '完整模式',
    saveKey: 'dkey-life-save',
    walkSpeedMul: 1,
    typeIntervalMs: 24,
    report: 'full',
    reportSeconds: 70,
    farewellSeconds: 12,
    effectMultiplier: 1, // 完整模式不变
  },
  quick: {
    id: 'quick',
    label: '快速模式',
    saveKey: 'dkey-life-save-quick',
    walkSpeedMul: 1.2,
    typeIntervalMs: 12,
    report: 'quick',
    reportSeconds: 25,
    farewellSeconds: 8,
    effectMultiplier: 1.6, // F11 B46：快速模式事件量减半，×1.6 补偿属性积累
  },
};

export function isGameMode(value: unknown): value is GameMode {
  return value === 'full' || value === 'quick';
}

/** 旧存档没有 mode 字段时按完整模式读取。 */
export function normalizeGameMode(value: unknown): GameMode {
  return isGameMode(value) ? value : 'full';
}

export function modeSaveKey(mode: unknown): string {
  return MODE_CONFIG[normalizeGameMode(mode)].saveKey;
}
