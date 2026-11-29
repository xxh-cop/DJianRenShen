import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import {
  HEADWIND,
  headwindResult,
  headwindWind,
} from '../../core/minigames';
import type { MinigameVariant } from '../../core/minigames';
import { MinigameScene } from './MinigameScene';
import type { MinigameLaunchData } from './MinigameScene';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const START_X = 104;
const FINISH_X = 536;
const TRACK_Y = 276;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 期末逆风：按住 D 顶风前进，松手被吹退，走到考场即通过 */
export class Headwind extends MinigameScene {
  private variant: MinigameVariant = 'final';
  private progress: number = HEADWIND.startProgress;
  private elapsed = 0;
  private wind = 40;
  private ended = false;

  private player!: Phaser.GameObjects.Container;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private timerText!: Phaser.GameObjects.Text;
  private windText!: Phaser.GameObjects.Text;
  private distanceText!: Phaser.GameObjects.Text;
  private lines: Phaser.GameObjects.Rectangle[] = [];
  private lineSpeeds: number[] = [];

  constructor() {
    super('Headwind');
  }

  init(data: MinigameLaunchData): void {
    super.init(data);
    this.variant = data.id === 'headwind_exam' ? 'exam' : 'final';
  }

  protected startGame(): void {
    this.progress = HEADWIND.startProgress;
    this.elapsed = 0;
    this.ended = false;
    this.wind = headwindWind(this.launchData.state, this.variant);

    const exam = this.variant === 'exam';
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, exam ? 0x1b2030 : 0x263448).setOrigin(0);
    this.add.rectangle(0, 236, GAME_WIDTH, 124, exam ? 0x2f3547 : 0x4b5a6e).setOrigin(0);
    this.add.rectangle(0, 236, GAME_WIDTH, 5, 0xffffff, 0.35).setOrigin(0);

    // 终点：考场门
    this.add.rectangle(FINISH_X + 34, 206, 72, 110, exam ? 0x6d4b3d : 0x40566e).setOrigin(0);
    this.add.rectangle(FINISH_X + 56, 252, 28, 64, 0x1b2436).setOrigin(0);
    this.add
      .text(FINISH_X + 70, 186, '考场', {
        fontFamily: FONT,
        fontSize: '13px',
        color: '#ffd76a',
      })
      .setOrigin(0.5);

    // 玩家：简单的像素小人
    this.player = this.add.container(START_X, TRACK_Y);
    this.player.add(this.add.rectangle(0, -28, 8, 8, 0xf2d0b0).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(0, -18, 14, 20, 0x3d5a80).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(-6, -4, 5, 10, 0x252533).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(6, -4, 5, 10, 0x252533).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(0, -34, 22, 5, 0xffd76a).setOrigin(0.5, 1));

    // 风线
    for (let index = 0; index < 16; index++) {
      const width = Phaser.Math.Between(14, 44);
      const line = this.add
        .rectangle(Phaser.Math.Between(0, GAME_WIDTH), Phaser.Math.Between(62, 226), width, 1, 0xdce9ff, 0.55)
        .setOrigin(0);
      this.lines.push(line);
      this.lineSpeeds.push(Phaser.Math.FloatBetween(0.7, 1.4));
    }

    // HUD
    this.add
      .text(GAME_WIDTH / 2, 38, exam ? '考场在前，风没停' : '风雪迎面吹来', {
        fontFamily: FONT,
        fontSize: '20px',
        color: '#f2f5ff',
      })
      .setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, 64, '按住 D 顶风前进，松手会被吹退', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    this.add.rectangle(GAME_WIDTH / 2, 100, 460, 14, 0x0b0d14).setStrokeStyle(2, 0x8fa4c4);
    this.progressFill = this.add
      .rectangle(GAME_WIDTH / 2 - 228, 100, 0, 8, 0x7ad0ff)
      .setOrigin(0, 0.5);
    this.distanceText = this.add
      .text(GAME_WIDTH / 2, 118, '', {
        fontFamily: FONT,
        fontSize: '11px',
        color: '#dce6f5',
      })
      .setOrigin(0.5);
    this.windText = this.add
      .text(GAME_WIDTH - 14, 132, '', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#ffb3b3',
      })
      .setOrigin(1, 0.5);
    this.timerText = this.add
      .text(14, 132, '', {
        fontFamily: 'monospace',
        fontSize: '15px',
        color: '#ffd76a',
      })
      .setOrigin(0, 0.5);

    this.input.on('pointerdown', this.handlePointer, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off('pointerdown', this.handlePointer, this);
    });

    this.updateHud();
  }

  update(_time: number, delta: number): void {
    if (!this.running) return;
    const dt = Math.min(delta, 50) / 1000;
    this.elapsed += dt;

    const holding = this.dKey.isDown || this.isRightPointerDown();
    const rate = holding ? HEADWIND.playerSpeed - this.wind : -this.wind * 1.2;
    this.progress = clamp(this.progress + rate * dt, 0, HEADWIND.distance);
    this.updateHud();
    this.updateLines(dt);

    if (this.progress >= HEADWIND.distance) {
      this.finish(true);
      return;
    }
    if (this.progress <= 0) {
      this.finish(false);
      return;
    }
    if (this.elapsed >= HEADWIND.durationMs / 1000) {
      this.finish(this.progress >= HEADWIND.distance);
    }
  }

  private readonly handlePointer = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.x < GAME_WIDTH / 2) return;
    // 右半屏按下时也算按住 D，由 isRightPointerDown 统一处理
    this.player.setScale(pointer.isDown ? 1.06 : 1);
  };

  private updateHud(): void {
    const ratio = this.progress / HEADWIND.distance;
    const x = START_X + ratio * (FINISH_X - START_X);
    this.player.x = Math.round(x);
    this.progressFill.width = Math.round(456 * ratio);
    this.progressFill.setFillStyle(ratio > 0.8 ? 0x8fe08a : 0x7ad0ff);
    this.distanceText.setText(`距考场 ${Math.max(0, Math.round(HEADWIND.distance - this.progress))} 米`);
    this.windText.setText(`风力 ${this.wind}`);
    const remain = Math.max(0, HEADWIND.durationMs / 1000 - this.elapsed);
    this.timerText.setText(`${remain.toFixed(1)}s`);
    this.timerText.setColor(remain <= 2 ? '#ff7a7a' : '#ffd76a');
  }

  private updateLines(dt: number): void {
    const speed = 40 + this.wind * 0.9;
    this.lines.forEach((line, index) => {
      line.x -= speed * this.lineSpeeds[index] * dt;
      if (line.x + line.width < 0) {
        line.x = GAME_WIDTH + Phaser.Math.Between(0, 40);
        line.y = Phaser.Math.Between(62, 226);
      }
    });
  }

  private finish(pass: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.running = false;
    if (!pass) this.cameras.main.shake(280, 0.01);
    this.finishWith(headwindResult(pass, this.variant, this.progress));
  }
}
