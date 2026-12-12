import { GAME_HEIGHT, GAME_WIDTH } from '../config';

export interface DisplayLayout {
  /** 画布与 UI 共用的 CSS 缩放倍数。 */
  scale: number;
  width: number;
  height: number;
  left: number;
  top: number;
}

/**
 * fit >= 2 时向下取整到整数倍，保留大尺寸屏幕的锐利像素（2× / 3× / 4×）；
 * fit < 2 时允许非整数倍铺满，避免 1366×768 笔记本或手机横屏只显示 640×360。
 */
export function chooseDisplayScale(viewportWidth: number, viewportHeight: number): number {
  const fit = Math.min(viewportWidth / GAME_WIDTH, viewportHeight / GAME_HEIGHT);
  if (!Number.isFinite(fit) || fit <= 0) return 1;
  return fit >= 2 ? Math.floor(fit) : fit;
}

export function computeDisplayLayout(
  viewportWidth: number,
  viewportHeight: number,
): DisplayLayout {
  const scale = chooseDisplayScale(viewportWidth, viewportHeight);
  const width = GAME_WIDTH * scale;
  const height = GAME_HEIGHT * scale;
  return {
    scale,
    width,
    height,
    left: Math.max(0, (viewportWidth - width) / 2),
    top: Math.max(0, (viewportHeight - height) / 2),
  };
}

/** 屏幕 CSS 坐标 → 640×360 逻辑坐标；只做平移和同尺度逆缩放。 */
export function screenToGameX(clientX: number, boundsLeft: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return GAME_WIDTH / 2;
  return (clientX - boundsLeft) / scale;
}

export function screenToGameY(clientY: number, boundsTop: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return GAME_HEIGHT / 2;
  return (clientY - boundsTop) / scale;
}
