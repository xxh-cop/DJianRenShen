import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import {
  HEADWIND,
  advanceHeadwind,
  createHeadwindRun,
  createHeadwindSpec,
  headwindResult,
  isHeadwindSleepyAt,
  tapHeadwind,
} from '../../core/minigames';
import type { HeadwindRunState, HeadwindSpec } from '../../core/minigames';
import { RNG } from '../../core/rng';
import { MinigameScene } from './MinigameScene';
import { audio } from '../Audio';
import type { MinigameLaunchData } from './MinigameScene';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const START_X = 104;
const FINISH_X = 536;
const TRACK_Y = 276;

/**
 * 期末 / 考场逆风：每次新按下的 D 或右半屏提供一次前冲，
 * 风持续回推；按住不连发。犯困窗口由 core RNG 生成并可复现。
 */
export class Headwind extends MinigameScene {
  private variant: 'final' | 'exam' | 'civil' = 'final';
  private spec!: HeadwindSpec;
  private run: HeadwindRunState = createHeadwindRun();
  private ended = false;

  private player!: Phaser.GameObjects.Container;
  private playerBody!: Phaser.GameObjects.Rectangle;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private timerText!: Phaser.GameObjects.Text;
  private windText!: Phaser.GameObjects.Text;
  private paceText!: Phaser.GameObjects.Text;
  private tapText!: Phaser.GameObjects.Text;
  private sleepyLayer!: Phaser.GameObjects.Container;
  private yawnText!: Phaser.GameObjects.Text;
  private yawnBubble!: Phaser.GameObjects.Text;
  private blur: Phaser.FX.Blur | null = null;
  private sleepyVisible = false;
  private paceSamples: number[] = [];
  private sampleAt = 0;

  private lines: Phaser.GameObjects.Rectangle[] = [];
  private lineSpeeds: number[] = [];
  private cursors: Phaser.GameObjects.Text[] = [];

  constructor() {
    super('Headwind');
  }

  init(data: MinigameLaunchData): void {
    super.init(data);
    if (data.id === 'headwind_civil_exam') this.variant = 'civil';
    else if (data.id === 'headwind_exam') this.variant = 'exam';
    else this.variant = 'final';
  }

  protected startGame(): void {
    this.run = createHeadwindRun();
    this.ended = false;
    this.spec = createHeadwindSpec(
      this.launchData.state,
      this.variant,
      new RNG((this.launchData.state.seed ^ 0x48454144) >>> 0),
    );

    const isCivil = this.variant === 'civil';
    const isExam = this.variant === 'exam';
    const bgColor = isCivil ? 0x2a1f2a : isExam ? 0x1b2030 : 0x263448;
    const floorColor = isCivil ? 0x3d2a2a : isExam ? 0x2f3547 : 0x4b5a6e;
    const doorColor = isCivil ? 0x8c2a2a : isExam ? 0x6d4b3d : 0x40566e;
    const doorLabel = isCivil ? '国考考场' : isExam ? '考研考场' : '教学楼';
    const titleLabel = isCivil ? '国考考场逆风 · 14 秒' : isExam ? '考研考场逆风 · 12 秒' : '期末逆风 · 10 秒';

    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, bgColor).setOrigin(0);
    this.add.rectangle(0, 236, GAME_WIDTH, 124, floorColor).setOrigin(0);
    this.add.rectangle(0, 236, GAME_WIDTH, 5, 0xffffff, 0.35).setOrigin(0);

    // 终点：国考考场大门 / 考研考场 / 期末教学楼
    this.add.rectangle(FINISH_X + 34, 206, 72, 110, doorColor).setOrigin(0);
    this.add.rectangle(FINISH_X + 56, 252, 28, 64, 0x1b2436).setOrigin(0);
    if (isCivil) {
      // 国考考场多一面小国旗（视觉标识）
      this.add.rectangle(FINISH_X + 50, 200, 16, 10, 0xcc2a2a).setOrigin(0);
      this.add.rectangle(FINISH_X + 49, 200, 2, 16, 0x888888).setOrigin(0);
    }
    this.add
      .text(FINISH_X + 70, 186, doorLabel, {
        fontFamily: FONT,
        fontSize: '13px',
        color: '#ffd76a',
      })
      .setOrigin(0.5);

