/**
 * 全局常量（纯数据，不依赖 Phaser / DOM，可在 Node 中直接引用）。
 * 逻辑分辨率固定 640×360；整数倍缩放策略在后续阶段实现。
 */
export const GAME_WIDTH = 640;
export const GAME_HEIGHT = 360;

/** 画布背景色 */
export const BACKGROUND_COLOR = '#0b0b12';

/** localStorage 存档键名（后续阶段使用） */
export const SAVE_KEY = 'dkey-life.save.v1';
