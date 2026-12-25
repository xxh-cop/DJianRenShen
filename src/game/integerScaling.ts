import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { computeDisplayLayout } from '../core/display';

interface ScaleRefresh {
  refresh: () => unknown;
}

/**
 * 按视口缩放内部画布；UI 与画布使用同一坐标和倍数。
 * 舞台本身也设置为缩放后的尺寸，由 body 的 flex 居中并裁切溢出。
 */
export function installIntegerScaling(
  canvas: HTMLCanvasElement,
  ui?: HTMLElement | null,
  stage?: HTMLElement | null,
  scaleManager?: ScaleRefresh | null,
): void {
  const resize = (): void => {
    const layout = computeDisplayLayout(
      document.documentElement.clientWidth,
      document.documentElement.clientHeight,
    );

    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;
    if (ui) {
      ui.style.width = `${GAME_WIDTH}px`;
      ui.style.height = `${GAME_HEIGHT}px`;
      ui.style.transform = `scale(${layout.scale})`;
    }
    if (stage) {
      stage.style.width = `${layout.width}px`;
      stage.style.height = `${layout.height}px`;
    }

    // Phaser 的输入坐标依赖 canvasBounds；CSS 尺寸改变后立即刷新，下一帧再校正一次。
    scaleManager?.refresh();
    window.requestAnimationFrame(() => scaleManager?.refresh());
  };

  const scheduleResize = (): void => {
    resize();
    window.setTimeout(resize, 200);
    window.setTimeout(resize, 600);
  };

  resize();
  window.addEventListener('resize', scheduleResize);
  window.addEventListener('orientationchange', scheduleResize);
}
