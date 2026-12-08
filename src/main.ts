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
  scale: {
    mode: Phaser.Scale.NONE,
    autoCenter: Phaser.Scale.NO_CENTER,
  },
  scene: [TitleScene, SetupScene, RoadScene, SceneryPreviewScene, FarewellScene, CourseGrab, Headwind, HrSixSeconds, Interview],
});
window.__dkeyGame = game;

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
  installIntegerScaling(game.canvas, uiRoot);
});
