/**
 * 全局常量（纯数据，不依赖 Phaser / DOM，可在 Node 中直接引用）。
 * 逻辑分辨率固定 640×360，画面可整数倍或非整数倍放大（见 display.ts）。
 */
export const GAME_WIDTH = 640;
export const GAME_HEIGHT = 360;

/** 行走速度（像素 / 秒）与加减速（像素 / 秒²）
 * T1 侧视帧 v1 参数（2026-12-13）：
 *   - WALK_SPEED = 100 px/s（正常步行，6.4s 走完 640 像素一屏）
 *   - 侧视帧 8 帧 × 12fps = 0.667s/循环，循环位移 66.7px → V_match = 100 px/s
 *   - YEAR_SPEED 封顶 1.15，大四 = 115 px/s
 *   - quick walkSpeedMul 删除（=1），时长由 T7 重排时间轴
 *   - Player 动画 timeScale = actualSpeed / WALK_MATCH_SPEED，大一 full = 1.0，大四 = 1.15
 */
export const WALK_SPEED = 100;
export const WALK_ACCELERATION = 120;
export const WALK_DECELERATION = 160;
/** 侧视帧 8×12fps 匹配的循环位移速度 = 100 px/s */
export const WALK_MATCH_SPEED = 100;

/** 学年行走速度倍率：封顶 1.15（旧 1.5），不再激进加速 */
export const YEAR_SPEED: Record<number, number> = {
  1: 1,
  2: 1.08,
  3: 1.12,
  4: 1.15,
};

/** 角色固定在屏幕左侧约 30% 处 */
export const PLAYER_SCREEN_X = Math.round(GAME_WIDTH * 0.3);

/** L0～L5 视差系数；与 core/sceneryTypes 保持一致。 */
export const PARALLAX = {
  sky: 0.02,
  skyline: 0.15,
  buildings: 0.5,
  props: 0.85,
  ground: 1,
  foreground: 1.25,
  /** 旧调用别名，阶段 23 前逐步移除 */
  distant: 0.15,
} as const;

/** 画布背景色 */
export const BACKGROUND_COLOR = '#0b0b12';

// 街景树、人、牌子按 y 坐标设层级，最高到 1100 多，会盖住 UI 文字和过场层
export const DEPTH_STREET_TEXT = 1500; // 地名牌、心里话、"时间不能倒流"
export const DEPTH_OVERLAY = 2000; // 学期 / 列车过场、翻车票

/** localStorage 存档键名（后续阶段使用） */
export const SAVE_KEY = 'dkey-life.save.v1';

/** F2 招牌系统重做完成：生命周期 / 缓存键 / 目标过滤 / 像素字体渲染全部修复 */
export const FEATURE_SIGNBOARDS = true;

/** 开场三道题开关；关闭时代码与题库保留，仅不触发 */
export const OPENING_QUIZ_ENABLED = false;
