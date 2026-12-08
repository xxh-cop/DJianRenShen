import Phaser from 'phaser';
import { bus, BUS } from '../bus';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { loadGame } from '../game/save';

/** 标题页：画面由画布负责，开始 / 继续按钮在 HTML 层 */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super('TitleScene');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#10141f');

    // 简单的地平线与星点，占位美术
    const sky = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x1b2233).setOrigin(0);
    const hill = this.add.rectangle(0, GAME_HEIGHT - 70, GAME_WIDTH, 70, 0x141a26).setOrigin(0);
    hill.setDepth(1);

    for (let i = 0; i < 24; i++) {
      const x = (i * 97 + 31) % GAME_WIDTH;
      const y = (i * 53 + 17) % 180;
      this.add.rectangle(x, y, 2, 2, 0x8fa4c8).setAlpha(0.5 + ((i % 3) * 0.15));
    }

    const title = this.add
      .text(GAME_WIDTH / 2, 130, 'D键人生', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '52px',
        color: '#f2f5ff',
        stroke: '#38405a',
        strokeThickness: 8,
      })
      .setOrigin(0.5);
    title.setDepth(2);

    this.add
      .text(GAME_WIDTH / 2, 186, '按住 D，走完大学四年', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '14px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5)
      .setDepth(2);

    sky.setDepth(0);

    bus.emit(BUS.UI_SCREEN, {
      screen: 'title',
      hasSave: Boolean(loadGame('full')),
      hasQuickSave: Boolean(loadGame('quick')),
    });
  }
}
