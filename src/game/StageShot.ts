import Phaser from 'phaser';
import { DEPTH_OVERLAY, GAME_HEIGHT, GAME_WIDTH } from '../config';
import { drawStation } from './stationView';
import type { StationView } from './stationView';

export type StageShotKind = 'intro' | 'graduation';

/**
 * 固定镜头站台的表现层：静态站台与年份翻转。
 * 主角站位和随行行李由 RoadScene / Player 负责，不参与 distance / 事件判定。
 */
export class StageShot {
  private view: StationView;
  private arrival = false;
  private flipContainer: Phaser.GameObjects.Container | null = null;
  private flipActive = false;
  private flipDone: (() => void) | null = null;
  private skipLockedUntil = 0;
  private readonly timers: Phaser.Time.TimerEvent[] = [];
  private readonly tweens: Phaser.Tweens.Tween[] = [];
  /** 列车进站动画：不随年份翻转结束而停止，只在 destroy() 里停。 */
  private trainTween: Phaser.Tweens.Tween | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.view = this.drawView();
  }

  get isFlipping(): boolean {
    return this.flipActive;
  }

  /** 序章结束后切到四年前的清晨报到站台，列车从右侧开进画面（T12 步骤 2）。 */
  setArrival(): void {
    if (this.arrival) return;
    this.arrival = true;
    this.view.root.destroy(true);
    this.view = drawStation(this.scene, {
      dusk: false,
      trainLabel: 'K 2022 · 报到',
    });
    // T12：列车进站动画——从画面右外侧开到停稳位置（container.x=0）
    // drawStation 里 body rect 左边缘=230，container.x=0 → body 左边缘在画面 230
    // 让 container.x=410 时 body 左边缘=410+230=640（正好在画面右边缘），看起来像从画面外开进
    this.view.train.x = 410;
    this.trainTween = this.scene.tweens.add({
      targets: this.view.train,
      x: 0,
      duration: 2200,
      ease: 'Cubic.easeOut',
    });
  }

  playTimeFlip(onDone: () => void): void {
    if (this.flipActive) return;
    this.flipActive = true;
    this.flipDone = onDone;
    this.skipLockedUntil = this.scene.time.now + 180;

    const container = this.scene.add.container(0, 0).setDepth(DEPTH_OVERLAY);
    this.flipContainer = container;
    const wash = this.scene.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0xf2e6cf)
      .setOrigin(0)
      .setAlpha(0);
    const ticket = this.scene.add.container(GAME_WIDTH / 2, GAME_HEIGHT / 2).setAlpha(0);
    ticket.add(this.scene.add.rectangle(0, 0, 252, 116, 0xf7f9ff).setStrokeStyle(2, 0x8a6248));
    ticket.add(
      this.scene.add
        .text(0, -34, '毕业站台 · 车票', {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '12px',
          color: '#6b6f78',
        })
        .setOrigin(0.5),
    );
    const year = this.scene.add
      .text(0, 8, '2026', {
        fontFamily: 'monospace',
        fontSize: '38px',
        color: '#2b2440',
      })
      .setOrigin(0.5);
    const caption = this.scene.add
      .text(0, 43, '开往南方', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '12px',
        color: '#8a6248',
      })
      .setOrigin(0.5);
    ticket.add([year, caption]);
    container.add([wash, ticket]);

    const blocker = this.scene.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.001)
      .setOrigin(0)
      .setInteractive();
    blocker.on('pointerdown', () => this.skipTimeFlip());
    container.add(blocker);

    this.tweens.push(
      this.scene.tweens.add({
        targets: wash,
        alpha: 0.94,
        duration: 280,
        ease: 'Sine.easeInOut',
      }),
      this.scene.tweens.add({
        targets: ticket,
        alpha: 1,
        y: GAME_HEIGHT / 2 - 6,
        duration: 300,
        ease: 'Cubic.easeOut',
      }),
    );
    this.timers.push(
      this.scene.time.delayedCall(520, () => {
        year.setText('2022');
        caption.setText('四年前 · 报到');
        this.setArrival();
      }),
      this.scene.time.delayedCall(820, () => {
        this.tweens.push(
          this.scene.tweens.add({
            targets: [wash, ticket],
            alpha: 0,
            duration: 300,
            ease: 'Sine.easeInOut',
            onComplete: () => this.finishFlip(),
          }),
        );
      }),
    );
  }

  skipTimeFlip(): void {
    if (!this.flipActive || this.scene.time.now < this.skipLockedUntil) return;
    this.finishFlip();
  }

  destroy(): void {
    for (const timer of this.timers) timer.remove(false);
    this.timers.length = 0;
    for (const tween of this.tweens) tween.stop();
    this.tweens.length = 0;
    this.trainTween?.stop();
    this.trainTween = null;
    this.flipContainer?.destroy(true);
    this.flipContainer = null;
    this.view.root.destroy(true);
    this.flipActive = false;
    this.flipDone = null;
  }

  private finishFlip(): void {
    if (!this.flipActive) return;
    this.setArrival();
    this.flipActive = false;
    for (const timer of this.timers) timer.remove(false);
    this.timers.length = 0;
    for (const tween of this.tweens) tween.stop();
    this.tweens.length = 0;
    this.flipContainer?.destroy(true);
    this.flipContainer = null;
    const done = this.flipDone;
    this.flipDone = null;
    done?.();
  }

  private drawView(): StationView {
    return drawStation(this.scene, {
      dusk: true,
      trainLabel: 'K 2026 · 毕业专列',
    });
  }
}
