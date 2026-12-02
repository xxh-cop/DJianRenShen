import Phaser from 'phaser';
import { bus, BUS } from '../bus';
import { GAME_WIDTH, PLAYER_SCREEN_X } from '../config';
import { computeAppearance } from '../core/appearance';
import { resolveEnding } from '../core/endings';
import { buildFarewellCast } from '../core/farewell';
import type { FarewellCastResult } from '../core/farewell';
import { resolveRoommateOutcomes } from '../core/roommates';
import { cloneState } from '../core/state';
import type { GameState } from '../core/types';
import { Player } from '../game/Player';
import { preloadPlayer } from '../game/playerAssets';
import { setCleared } from '../game/save';
import {
  appearanceData,
  endingDefs,
  farewellData,
  roommateData,
} from '../game/loadStory';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const FEET_Y = 330;
const LEFT_FEET_Y = 334;
const RIGHT_FEET_Y = 318;

interface CastView {
  data: FarewellCastResult;
  container: Phaser.GameObjects.Container;
  bubble: Phaser.GameObjects.Text;
  worldX: number;
  shown: boolean;
}

export interface FarewellBootData {
  state: GameState;
  durationSeconds: number;
}

/**
 * 送别长廊：最后一次按住 D 走向列车。
 * 关系达标的人站在站台两侧各说一句话；列车开动后淡出并交给结局报告。
 */
export class FarewellScene extends Phaser.Scene {
  private state!: GameState;
  private elapsed = 0;
  private distance = 0;
  private speed = 0;
  private finished = false;
  private departed = false;
  private cast: CastView[] = [];

  private player!: Player;
  private train!: Phaser.GameObjects.Container;
  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  constructor() {
    super('FarewellScene');
  }

  init(data: FarewellBootData): void {
    this.state = data.state;
    this.elapsed = data.durationSeconds ?? 0;
    this.distance = 0;
    this.speed = 0;
    this.finished = false;
    this.departed = false;
    this.cast = [];
  }

  preload(): void {
    preloadPlayer(this);
  }

  create(): void {
    this.buildStation();

    const castData = buildFarewellCast(this.state, farewellData);
    this.buildCast(castData);

    this.player = new Player(this, PLAYER_SCREEN_X, FEET_Y);
    this.player.apply(computeAppearance(this.state, appearanceData));
    this.player.setFacing(1);

    this.add
      .text(GAME_WIDTH / 2, 26, '站台 · 毕业', {
        fontFamily: FONT,
        fontSize: '13px',
        color: '#ffd76a',
        letterSpacing: 6,
      })
      .setOrigin(0.5)
      .setDepth(8);

    const hint = this.add
      .text(GAME_WIDTH / 2, 350, '按住 D 走向列车 · 空格跳过', {
        fontFamily: FONT,
        fontSize: '10px',
        color: '#8a93a8',
      })
      .setOrigin(0.5)
      .setDepth(8);
    this.tweens.add({ targets: hint, alpha: 0.35, duration: 900, yoyo: true, repeat: -1 });

    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('键盘输入插件未启用');
    this.forwardKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this.spaceKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    this.input.on('pointerdown', () => this.skip());
    this.bindTouchInput();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.removeTouchInput());

    bus.emit(BUS.UI_SCREEN, { screen: 'farewell' });

