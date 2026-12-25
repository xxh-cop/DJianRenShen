import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import {
  HEADWIND,
  advanceHeadwind,
  createHeadwindRun,
  createHeadwindSpec,
  headwindPrepSummary,
  headwindResult,
  isHeadwindSleepyAt,
  tapHeadwind,
} from '../../core/minigames';
import type { HeadwindRunState, HeadwindSpec } from '../../core/minigames';
import { RNG } from '../../core/rng';
import { MinigameScene } from './MinigameScene';
import { audio } from '../Audio';
import type { MinigameLaunchData } from './MinigameScene';
import { Player } from '../Player';
import { preloadPlayer } from '../playerAssets';
import { preloadCharacters } from '../characters/characterAssets';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const START_X = 104;
const FINISH_X = 536;
const TRACK_Y = 276;

/**
 * 期末 / 考场逆风：每次新按下的 D 或右半屏提供一次前冲，
 * 风持续回推；按住不连发。犯困窗口由 core RNG 生成并可复现。
 *
 * T13 步骤 1+2：
 *   - Player sprite 替换矩形拼成的人物（preload 由 RoadScene 提前完成，这里直接 new Player）
 *   - 三种考场布置：期末=图书馆/教学楼走廊、考研=教室考场、国考=严肃考场+国旗
 *   - 风用粒子表现（emitter + 矩形碎片 + 白色斜向）
 *   - 删相机模糊（blur postFX）
 *   - 犯困改为"眼皮"效果：上下黑边合拢 + 暗角 circle mask
 *   - HUD 放在独立 depth=40 容器 → 不受任何特效影响、永远清晰
 */
export class Headwind extends MinigameScene {
  private variant: 'final' | 'exam' | 'civil' = 'final';
  private spec!: HeadwindSpec;
  private run: HeadwindRunState = createHeadwindRun();
  private ended = false;

  /** T13：正式 Player sprite（替换矩形拼成） */
  private player!: Player;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private timerText!: Phaser.GameObjects.Text;
  private windText!: Phaser.GameObjects.Text;
  private paceText!: Phaser.GameObjects.Text;
  private tapText!: Phaser.GameObjects.Text;
  /** T13：眼皮黑边（上下两个黑色 Rectangle，犯困时从 0 高度向中间合拢） */
  private eyelidTop!: Phaser.GameObjects.Rectangle;
  private eyelidBottom!: Phaser.GameObjects.Rectangle;
  /** T13：暗角 circle Graphics 覆盖层（犯困时 alpha 0→0.55） */
  private vignette!: Phaser.GameObjects.Graphics;
  private sleepyVisible = false;
  private paceSamples: number[] = [];
  private sampleAt = 0;

  /** T13：风的强度（spec.wind 转粒子 emission rate + 速度） */
  private windStrength = 0;
  /** T13：HUD 层（depth=40），不受任何视觉特效影响 */
  private hudLayer!: Phaser.GameObjects.Container;
  /** T13：cursors "›" */
  private cursors: Phaser.GameObjects.Text[] = [];

  constructor() {
    super('Headwind');
  }

  // T13：显式 preload — RoadScene 已经 preload 过，但 MinigameScene 自己没有 preload 钩子
  // 这里用 Phaser.Scene.preload 来确保如果单独启动 Headwind scene 时资产也齐
  preload(): void {
    preloadPlayer(this);
    preloadCharacters(this);
  }

  init(data: MinigameLaunchData): void {
    super.init(data);
    if (data.id === 'headwind_civil_exam') this.variant = 'civil';
    else if (data.id === 'headwind_exam') this.variant = 'exam';
    else this.variant = 'final';
  }

  protected startGame(): void {
    this.ended = false;
    this.spec = createHeadwindSpec(
      this.launchData.state,
      this.variant,
      new RNG((this.launchData.state.seed ^ 0x48454144) >>> 0),
    );
    this.run = createHeadwindRun(this.spec);

    // === T13 步骤 1：三种考场布置 ===
    const isCivil = this.variant === 'civil';
    const isExam = this.variant === 'exam';

    const bgColor = isCivil ? 0x2a1f2a : isExam ? 0x1b2030 : 0x263448;
    const floorColor = isCivil ? 0x3d2a2a : isExam ? 0x2f3547 : 0x4b5a6e;
    const doorColor = isCivil ? 0x8c2a2a : isExam ? 0x6d4b3d : 0x40566e;
    const doorLabel = isCivil ? '国考考场' : isExam ? '考研考场' : '教学楼';
    const titleLabel = isCivil ? '国考考场逆风 · 14 秒' : isExam ? '考研考场逆风 · 12 秒' : '期末逆风 · 10 秒';

    // 背景：走廊/教室墙壁
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, bgColor).setOrigin(0);

