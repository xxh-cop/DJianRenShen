import type Phaser from 'phaser';
import { DEPTH_OVERLAY, GAME_HEIGHT, GAME_WIDTH } from '../config';

export type TransitionKind = 'semester' | 'scene' | 'train' | 'subway' | 'year';

const KIND_DURATION: Record<TransitionKind, number> = {
  semester: 900,
  scene: 250,
  train: 1600,
  subway: 1600,
  year: 4200,
};

/**
 * 转场覆盖层：学期日历、场景路牌、火车过场。
 * 期间 RoadScene 会冻结前进输入；点击可跳过。
 */
export class Transition {
  private container: Phaser.GameObjects.Container | null = null;
  private timer: Phaser.Time.TimerEvent | null = null;
  private tweens: Phaser.Tweens.Tween[] = [];
  private onDone: (() => void) | null = null;
  private active = false;

  constructor(private readonly scene: Phaser.Scene) {}

  get isActive(): boolean {
    return this.active;
  }

  play(kind: TransitionKind, label: string, onDone: () => void): void {
    this.destroy();

    this.active = true;
    this.onDone = onDone;
    this.container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);

    if (kind === 'semester') this.buildSemester(label);
    else if (kind === 'train') this.buildTrain(label, '况且况且……');
    else if (kind === 'subway') this.buildTrain(label, '下一站，开往……');
    else if (kind === 'year') this.buildYear();
    else this.buildScene(label);

    const blocker = this.scene.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.001)
      .setOrigin(0)
      .setInteractive();
    blocker.on('pointerdown', () => this.skip());
    this.container.add(blocker);

    this.timer = this.scene.time.delayedCall(KIND_DURATION[kind], () => this.finish());
  }

  skip(): void {
    if (this.active) this.finish();
  }

  private buildSemester(label: string): void {
    if (!this.container) return;
    const c = this.container;

    c.add(this.scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0b0d14, 0.94).setOrigin(0));

    // 日历页
    const page = this.scene.add.container(210, 180);
    page.add(this.scene.add.rectangle(0, 0, 118, 138, 0xf2efe4).setOrigin(0));
    page.add(this.scene.add.rectangle(0, 0, 118, 24, 0xb14a4a).setOrigin(0));
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        page.add(this.scene.add.rectangle(12 + col * 19, 40 + row * 22, 12, 10, 0xc9c4b6).setOrigin(0));
      }
    }
    c.add(page);
    page.setAlpha(0);
    page.y += 16;
    this.tweens.push(
      this.scene.tweens.add({ targets: page, alpha: 1, y: 180, duration: 320, ease: 'Cubic.easeOut' }),
    );

    // 大字
    const title = this.scene.add
      .text(410, 150, label, {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '36px',
        color: '#f2f5ff',
        stroke: '#343b52',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    const sub = this.scene.add
      .text(410, 196, '新学期开始', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '13px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);
    c.add([title, sub]);

    title.setAlpha(0);
    sub.setAlpha(0);
    this.tweens.push(
      this.scene.tweens.add({ targets: [title, sub], alpha: 1, duration: 260, delay: 120 }),
    );
  }

  private buildYear(): void {
    if (!this.container) return;
    this.container.add(this.scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0b0d14, 0.94).setOrigin(0));
  }

  private buildScene(label: string): void {
    if (!this.container) return;
    const c = this.container;

    c.add(this.scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0b0d14, 0.35).setOrigin(0));
    const plate = this.scene.add.container(GAME_WIDTH / 2, 74);
    plate.add(this.scene.add.rectangle(0, 0, 232, 52, 0x141a26, 0.96).setOrigin(0.5));
    plate.add(this.scene.add.rectangle(0, 0, 232, 52).setOrigin(0.5).setStrokeStyle(2, 0xe8e8f0));
    plate.add(
      this.scene.add
        .text(0, 0, label, {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '16px',
          color: '#ffd76a',
        })
        .setOrigin(0.5),
    );
    c.add(plate);
    plate.y = 44;
    plate.setAlpha(0);
    this.tweens.push(
      this.scene.tweens.add({ targets: plate, y: 74, alpha: 1, duration: 220, ease: 'Cubic.easeOut' }),
    );
  }

  private buildTrain(label: string, caption: string): void {
    if (!this.container) return;
    const c = this.container;

    c.add(this.scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x11141d, 0.92).setOrigin(0));

    const colors = [0x2f3550, 0x4d7bd1, 0x8a8fa8];
    colors.forEach((color, index) => {
      const band = this.scene.add
        .rectangle(-GAME_WIDTH, 92 + index * 52, GAME_WIDTH, 44, color, 0.9)
        .setOrigin(0);
      c.add(band);
      this.tweens.push(
        this.scene.tweens.add({
          targets: band,
          x: GAME_WIDTH,
          duration: 1100,
          delay: index * 180,
          repeat: -1,
        }),
      );
    });

    c.add(
      this.scene.add
        .text(GAME_WIDTH / 2, 130, caption, {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '26px',
          color: '#f2f5ff',
        })
        .setOrigin(0.5),
    );
    c.add(
      this.scene.add
        .text(GAME_WIDTH / 2, 172, label, {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '13px',
          color: '#ffd76a',
        })
        .setOrigin(0.5),
    );
  }

  private finish(): void {
    if (!this.active) return;
    this.active = false;

    const done = this.onDone;
    this.onDone = null;
    this.destroy();
    done?.();
  }

  private destroy(): void {
    this.timer?.remove(false);
    this.timer = null;
    for (const tween of this.tweens) tween.stop();
    this.tweens = [];
    this.container?.destroy(true);
    this.container = null;
  }
}
