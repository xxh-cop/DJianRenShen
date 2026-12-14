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
import { stationPlayerX, STATION_PLAYER_RANGE } from '../core/stageShot';
import { walkSpeedFor } from '../core/walkFeel';
import { Player } from '../game/Player';
import { preloadPlayer } from '../game/playerAssets';
import { createCharacterSprite } from '../game/characters/NpcView';
import { preloadCharacters } from '../game/characters/characterAssets';
import { Cat } from '../game/characters/Cat';
import { characterAssetId, crushStyleGender, selectedCrushCharacterId } from '../core/characters';
import { normalizeGameMode } from '../core/mode';
import type { GameMode } from '../core/mode';
import { DurationTracker, emptyDurationSummary } from '../core/duration';
import type { DurationSummary } from '../core/duration';
import { drawStation } from '../game/stationView';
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
  /** F5：固定镜头，站位用屏幕坐标（不再跟 distance 滚动） */
  screenX: number;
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
  /** F5：固定镜头，主角在站台上的屏幕移动量（0→STATION_PLAYER_RANGE=256px） */
  private playerDistance = 0;
  private speed = 0;
  private finished = false;
  private departed = false;
  private cast: CastView[] = [];
  private activeBubble: CastView | null = null;
  private gameMode: GameMode = 'full';
  private timing!: DurationTracker;

  private player!: Player;
  private train!: Phaser.GameObjects.Container;
  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  constructor() {
    super('FarewellScene');
  }

  init(data: FarewellBootData & { gameMode?: GameMode; timing?: DurationSummary }): void {
    this.state = data.state;
    this.elapsed = data.durationSeconds ?? 0;
    this.gameMode = normalizeGameMode(data.gameMode ?? data.state.mode);
    this.timing = DurationTracker.fromSummary(
      data.timing ?? emptyDurationSummary(this.gameMode, data.durationSeconds),
    );
    this.timing.setSpan({ category: 'farewell' });
    this.timing.start();
    this.playerDistance = 0;
    this.speed = 0;
    this.finished = false;
    this.departed = false;
    this.cast = [];
    this.activeBubble = null;
    this.rightHalfTouches.clear();
  }

  preload(): void {
    preloadPlayer(this);
    preloadCharacters(this);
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
    hint.setText('按住 D / 右半屏走向列车 · 空格或双指轻点跳过');
    this.tweens.add({ targets: hint, alpha: 0.35, duration: 900, yoyo: true, repeat: -1 });

    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('键盘输入插件未启用');
    this.forwardKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this.spaceKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    // 鼠标 / 点击跳过；触屏的 pointerdown 与“右半屏按住前进”冲突，
    // 触屏改用双指轻点跳过（见 handleTouch）。
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const native = pointer.event as MouseEvent | TouchEvent;
      const isTouch = 'touches' in native || pointer.wasTouch;
      if (!isTouch) this.skip();
    });
    this.bindTouchInput();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.removeTouchInput();
      this.cleanupTiming();
    });

    bus.emit(BUS.UI_SCREEN, { screen: 'farewell' });
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('focus', this.handleWindowFocus);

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
      // F5：用 walkSpeedFor 统一行走速度（和 RoadScene 同一套参数）
      this.speed = held
        ? walkSpeedFor({
            year: this.state.year,
            major: this.state.major,
            mode: this.gameMode,
          })
        : 0;
      this.playerDistance = Math.min(STATION_PLAYER_RANGE, this.playerDistance + this.speed * dt);
      // F5：主角屏幕坐标由 stationPlayerX 统一规则得出
      this.player.container.x = stationPlayerX(this.playerDistance);
      if (this.playerDistance >= STATION_PLAYER_RANGE) this.startDeparture();
    }

    this.player.setMoving(this.speed > 1, this.speed);
    this.updateCast();
  }

  private buildStation(): void {
    this.train = drawStation(this, { dusk: true, trainLabel: 'K 2026 · 毕业专列' }).train;
  }

  private buildCast(castData: FarewellCastResult[]): void {
    // F5：固定镜头 → 站位直接用屏幕坐标，不再是 worldX - distance + PLAYER_SCREEN_X。
    // 人等分站台上 [PLAYER_SCREEN_X+32, STATION_END_X-32] 之间。
    const screenStart = PLAYER_SCREEN_X + 32;  // 224
    const screenEnd = PLAYER_SCREEN_X + STATION_PLAYER_RANGE - 32; // 416
    const positions = FarewellScene.screenPositions(castData.length, screenStart, screenEnd);

    castData.forEach((data, index) => {
      const screenX = positions[index] ?? screenStart;
      const feetY = data.side === 'left' ? LEFT_FEET_Y : RIGHT_FEET_Y;
      // F6：送别 cast depth 和 Player 同公式（Player=307+y+1，这里=309+y，差 1 保证 cast 略前）
      const container = this.add.container(screenX, feetY).setDepth(309 + feetY);
      const isCat = data.id === 'cat';
      const isParents = data.id === 'parents';

      if (isCat) {
        const cat = new Cat(this, 0, 0, false);
        container.add(cat.sprite);
      } else if (isParents) {
        const father = createCharacterSprite(this, characterAssetId('father', this.state.gender, 4));
        const mother = createCharacterSprite(this, characterAssetId('mother', this.state.gender, 4));
        father.setPosition(-15, 0);
        mother.setPosition(15, 0);
        container.add([father, mother]);
      } else {
        const characterId = data.id === 'crush'
          ? selectedCrushCharacterId(this.state.flags) ?? 'crush_a'
          : data.id === 'first_gen' ? 'father' : data.id;
        const appearanceGender = characterId.startsWith('crush_')
          ? (crushStyleGender(this.state.flags) ?? this.state.gender)
          : this.state.gender;
        const lookId = characterAssetId(characterId, appearanceGender, 4);
        container.add(createCharacterSprite(this, lookId));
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
        .text(0, isCat ? -48 : -78, data.line ?? data.absentMessage ?? '', {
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

      this.cast.push({ data, container, bubble, screenX, shown: false });
    });
  }

  /** F5：固定镜头，cast 站位用屏幕坐标直接等分。 */
  private static screenPositions(count: number, start: number, end: number): number[] {
    if (count <= 0) return [];
    if (count === 1) return [Math.round((start + end) / 2)];
    const step = (end - start) / (count - 1);
    return Array.from({ length: count }, (_, i) => Math.round(start + i * step));
  }

  private updateCast(): void {
    // F5：固定镜头 cast 不滚动，用 screenX 直接判定主角是否走到面前
    const playerX = stationPlayerX(this.playerDistance);
    for (const view of this.cast) {
      view.container.x = view.screenX;
      view.container.setVisible(view.screenX > -160 && view.screenX < GAME_WIDTH + 160);

      if (!view.shown && Math.abs(view.screenX - playerX) <= 76) {
        view.shown = true;
        if (this.activeBubble && this.activeBubble !== view) {
          this.tweens.killTweensOf(this.activeBubble.bubble);
          this.activeBubble.bubble.setAlpha(0);
        }
        this.activeBubble = view;
        this.tweens.add({ targets: view.bubble, alpha: 1, duration: 180 });
        this.time.delayedCall(2800, () => {
          if (view.bubble.active) {
            this.tweens.add({
              targets: view.bubble,
              alpha: 0,
              duration: 500,
              onComplete: () => {
                if (this.activeBubble === view) this.activeBubble = null;
              },
            });
          }
        });
      }
    }
  }

  private skip(): void {
    if (this.departed) return;
    this.playerDistance = STATION_PLAYER_RANGE;
    this.speed = 0;
    this.startDeparture();
  }

  private startDeparture(): void {
    if (this.departed) return;
    this.departed = true;
    this.speed = 0;
    this.player.setMoving(false);
    // 离开阶段不再保留送别气泡。
    for (const view of this.cast) {
      this.tweens.killTweensOf(view.bubble);
      view.bubble.setAlpha(0);
    }
    this.activeBubble = null;

    // C6-5：首尾呼应 echo 文案（和 opening.json intro_train_station 共享同一句）
    const echo = (farewellData as any).echo as string | undefined;
    if (echo) {
      const echoBanner = this.add
        .text(GAME_WIDTH / 2, 190, echo, {
          fontFamily: FONT,
          fontSize: '16px',
          color: '#ffd76a',
          letterSpacing: 3,
        })
        .setOrigin(0.5)
        .setDepth(10)
        .setAlpha(0);
      this.tweens.add({
        targets: echoBanner,
        alpha: 1,
        duration: 700,
        hold: 1200,
        onComplete: () => {
          this.tweens.add({ targets: echoBanner, alpha: 0, duration: 600, onComplete: () => echoBanner.destroy() });
        },
      });
    }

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
    const durationSeconds = this.timing.totalSeconds;

    console.log(`[farewell] ${ending.id} 送别 ${farewell.length} 人`);

    // 通关标记：二周目前世记忆用
    setCleared(ending.id);

    bus.emit(BUS.GAME_ENDED, {
      ending,
      state: cloneState(this.state),
      roommates,
      farewell,
      durationSeconds,
      gameMode: this.gameMode,
      timing: this.timing.snapshot(),
    });
  }

  /** 画布在窗口中可能居中并留黑边，半屏必须按画布实际矩形计算。 */
  private screenMidpoint(): number {
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    return rect.left + rect.width / 2;
  }

  private readonly handleTouch = (event: TouchEvent): void => {
    event.preventDefault();
    const isEnding = event.type === 'touchend' || event.type === 'touchcancel';
    if (!isEnding && event.touches.length >= 2 && !this.departed) {
      this.skip();
      return;
    }
    const midpoint = this.screenMidpoint();
    for (const touch of Array.from(event.changedTouches)) {
      if (isEnding) {
        this.rightHalfTouches.delete(touch.identifier);
      } else if (touch.clientX >= midpoint) {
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

  private readonly handleVisibility = (): void => {
    if (document.hidden) this.timing.setActive(false, 'hidden');
    else if (!this.finished) this.timing.setActive(true);
  };

  private readonly handleWindowBlur = (): void => {
    if (!document.hidden) {
      this.timing.setActive(false, 'inactive');
      this.clearTouches();
    }
  };

  private readonly handleWindowFocus = (): void => {
    if (!document.hidden && !this.finished) this.timing.setActive(true);
  };

  private readonly cleanupTiming = (): void => {
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('focus', this.handleWindowFocus);
    if (!this.finished) this.timing.pause('inactive');
  };
}