    // 天花板与墙面交界线（不同 variant 不同细节）
    this.add.rectangle(0, 200, GAME_WIDTH, 3, 0x3f4a5e, 0.55).setOrigin(0);
    // 地板
    this.add.rectangle(0, 236, GAME_WIDTH, 124, floorColor).setOrigin(0);
    this.add.rectangle(0, 236, GAME_WIDTH, 5, 0xffffff, 0.35).setOrigin(0);
    // 地板格子线（地砖）
    for (let x = 0; x < GAME_WIDTH; x += 44) {
      this.add.rectangle(x, 240, 1, 120, 0x1a1f2a, 0.25).setOrigin(0);
    }

    // 墙上元素：窗户 / 海报 / 时钟（按 variant）
    if (isCivil) {
      // 国考：墙上有严肃的红色横幅 + 时钟
      this.add.rectangle(60, 72, 120, 40, 0x8c2a2a).setOrigin(0);
      this.add.rectangle(60, 72, 120, 3, 0xffd76a).setOrigin(0);
      this.add
        .text(120, 92, '严肃考风考纪', {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#ffd76a',
        })
        .setOrigin(0.5);
      this.add.rectangle(440, 60, 40, 40, 0xe2e8f5).setOrigin(0).setStrokeStyle(2, 0x8c2a2a);
      this.add.text(460, 80, '9:00', { fontFamily: FONT, fontSize: '12px', color: '#252533' }).setOrigin(0.5);
    } else if (isExam) {
      // 考研：墙上有励志标语 + 倒计时海报
      this.add
        .text(GAME_WIDTH / 2, 90, '还有 ×× 天', {
          fontFamily: FONT,
          fontSize: '20px',
          color: '#ffd76a',
          letterSpacing: 2,
        })
        .setOrigin(0.5);
      this.add.rectangle(40, 60, 100, 70, 0x3a4a62, 0.6).setOrigin(0).setStrokeStyle(1, 0x8fa4c4);
      this.add.text(90, 82, '沉住气', { fontFamily: FONT, fontSize: '12px', color: '#dce6f5' }).setOrigin(0.5);
      this.add.text(90, 102, '别慌张', { fontFamily: FONT, fontSize: '12px', color: '#dce6f5' }).setOrigin(0.5);
    } else {
      // 期末：墙上有大窗户（图书馆感觉）+ 同学背影占位
      for (let i = 0; i < 4; i++) {
        const wx = 40 + i * 150;
        this.add.rectangle(wx, 70, 90, 90, 0x6d7a94).setOrigin(0);
        this.add.rectangle(wx, 70, 90, 4, 0x8fa4c4).setOrigin(0);
        this.add.rectangle(wx, 113, 90, 4, 0x8fa4c4).setOrigin(0);
        this.add.rectangle(wx + 43, 70, 4, 90, 0x8fa4c4).setOrigin(0);
      }
    }

