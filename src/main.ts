import Phaser from 'phaser';
import { BACKGROUND_COLOR, GAME_HEIGHT, GAME_WIDTH } from './config';
import { installIntegerScaling } from './game/integerScaling';
import { RoadScene } from './scenes/RoadScene';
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
  scene: [RoadScene],
});

game.events.once(Phaser.Core.Events.READY, () => {
  installIntegerScaling(game.canvas, uiRoot);
});
