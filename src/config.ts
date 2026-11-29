/**
 * 全局常量（纯数据，不依赖 Phaser / DOM，可在 Node 中直接引用）。
 * 逻辑分辨率固定 640×360，画面只做整数倍放大。
 */
export const GAME_WIDTH = 640;
export const GAME_HEIGHT = 360;

/** 行走速度（像素 / 秒）与加减速（像素 / 秒²） */
export const WALK_SPEED = 120;
export const WALK_ACCELERATION = 360;
export const WALK_DECELERATION = 480;

/** 角色固定在屏幕左侧约 30% 处 */
export const PLAYER_SCREEN_X = Math.round(GAME_WIDTH * 0.3);

/** 天空、远景、地面的视差系数 */
export const PARALLAX = {
  sky: 0.05,
  distant: 0.3,
  ground: 1,
} as const;

/** 画布背景色 */
export const BACKGROUND_COLOR = '#0b0b12';

/** localStorage 存档键名（后续阶段使用） */
export const SAVE_KEY = 'dkey-life.save.v1';