    // 终点门：国考=红门+国旗、考研=木门、期末=教学楼大门
    this.add.rectangle(FINISH_X + 34, 206, 72, 110, doorColor).setOrigin(0);
    this.add.rectangle(FINISH_X + 56, 252, 28, 64, 0x1b2436).setOrigin(0);
    if (isCivil) {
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

    // === T13 步骤 1：正式 Player sprite 替换矩形拼成的人物 ===
    // Player 构造函数签名：Player(scene, feetX, feetY)
    this.player = new Player(this, START_X, TRACK_Y + 16);

    // === T13 步骤 1+2：粒子风（emitter 白色斜向碎片） ===
    this.windStrength = this.spec.wind;
    if (!this.textures.exists('__white')) {
      const gfx = this.make.graphics({ x: 0, y: 0 }, false);
      gfx.fillStyle(0xffffff, 1);
      gfx.fillRect(0, 0, 8, 8);
      gfx.generateTexture('__white', 8, 8);
      gfx.destroy();
    }
    this.add.particles(0, 0, '__white', {
      x: { min: GAME_WIDTH - 40, max: GAME_WIDTH + 40 },
      y: { min: 60, max: 230 },
      speed: { min: -120 - this.windStrength * 8, max: -60 - this.windStrength * 6 },
      angle: { min: 160, max: 200 },
      scale: { start: 1, end: 0.2 },
      lifespan: 1400,
      quantity: Math.round(1.5 + this.windStrength * 0.25),
      tint: 0xe4ecff,
      alpha: 0.55,
      emitting: true,
    });

    // === T13 步骤 2：眼皮黑边 + 暗角 ===
    // 上下两个黑色 rectangle，犯困时 height 从 0 合拢到 GAME_HEIGHT * 0.38
    this.eyelidTop = this.add.rectangle(0, 0, GAME_WIDTH, 0, 0x000000, 0.92).setOrigin(0).setDepth(38);
    this.eyelidBottom = this.add.rectangle(0, GAME_HEIGHT, GAME_WIDTH, 0, 0x000000, 0.92).setOrigin(0, 1).setDepth(38);
    // 暗角：Graphics 画一个 circle + cut circle 倒 mask（外圈黑 alpha 0.55，内圈透明）
    this.vignette = this.add.graphics().setDepth(37);
    this.drawVignette(0);

    // === T13 步骤 2：HUD 独立层（depth=40） → 任何时候清晰可读 ===
    this.hudLayer = this.add.container(0, 0).setDepth(40);

    // 标题
    this.hudLayer.add(
      this.add
        .text(GAME_WIDTH / 2, 34, titleLabel, {
          fontFamily: FONT,
          fontSize: '20px',
          color: '#f2f5ff',
          stroke: '#0b0d14',
          strokeThickness: 3,
        })
        .setOrigin(0.5),
    );
    this.hudLayer.add(
      this.add
        .text(GAME_WIDTH / 2, 61, '快速、有节奏地点按；按住 D 不会前进', {
          fontFamily: FONT,
          fontSize: '12px',
          color: '#dce6f5',
          stroke: '#0b0d14',
          strokeThickness: 2,
        })
        .setOrigin(0.5),
    );
    this.hudLayer.add(
      this.add
        .text(GAME_WIDTH / 2, 78, headwindPrepSummary(this.launchData.state, this.variant), {
          fontFamily: FONT,
          fontSize: '10px',
          color: '#ffd76a',
          stroke: '#0b0d14',
          strokeThickness: 2,
        })
        .setOrigin(0.5),
    );

    // 进度条（边框黑色 stroke + 内部 fill）
    const barBg = this.add.rectangle(GAME_WIDTH / 2, 96, 460, 16, 0x0b0d14).setStrokeStyle(2, 0x8fa4c4);
    this.progressFill = this.add.rectangle(GAME_WIDTH / 2 - 228, 96, 0, 10, 0x7ad0ff).setOrigin(0, 0.5);
    this.hudLayer.add([barBg, this.progressFill]);
    this.hudLayer.add(
      this.add
        .text(GAME_WIDTH / 2, 116, '前进进度', {
          fontFamily: FONT,
          fontSize: '10px',
          color: '#dce6f5',
          stroke: '#0b0d14',
          strokeThickness: 2,
        })
        .setOrigin(0.5),
    );

    // 计时/风/节奏/点击 — 深色描边保证任何特效下清晰
    this.timerText = this.add.text(16, 132, '', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffd76a',
      stroke: '#0b0d14',
      strokeThickness: 3,
    }).setOrigin(0, 0.5);
    this.windText = this.add.text(GAME_WIDTH - 16, 132, '', {
      fontFamily: FONT,
      fontSize: '12px',
      color: '#ffb3b3',
      stroke: '#0b0d14',
      strokeThickness: 2,
    }).setOrigin(1, 0.5);
    this.paceText = this.add.text(16, 154, '', {
      fontFamily: FONT,
      fontSize: '11px',
      color: '#dce6f5',
      stroke: '#0b0d14',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    this.tapText = this.add.text(GAME_WIDTH - 16, 154, '', {
      fontFamily: FONT,
      fontSize: '11px',
      color: '#dce6f5',
      stroke: '#0b0d14',
      strokeThickness: 2,
    }).setOrigin(1, 0.5);
    this.hudLayer.add([this.timerText, this.windText, this.paceText, this.tapText]);

    // "›" cursors
    for (let i = 0; i < 3; i++) {
      const cursor = this.add.text(0, -52, '›', { fontFamily: 'monospace', fontSize: '20px', color: '#8fe08a' })
        .setOrigin(0.5)
        .setAlpha(0)
        .setStroke('#0b0d14', 2);
      this.cursors.push(cursor);
      this.player.container.add(cursor);
    }

    // === T13：彻底移除 blur FX，删掉 sleepyLayer + yawnText + yawnBubble + lines ===
    // （原代码约 171 行的相机模糊全部删除，无 postFX.addBlur 调用）

    // Phaser 的 keydown-D 已过滤 repeat；这里仍显式检查原始事件，避免不同键盘插件差异。
    this.input.keyboard?.on('keydown-D', this.handleKey, this);
    this.input.on('pointerdown', this.handlePointer, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard?.off('keydown-D', this.handleKey, this);
      this.input.off('pointerdown', this.handlePointer, this);
    });

    this.updateHud(true);
  }

