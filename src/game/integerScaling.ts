import { GAME_HEIGHT, GAME_WIDTH } from '../config';

/**
 * 用整数倍 CSS 尺寸放大内部画布，保持像素锐利与原始宽高比。
 * UI 层与画布同坐标系，按同样的倍数做 transform 缩放。
 */
export function installIntegerScaling(canvas: HTMLCanvasElement, ui?: HTMLElement | null): void {
  const resize = (): void => {
    const fit = Math.min(window.innerWidth / GAME_WIDTH, window.innerHeight / GAME_HEIGHT);
    const scale = Math.max(1, Math.floor(fit));

    canvas.style.width = `${GAME_WIDTH * scale}px`;
    canvas.style.height = `${GAME_HEIGHT * scale}px`;
    if (ui) {
      ui.style.transform = `scale(${scale})`;
    }
  };

  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
}
