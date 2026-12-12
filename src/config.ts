/**
 * 全局常量（纯数据，不依赖 Phaser / DOM，可在 Node 中直接引用）。
 * 逻辑分辨率固定 640×360，画面可整数倍或非整数倍放大（见 display.ts）。
 */
export const GAME_WIDTH = 640;
export const GAME_HEIGHT = 360;

/** 行走速度（像素 / 秒）与加减速（像素 / 秒²）
 * F4 A' 参数：
 *   - V_match = 320 px/s（body-base.png 走路 6 帧 × 10fps，帧间距 32px，循环位移 192px/0.6s）
 *   - 新 WALK_SPEED = 300（旧 250）：让大一 full 比值 0.78→0.94，更接近 V_match
 *   - YEAR_SPEED 封顶 1.15（旧 1.5）：学年加速主要靠音乐/过场/环境变化体现
 *   - 目标比值区间 0.94～1.29（全模式非医学），医学+quick 1.35～1.55（5 年制梗）
 *   - Player 动画 timeScale = actualSpeed / V_match，0.9～1.2 区间内自然跟随
 */
export const WALK_SPEED = 300;
export const WALK_ACCELERATION = 360;
export const WALK_DECELERATION = 480;
/** 动画感知的"正确地面速度"（body-base.png 走路动画匹配值） */
export const WALK_MATCH_SPEED = 320;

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

/** localStorage 存档键名（后续阶段使用） */
export const SAVE_KEY = 'dkey-life.save.v1';

/** F2 招牌系统重做完成：生命周期 / 缓存键 / 目标过滤 / 像素字体渲染全部修复 */
export const FEATURE_SIGNBOARDS = true;