    // 医学大五彩蛋：临床医学本科五年制，最后屏幕显示「大五，启动！」
    if (this.state.flags.includes('med_fifth_year')) {
      this.time.delayedCall(600, () => {
        const banner = this.add
          .text(GAME_WIDTH / 2, 170, '大五，启动！', {
            fontFamily: FONT,
            fontSize: '28px',
            color: '#ffd76a',
            stroke: '#101420',
            strokeThickness: 6,
            letterSpacing: 4,
          })
          .setOrigin(0.5)
          .setDepth(10)
          .setAlpha(0);
        this.tweens.add({
          targets: banner,
          alpha: 1,
          duration: 700,
          hold: 1500,
          onComplete: () => {
            this.tweens.add({ targets: banner, alpha: 0, duration: 800, onComplete: () => banner.destroy() });
          },
        });
      });
    }
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.elapsed += dt;

    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.skip();
    }

    if (!this.departed) {
      const held =
        this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;
      const target = held ? farewellData.walkSpeed : 0;
      this.speed = target;
      this.distance = Math.min(farewellData.length, this.distance + this.speed * dt);
      if (this.distance >= farewellData.length) this.startDeparture();
    }

    this.player.setMoving(this.speed > 1);
    this.updateCast();
  }

  private buildStation(): void {
    this.cameras.main.setBackgroundColor('#10141f');

    // 黄昏天空
    this.add.rectangle(0, 0, GAME_WIDTH, 190, 0x2b3350).setOrigin(0);
    this.add.rectangle(0, 120, GAME_WIDTH, 90, 0x4a3f55).setOrigin(0);
    this.add.rectangle(0, 196, GAME_WIDTH, 46, 0x8a5a55).setOrigin(0).setAlpha(0.55);

    // 站台顶棚与立柱
    this.add.rectangle(0, 52, GAME_WIDTH, 12, 0x1b2233).setOrigin(0);
    for (const x of [40, 200, 360, 520]) {
      this.add.rectangle(x, 64, 10, 250, 0x232a3c).setOrigin(0);
      this.add.rectangle(x - 4, 64, 18, 6, 0x3a4460).setOrigin(0);
    }
    this.add.rectangle(0, 58, GAME_WIDTH, 3, 0x3a4460).setOrigin(0);

    // 站台地面与铁轨
    this.add.rectangle(0, 308, GAME_WIDTH, 34, 0x3b3b46).setOrigin(0);
    this.add.rectangle(0, 308, GAME_WIDTH, 4, 0x55536a).setOrigin(0);
    this.add.rectangle(0, 342, GAME_WIDTH, 18, 0x22222c).setOrigin(0);
    for (let x = 0; x < GAME_WIDTH; x += 28) {
      this.add.rectangle(x + 6, 342, 14, 4, 0x4a4a55).setOrigin(0);
    }

    // 停在右侧的列车（出发时整体向右滑出）
    this.train = this.add.container(0, 0).setDepth(2);
    const body = this.add.rectangle(548, 206, 620, 132, 0x2f3b57).setOrigin(0);
    const stripe = this.add.rectangle(548, 250, 620, 16, 0x4d7bd1).setOrigin(0);
    const roof = this.add.rectangle(548, 200, 620, 10, 0x1f2740).setOrigin(0);
    this.train.add([body, stripe, roof]);
    for (let i = 0; i < 5; i++) {
      const window = this.add.rectangle(576 + i * 116, 222, 82, 20, 0xf0d79a).setOrigin(0);
      window.setAlpha(0.85);
      this.train.add(window);
    }
    this.train.add(
      this.add
        .text(612, 300, 'K 2026 · 毕业专列', {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#cfd6e6',
        })
        .setOrigin(0, 0.5),
    );
  }

  private buildCast(castData: FarewellCastResult[]): void {
    const start = 300;
    const end = farewellData.length - 40;
    const step = castData.length > 1 ? (end - start) / (castData.length - 1) : 0;

    castData.forEach((data, index) => {
      const worldX = start + index * step;
      const feetY = data.side === 'left' ? LEFT_FEET_Y : RIGHT_FEET_Y;
      const container = this.add.container(worldX, feetY).setDepth(data.side === 'left' ? 6 : 3);
      const isCat = data.id === 'cat';
      const tint = data.side === 'left' ? 0x39405a : 0x2e3448;

      if (isCat) {
        container.add(this.add.ellipse(0, -10, 16, 16, tint));
        container.add(this.add.circle(6, -20, 5, tint));
        container.add(this.add.rectangle(-4, -5, 3, 8, tint));
        container.add(this.add.rectangle(4, -5, 3, 8, tint));
      } else {
        container.add(this.add.rectangle(0, -22, 18, 30, tint).setOrigin(0.5, 0.5));
        container.add(this.add.circle(0, -46, 8, tint));
        container.add(this.add.rectangle(-5, -12, 5, 14, tint).setOrigin(0.5, 0.5));
        container.add(this.add.rectangle(5, -12, 5, 14, tint).setOrigin(0.5, 0.5));
      }

      const name = this.add
        .text(0, isCat ? -34 : -62, data.name, {
          fontFamily: FONT,
          fontSize: '10px',
          color: '#dfe5f2',
          stroke: '#101420',
          strokeThickness: 3,
        })
        .setOrigin(0.5);
      container.add(name);

      const bubble = this.add
        .text(0, isCat ? -48 : -78, data.line, {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#ffffff',
          backgroundColor: '#252533',
          stroke: '#000000',
          strokeThickness: 3,
          padding: { x: 6, y: 3 },
          align: 'center',
          wordWrap: { width: 200 },
        })
        .setOrigin(0.5, 1)
        .setAlpha(0);
      container.add(bubble);

      this.tweens.add({
        targets: container,
        y: feetY - 2,
        duration: 1200 + index * 90,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });

      this.cast.push({ data, container, bubble, worldX, shown: false });
    });
  }

  private updateCast(): void {
    for (const view of this.cast) {
      const x = view.worldX - this.distance + PLAYER_SCREEN_X;
      view.container.x = Math.round(x);
      view.container.setVisible(x > -160 && x < GAME_WIDTH + 160);

      if (!view.shown && Math.abs(x - PLAYER_SCREEN_X) <= 76) {
        view.shown = true;
        this.tweens.add({ targets: view.bubble, alpha: 1, duration: 180 });
        this.time.delayedCall(2800, () => {
          if (view.bubble.active) {
            this.tweens.add({ targets: view.bubble, alpha: 0, duration: 500 });
          }
        });
      }
    }
  }

  private skip(): void {
    if (this.departed) return;
    this.distance = farewellData.length;
    this.speed = 0;
    this.startDeparture();
  }

  private startDeparture(): void {
    if (this.departed) return;
    this.departed = true;
    this.speed = 0;
    this.player.setMoving(false);

    // 列车开动，站台上的人逐渐模糊
    this.tweens.add({
      targets: this.train,
      x: 900,
      duration: 1900,
      ease: 'Cubic.easeIn',
      onComplete: () => this.finish(),
    });
    this.cameras.main.fadeOut(1100, 8, 10, 16);
    // 兜底：即使补间被中断也要进入报告
    this.time.delayedCall(2600, () => this.finish());
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;

    const ending = resolveEnding(this.state, endingDefs);
    const roommates = resolveRoommateOutcomes(this.state, roommateData);
    const farewell = this.cast.map((view) => view.data);
    const durationSeconds = Math.round(this.elapsed);

    console.log(`[farewell] ${ending.id} 送别 ${farewell.length} 人`);

    // 通关标记：二周目前世记忆用
    setCleared(ending.id);

    bus.emit(BUS.GAME_ENDED, {
      ending,
      state: cloneState(this.state),
      roommates,
      farewell,
      durationSeconds,
    });
  }

  private readonly handleTouch = (event: TouchEvent): void => {
    event.preventDefault();
    const isEnding = event.type === 'touchend' || event.type === 'touchcancel';
    for (const touch of Array.from(event.changedTouches)) {
      if (isEnding) {
        this.rightHalfTouches.delete(touch.identifier);
      } else if (touch.clientX >= window.innerWidth / 2) {
        this.rightHalfTouches.add(touch.identifier);
      } else {
        this.rightHalfTouches.delete(touch.identifier);
      }
    }
  };

  private readonly clearTouches = (): void => {
    this.rightHalfTouches.clear();
  };

  private bindTouchInput(): void {
    window.addEventListener('touchstart', this.handleTouch, { passive: false });
    window.addEventListener('touchmove', this.handleTouch, { passive: false });
    window.addEventListener('touchend', this.handleTouch, { passive: false });
    window.addEventListener('touchcancel', this.handleTouch, { passive: false });
    window.addEventListener('blur', this.clearTouches);
  }

  private removeTouchInput(): void {
    window.removeEventListener('touchstart', this.handleTouch);
    window.removeEventListener('touchmove', this.handleTouch);
    window.removeEventListener('touchend', this.handleTouch);
    window.removeEventListener('touchcancel', this.handleTouch);
    window.removeEventListener('blur', this.clearTouches);
    this.clearTouches();
  }
}