  /** T13：暗角 Graphics（外圈 circle 填充黑色 alpha，内圈 cut circle 挖空） */
  private drawVignette(alpha: number): void {
    this.vignette.clear();
    if (alpha <= 0.01) return;
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    // 外圈大圆
    this.vignette.fillStyle(0x000000, alpha);
    this.vignette.fillCircle(cx, cy, 460);
    // 内圈挖空（clear）
    this.vignette.fillStyle(0x000000, 0);
    this.vignette.fillCircle(cx, cy, 240);
  }

  update(_time: number, delta: number): void {
    if (!this.running || this.ended) return;
    advanceHeadwind(this.run, this.spec, delta);
    this.updatePace(delta);
    this.updateHud(false);

    const sleepy = isHeadwindSleepyAt(this.spec, this.run.elapsedMs);
    if (sleepy !== this.sleepyVisible) {
      this.sleepyVisible = sleepy;

      // T13 步骤 2：眼皮合拢（上下黑边从 0 → GAME_HEIGHT * 0.38，或反过来）
      const targetH = sleepy ? GAME_HEIGHT * 0.38 : 0;
      this.tweens.add({
        targets: this.eyelidTop,
        height: targetH,
        duration: sleepy ? 150 : 200,
        ease: 'Quad.easeInOut',
      });
      this.tweens.add({
        targets: this.eyelidBottom,
        height: targetH,
        duration: sleepy ? 150 : 200,
        ease: 'Quad.easeInOut',
      });
      // T13 步骤 2：暗角 alpha 0→0.55 或 0.55→0
      const startAlpha = sleepy ? 0 : 0.55;
      const endAlpha = sleepy ? 0.55 : 0;
      this.tweens.add({
        targets: { a: startAlpha },
        props: { a: endAlpha },
        duration: sleepy ? 150 : 200,
        ease: 'Quad.easeInOut',
        onUpdate: (_, state: { a: number }) => this.drawVignette(state.a),
      });

      // Player sprite：犯困时减速 + 轻微摇晃
      this.player.setMoving(!sleepy);
      if (sleepy) {
        audio.playSfx('sleepy');
        this.tweens.add({
          targets: this.player.container,
          angle: { from: -2, to: 2 },
          duration: 400,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      } else {
        this.tweens.killTweensOf(this.player.container);
        this.player.container.angle = 0;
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
      // T13：Player sprite container 压缩回弹（前冲感觉）
      this.player.container.setScale(1.05, 0.97);
      this.tweens.add({ targets: this.player.container, scaleX: 1, scaleY: 1, duration: 90 });
      const cursor = this.cursors[this.run.validTaps % this.cursors.length];
      cursor.setPosition(10, -48).setAlpha(1);
      this.tweens.killTweensOf(cursor);
      this.tweens.add({ targets: cursor, y: -66, alpha: 0, duration: 260 });
    } else {
      // 犯困没力气 — 稍微红一下
      this.player.container.setAlpha(0.65);
      this.time.delayedCall(120, () => this.player.container.setAlpha(1));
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
    // T13：Player sprite container.x 驱动位置（不是 player.x 直接）
    this.player.container.x = Math.round(START_X + ratio * (FINISH_X - START_X));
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

  private finish(pass: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.running = false;
    // T13：旧 blur / sleepyLayer 都删了，这里不需要清理
    // 眼皮 + 暗角恢复
    this.tweens.add({ targets: this.eyelidTop, height: 0, duration: 150 });
    this.tweens.add({ targets: this.eyelidBottom, height: 0, duration: 150 });
    this.tweens.add({
      targets: { a: 0.55 },
      props: { a: 0 },
      duration: 150,
      onUpdate: (_, state: { a: number }) => this.drawVignette(state.a),
    });
    this.player.container.angle = 0;
    this.player.container.setAlpha(1);
    this.tweens.killTweensOf(this.player.container);
    if (!pass) this.cameras.main.shake(280, 0.01);
    this.finishWith(headwindResult(pass, this.variant, this.run.progress));
  }
}
