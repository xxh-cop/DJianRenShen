import Phaser from 'phaser';
import { BACKGROUND_COLOR, GAME_HEIGHT, GAME_WIDTH } from './config';
import { MainScene } from './scenes/MainScene';

/** Phaser 游戏实例：640×360 逻辑分辨率，挂载到 #game */
export const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: BACKGROUND_COLOR,
  scene: [MainScene],
});