    this.player = this.add.container(START_X, TRACK_Y);
    this.player.add(this.add.rectangle(0, -28, 8, 8, 0xf2d0b0).setOrigin(0.5, 1));
    this.playerBody = this.add.rectangle(0, -18, 14, 20, 0x3d5a80).setOrigin(0.5, 1);
    this.player.add(this.playerBody);
    this.player.add(this.add.rectangle(-6, -4, 5, 10, 0x252533).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(6, -4, 5, 10, 0x252533).setOrigin(0.5, 1));
    this.player.add(this.add.rectangle(0, -34, 22, 5, 0xffd76a).setOrigin(0.5, 1));
    this.yawnBubble = this.add
      .text(18, -54, '哈啊…', { fontFamily: FONT, fontSize: '11px', color: '#dce6f5' })
      .setOrigin(0, 0.5)
      .setAlpha(0);
    this.player.add(this.yawnBubble);

    for (let index = 0; index < 18; index++) {
      const width = Phaser.Math.Between(14, 48);
      const line = this.add
        .rectangle(Phaser.Math.Between(0, GAME_WIDTH), Phaser.Math.Between(62, 226), width, 1, 0xdce9ff, 0.5)
        .setOrigin(0);
      this.lines.push(line);
      this.lineSpeeds.push(Phaser.Math.FloatBetween(0.7, 1.4));
    }

    this.add
      .text(GAME_WIDTH / 2, 34, titleLabel, {
        fontFamily: FONT,
        fontSize: '20px',
        color: '#f2f5ff',
      })
      .setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, 61, '快速、有节奏地点按；按住 D 不会前进', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    this.add.rectangle(GAME_WIDTH / 2, 96, 460, 16, 0x0b0d14).setStrokeStyle(2, 0x8fa4c4);
    this.progressFill = this.add
      .rectangle(GAME_WIDTH / 2 - 228, 96, 0, 10, 0x7ad0ff)
      .setOrigin(0, 0.5);
    this.add
      .text(GAME_WIDTH / 2, 116, '前进进度', {
        fontFamily: FONT,
        fontSize: '10px',
        color: '#9fb0cc',
      })
      .setOrigin(0.5);

    this.timerText = this.add
      .text(16, 132, '', { fontFamily: 'monospace', fontSize: '16px', color: '#ffd76a' })
      .setOrigin(0, 0.5);
    this.windText = this.add
      .text(GAME_WIDTH - 16, 132, '', { fontFamily: FONT, fontSize: '12px', color: '#ffb3b3' })
      .setOrigin(1, 0.5);
    this.paceText = this.add
      .text(16, 154, '', { fontFamily: FONT, fontSize: '11px', color: '#dce6f5' })
      .setOrigin(0, 0.5);
    this.tapText = this.add
      .text(GAME_WIDTH - 16, 154, '', { fontFamily: FONT, fontSize: '11px', color: '#dce6f5' })
      .setOrigin(1, 0.5);

    // 每次有效点击在角色上方生成一个小「!」，与抢课的数字爆发区分。
    for (let index = 0; index < 3; index++) {
      const cursor = this.add
        .text(0, -52, '›', { fontFamily: 'monospace', fontSize: '20px', color: '#8fe08a' })
        .setOrigin(0.5)
        .setAlpha(0);
      this.cursors.push(cursor);
    }

    this.sleepyLayer = this.add.container(GAME_WIDTH / 2, 196).setDepth(30).setVisible(false);
    this.sleepyLayer.add(
      this.add.rectangle(0, 0, 250, 48, 0x111722, 0.9).setStrokeStyle(2, 0x8fa4c4),
    );
    this.yawnText = this.add
      .text(0, 0, '困了…这一下没有力气', {
        fontFamily: FONT,
        fontSize: '14px',
        color: '#dce6f5',
      })
      .setOrigin(0.5);
    this.sleepyLayer.add(this.yawnText);

    if (this.game.renderer.type === Phaser.WEBGL) {
      this.blur = this.cameras.main.postFX.addBlur(1, 1, 1, 1, 0xffffff, 2);
      this.blur.setActive(false);
    }

