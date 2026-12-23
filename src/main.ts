import Phaser from 'phaser';
import { bus, BUS } from './bus';
import { BACKGROUND_COLOR, GAME_HEIGHT, GAME_WIDTH } from './config';
import { installIntegerScaling } from './game/integerScaling';
import { CourseGrab } from './game/minigames/CourseGrab';
import { Headwind } from './game/minigames/Headwind';
import { HrSixSeconds } from './game/minigames/HrSixSeconds';
import { Interview } from './game/minigames/Interview';
import { clearSave, loadGame } from './game/save';
import { FarewellScene } from './scenes/FarewellScene';
import { RoadScene } from './scenes/RoadScene';
import { SceneryPreviewScene } from './scenes/SceneryPreviewScene';
import { SetupScene } from './scenes/SetupScene';
import { TitleScene } from './scenes/TitleScene';
import { mountUi } from './ui';
import './ui/ui.css';
import './game/testHooks';

/** C8-5：手机竖屏提示（只检测手机竖屏，桌面浏览器竖放不提示） */
const PORTRAIT_BREAKPOINT_W = 600;
function isPhonePortrait(): boolean {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return w < PORTRAIT_BREAKPOINT_W && h > w;
}
function ensurePortraitOverlay(): HTMLElement {
  let el = document.getElementById('portrait-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'portrait-overlay';
    el.className = 'portrait-overlay hidden';
    el.innerHTML = `
      <div class="portrait-icon">📱 ↻</div>
      <div class="portrait-title">请横屏游玩</div>
      <div class="portrait-desc">这款作品按横屏设计，把手机转过来体验更好</div>
    `;
    document.body.appendChild(el);
  }
  return el;
}
function updatePortraitOverlay(): void {
  const overlay = ensurePortraitOverlay();
  overlay.classList.toggle('hidden', !isPhonePortrait());
}
updatePortraitOverlay();
window.addEventListener('orientationchange', updatePortraitOverlay);
window.addEventListener('resize', updatePortraitOverlay);

const uiRoot = document.getElementById('ui');
if (uiRoot) {
  mountUi(uiRoot);
}

/** Phaser 游戏实例：640×360 逻辑分辨率，最近邻采样并取整渲染。 */
export const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: BACKGROUND_COLOR,
  pixelArt: true,
  roundPixels: true,
  // F0A：项目用纯 HTMLAudio AudioManager，Phaser 自带 sound 不用
  audio: { noAudio: true },
  scale: {
    mode: Phaser.Scale.NONE,
    autoCenter: Phaser.Scale.NO_CENTER,
  },
  scene: [TitleScene, SetupScene, RoadScene, SceneryPreviewScene, FarewellScene, CourseGrab, Headwind, HrSixSeconds, Interview],
});
window.__dkeyGame = game;
(window as any).__PHASER_GAME__ = game;
// autotest 模式下挂 bus，让 playthrough 能手动 emit 事件
if ((import.meta.env as any).MODE === 'autotest') {
  (window as any).__dkeyBus = bus;
}

const SCENE_KEYS = [
  'TitleScene',
  'SetupScene',
  'RoadScene',
  'SceneryPreviewScene',
  'FarewellScene',
  'CourseGrab',
  'Headwind',
  'HrSixSeconds',
  'Interview',
];

if (new URLSearchParams(location.search).has('preview')) {
  let previewStarted = false;
  const startPreview = (): void => {
    if (previewStarted) return;
    previewStarted = true;
    for (const key of SCENE_KEYS) {
      if (key !== 'SceneryPreviewScene') game.scene.stop(key);
    }
    bus.emit(BUS.UI_SCREEN, { screen: 'preview' });
    game.scene.start('SceneryPreviewScene');
  };
  game.events.once(Phaser.Core.Events.READY, () => window.setTimeout(startPreview, 0));
  // READY 可能在构造函数内已经触发；宏任务确保模块与场景系统都完成初始化。
  window.setTimeout(startPreview, 0);
}

/** 切换场景时先停掉其它场景，避免画面叠在一起 */
function switchScene(key: string, data?: object): void {
  for (const other of SCENE_KEYS) {
    if (other !== key) {
      game.scene.stop(other);
    }
  }
  game.scene.start(key, data);
}

bus.on(BUS.GAME_START, ({ mode, gameMode }) => {
  const selectedMode = gameMode ?? 'full';
  if (mode === 'continue') {
    const save = loadGame(selectedMode);
    if (save) {
      switchScene('RoadScene', { save });
      return;
    }
  }
  clearSave(selectedMode);
  switchScene('SetupScene', { gameMode: selectedMode });
});

bus.on(BUS.SETUP_CONFIRM, (payload) => {
  clearSave(payload.gameMode ?? 'full');
  switchScene('RoadScene', { setup: payload });
});

bus.on(BUS.GAME_RESTART, () => {
  clearSave('full');
  clearSave('quick');
  switchScene('TitleScene');
});

bus.on(BUS.GAME_RESTART_MODE, ({ gameMode }) => {
  clearSave(gameMode);
  switchScene('TitleScene');
});

/** 快速报告：保留另一模式存档，只清快速进度并进入完整开局。 */
bus.on(BUS.QUICK_TO_FULL, () => {
  clearSave('quick');
  switchScene('SetupScene', { gameMode: 'full' });
});

game.events.once(Phaser.Core.Events.READY, () => {
  installIntegerScaling(
    game.canvas,
    uiRoot,
    document.getElementById('stage'),
    game.scale,
  );
  // preserveDrawingBuffer 会让 WebGL 每帧多一次缓冲区拷贝，正式运行必须关闭；
  // 只在开发 / 自动走查（需要 canvas 截图与读像素）时打开。
  if (import.meta.env.DEV || (import.meta.env as any).MODE === 'autotest') {
    try {
      const renderer = (game as any).renderer;
      if (renderer?.context?.preserveDrawingBuffer !== undefined) {
        renderer.context.preserveDrawingBuffer = true;
      }
    } catch { /* 忽略 */ }
  }
});
