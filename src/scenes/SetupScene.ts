import Phaser from 'phaser';
import { bus, BUS } from '../bus';

/** 开局设置场景：真正的内容都在 HTML 界面层 */
export class SetupScene extends Phaser.Scene {
  constructor() {
    super('SetupScene');
  }

  init(data: { gameMode?: 'full' | 'quick' }): void {
    this.gameMode = data?.gameMode ?? 'quick';
  }

  private gameMode: 'full' | 'quick' = 'quick';

  create(): void {
    this.cameras.main.setBackgroundColor('#121624');
    bus.emit(BUS.UI_SCREEN, { screen: 'setup', gameMode: this.gameMode });
  }
}
