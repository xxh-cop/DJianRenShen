/**
 * 全局常量（纯数据，不依赖 Phaser / DOM，可在 Node 中直接引用）。
 * 逻辑分辨率固定 640×360，画面只做整数倍放大。
 */
export const GAME_WIDTH = 640;
export const GAME_HEIGHT = 360;

/** 行走速度（像素 / 秒）与加减速（像素 / 秒²） */
export const WALK_SPEED = 250;
export const WALK_ACCELERATION = 360;
export const WALK_DECELERATION = 480;

/** 学年行走速度倍率：越到后面走得越快（时光加速） */
export const YEAR_SPEED: Record<number, number> = {
  1: 1,
  2: 1.15,
  3: 1.3,
  4: 1.5,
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

/** F0 止血：招牌渲染暂时关闭。C3 根因修复后改为 true。 */
export const FEATURE_SIGNBOARDS = false;
