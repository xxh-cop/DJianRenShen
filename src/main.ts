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
  scene: [TitleScene, SetupScene, RoadScene, FarewellScene, CourseGrab, Headwind, HrSixSeconds, Interview],
});

const SCENE_KEYS = [
  'TitleScene',
  'SetupScene',
  'RoadScene',
  'FarewellScene',
  'CourseGrab',
  'Headwind',
  'HrSixSeconds',
  'Interview',
];

/** 切换场景时先停掉其它场景，避免画面叠在一起 */
function switchScene(key: string, data?: object): void {
  for (const other of SCENE_KEYS) {
    if (other !== key) {
      game.scene.stop(other);
    }
  }
  game.scene.start(key, data);
}

bus.on(BUS.GAME_START, ({ mode }) => {
  if (mode === 'continue') {
    const save = loadGame();
    if (save) {
      switchScene('RoadScene', { save });
      return;
    }
  }
  clearSave();
  switchScene('SetupScene');
});

bus.on(BUS.SETUP_CONFIRM, (payload) => {
  clearSave();
  switchScene('RoadScene', { setup: payload });
});

bus.on(BUS.GAME_RESTART, () => {
  clearSave();
  switchScene('TitleScene');
});

game.events.once(Phaser.Core.Events.READY, () => {
  installIntegerScaling(game.canvas, uiRoot);
});
