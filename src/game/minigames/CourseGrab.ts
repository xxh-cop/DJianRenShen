import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import {
  COURSE_GRAB,
  courseGrabOutcome,
  courseGrabResult,
} from '../../core/minigames';
import { MinigameScene } from './MinigameScene';
import { audio } from '../Audio';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const COURSES = [
  { name: '高数提高', color: 0x3d5a80 },
  { name: '电影鉴赏', color: 0x8a6f4d },
  { name: '羽毛球', color: 0x4d7a5a },
];

/** 抢课大战：5 秒内狂按 D，中途系统随机卡住 0.5 秒 */
export class CourseGrab extends MinigameScene {
  private taps = 0;
  private frozen = false;
  private ended = false;
  private startAt = 0;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private countText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private freezeLayer!: Phaser.GameObjects.Container;
  private cardPulse: Phaser.GameObjects.Rectangle | null = null;

  constructor() {
    super('CourseGrab');
  }

  protected startGame(): void {
    this.startAt = this.time.now;

    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x101827).setOrigin(0);
    this.add.rectangle(0, 246, GAME_WIDTH, 114, 0x1b2436).setOrigin(0);

    // 三张课程卡片
    COURSES.forEach((course, index) => {
      const x = 118 + index * 202;
      const card = this.add
        .rectangle(x, 132, 168, 84, course.color, 0.92)
        .setStrokeStyle(2, 0xc9d8ef);
      this.add
        .text(x, 118, course.name, {
          fontFamily: FONT,
          fontSize: '15px',
          color: '#ffffff',
        })
        .setOrigin(0.5);
      this.add
        .text(x, 150, ['3 学分', '2 学分', '1 学分'][index], {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#dce6f5',
        })
        .setOrigin(0.5);
      if (index === 0) this.cardPulse = card;
    });

    this.add
      .text(GAME_WIDTH / 2, 42, '选课系统开放', {
        fontFamily: FONT,
        fontSize: '22px',
        color: '#ffd76a',
      })
      .setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, 70, '狂按 D / 连点右半屏', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    // 进度条
    this.add.rectangle(GAME_WIDTH / 2, 216, 500, 18, 0x0b0d14).setStrokeStyle(2, 0x8fa4c4);
    this.progressFill = this.add
      .rectangle(GAME_WIDTH / 2 - 248, 216, 0, 12, 0x7ad0ff)
      .setOrigin(0, 0.5);
    this.countText = this.add
      .text(GAME_WIDTH / 2, 246, '0 次', {
        fontFamily: FONT,
        fontSize: '13px',
        color: '#f2f5ff',
      })
      .setOrigin(0.5);
    this.timerText = this.add
      .text(GAME_WIDTH - 16, 20, '5.0s', {
        fontFamily: 'monospace',
        fontSize: '18px',
        color: '#ffd76a',
      })
      .setOrigin(1, 0);

    // 系统卡住
    this.freezeLayer = this.add.container(GAME_WIDTH / 2, 132).setDepth(30).setVisible(false);
    this.freezeLayer.add(this.add.rectangle(0, 0, 230, 76, 0x0b0d14, 0.94).setStrokeStyle(2, 0xff7a7a));
    const spinner = this.add
      .text(-78, 0, '◌', {
        fontFamily: FONT,
        fontSize: '26px',
        color: '#ff7a7a',
      })
      .setOrigin(0.5);
    const freezeText = this.add
      .text(-48, 0, '系统卡住了…', {
        fontFamily: FONT,
        fontSize: '15px',
        color: '#ffb3b3',
      })
      .setOrigin(0, 0.5);
    this.freezeLayer.add([spinner, freezeText]);
    this.tweens.add({ targets: spinner, angle: 360, duration: 700, repeat: -1 });

    this.input.keyboard?.on('keydown-D', this.handleTap, this);
    this.input.on('pointerdown', this.handlePointer, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard?.off('keydown-D', this.handleTap, this);
      this.input.off('pointerdown', this.handlePointer, this);
    });

    // 随机卡顿一次
    const freezeAt = Phaser.Math.Between(1200, 3000);
    this.time.delayedCall(freezeAt, () => this.freeze());
    this.time.delayedCall(COURSE_GRAB.durationMs, () => this.end());
  }

  update(): void {
    if (!this.running) return;
    const remaining = Math.max(0, (COURSE_GRAB.durationMs - (this.time.now - this.startAt)) / 1000);
    this.timerText.setText(`${remaining.toFixed(1)}s`);
    this.timerText.setColor(remaining <= 1.5 ? '#ff7a7a' : '#ffd76a');
    if (this.cardPulse) {
      this.cardPulse.setScale(1 + Math.min(0.08, this.taps * 0.002));
    }
  }

  private readonly handlePointer = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.x >= GAME_WIDTH / 2) this.handleTap();
  };

  private readonly handleTap = (): void => {
    if (!this.running || this.frozen || this.ended) return;
    this.taps += 1;
    audio.playSfx('course_click');
    this.countText.setText(`${this.taps} 次`);
    this.progressFill.width = Math.min(496, (this.taps / COURSE_GRAB.goodTaps) * 496);
    this.progressFill.setFillStyle(this.taps >= COURSE_GRAB.goodTaps ? 0x8fe08a : 0x7ad0ff);
    this.tweens.add({
      targets: this.progressFill,
      scaleY: 1.35,
      duration: 60,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  };

  private freeze(): void {
    if (!this.running || this.frozen || this.ended) return;
    this.frozen = true;
    audio.playSfx('system_stuck');
    this.freezeLayer.setVisible(true);
    this.cameras.main.shake(260, 0.009);
    this.time.delayedCall(COURSE_GRAB.freezeMs, () => {
      if (this.ended) return;
      this.frozen = false;
      this.freezeLayer.setVisible(false);
    });
  }

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    this.running = false;
    this.freezeLayer.setVisible(false);
    const outcome = courseGrabOutcome(this.taps);
    this.finishWith(courseGrabResult(outcome));
  }
}