    // Phaser 的 keydown-D 已过滤 repeat；这里仍显式检查原始事件，避免不同键盘插件差异。
    this.input.keyboard?.on('keydown-D', this.handleKey, this);
    this.input.on('pointerdown', this.handlePointer, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard?.off('keydown-D', this.handleKey, this);
      this.input.off('pointerdown', this.handlePointer, this);
      this.blur = null;
    });

    this.updateHud(true);
  }

  update(_time: number, delta: number): void {
    if (!this.running || this.ended) return;
    advanceHeadwind(this.run, this.spec, delta);
    this.updatePace(delta);
    this.updateHud(false);
    this.updateLines(delta);

    const sleepy = isHeadwindSleepyAt(this.spec, this.run.elapsedMs);
    if (sleepy !== this.sleepyVisible) {
      this.sleepyVisible = sleepy;
      this.sleepyLayer.setVisible(sleepy);
      this.playerBody.setFillStyle(sleepy ? 0x667085 : 0x3d5a80);
      this.player.setRotation(sleepy ? -0.05 : 0);
      this.yawnBubble.setAlpha(sleepy ? 1 : 0);
      if (this.blur) this.blur.setActive(sleepy);
      if (sleepy) {
        audio.playSfx('sleepy');
        this.yawnText.setAlpha(0.65);
        this.tweens.add({ targets: this.yawnText, alpha: 1, duration: 180, yoyo: true });
      }
    }

    if (this.run.status !== 'running') {
      this.finish(this.run.status === 'pass');
    }
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    this.registerTap();
  };

  private readonly handlePointer = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.x < GAME_WIDTH / 2) return;
    this.registerTap();
  };

  private registerTap(): void {
    if (!this.running || this.ended || this.run.status !== 'running') return;
    const accepted = tapHeadwind(this.run, this.spec, this.run.elapsedMs);
    if (accepted) {
      this.player.setScale(1.05, 0.97);
      this.tweens.add({ targets: this.player, scaleX: 1, scaleY: 1, duration: 90 });
      const cursor = this.cursors[this.run.validTaps % this.cursors.length];
      cursor.setPosition(this.player.x + 10, this.player.y - 48).setAlpha(1);
      this.tweens.killTweensOf(cursor);
      this.tweens.add({ targets: cursor, y: cursor.y - 18, alpha: 0, duration: 260 });
    } else {
      this.player.setAlpha(0.65);
      this.time.delayedCall(120, () => this.player.setAlpha(1));
    }
    this.updateHud(false);
    if (this.run.progress >= HEADWIND.distance) this.finish(true);
  }

  private updatePace(delta: number): void {
    this.sampleAt += delta;
    if (this.sampleAt >= 1000) {
      this.sampleAt -= 1000;
      this.paceSamples.push(this.run.validTaps);
      if (this.paceSamples.length > 3) this.paceSamples.shift();
      this.run.validTaps = 0;
    }
  }

  private updateHud(start: boolean): void {
    const ratio = this.run.progress / HEADWIND.distance;
    this.player.x = Math.round(START_X + ratio * (FINISH_X - START_X));
    this.progressFill.width = Math.round(456 * ratio);
    this.progressFill.setFillStyle(ratio > 0.8 ? 0x8fe08a : 0x7ad0ff);
    const remain = Math.max(0, this.spec.durationMs / 1000 - this.run.elapsedMs / 1000);
    this.timerText.setText(`${remain.toFixed(1)}s`);
    this.timerText.setColor(remain <= 2.5 ? '#ff7a7a' : '#ffd76a');
    this.windText.setText(`逆风 ${this.spec.wind} · 目标约 ${this.spec.requiredTapsPerSecond.toFixed(1)} 次/秒`);
    const pace = this.paceSamples.length
      ? this.paceSamples.reduce((sum, count) => sum + count, 0) / this.paceSamples.length
      : 0;
    this.paceText.setText(start ? '节奏：—' : `节奏：${pace.toFixed(1)} 次/秒`);
    this.tapText.setText(start ? '有效点击 0' : `有效点击 ${this.run.taps - this.run.rejectedSleepyTaps}`);
  }

  private updateLines(delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    const speed = 40 + this.spec.wind * 2.2;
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
    if (this.blur) this.blur.setActive(false);
    this.sleepyLayer.setVisible(false);
    if (!pass) this.cameras.main.shake(280, 0.01);
    this.finishWith(headwindResult(pass, this.variant, this.run.progress));
  }
}
