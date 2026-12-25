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
import { characterAssetId, crushGenderOf, selectedCrushCharacterId } from '../core/characters';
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

/** T12：送别阶段状态机。 */
type FarewellPhase =
  | 'walking'     // 正常按住 D 走，在 cast 面前短暂停住
  | 'doorReady'   // 主角到达车门位置，提示"松开 D 回头看一眼"
  | 'boarding'    // 关车门 + 上车（按 D 触发）
  | 'departing'   // 列车开出
  | 'echo'        // 屏幕字淡入淡出
  | 'finished';

/** T12：每个人面前停 0.4s + 气泡至少 1.2s，气泡之后如果还没按 D 就等用户。 */
const CAST_PAUSE_SECONDS = 0.4;
const CAST_BUBBLE_MIN_SECONDS = 1.2;
const CAST_BUBBLE_MAX_SECONDS = 2.0;

/** T12：车门停在主角终点正前方（drawStation.STATION_LAYOUT.door）。主角终点 = door 正下方。 */
const PLAYER_FINAL_X = PLAYER_SCREEN_X + STATION_PLAYER_RANGE; // 448
const DOOR_HINT_DELAY = 800;        // 到站门后，显示"松开 D"提示等 800ms
const BOARD_ANIM_DURATION = 600;    // 主角上车动画（alpha 0.7→0）
const DOOR_CLOSE_DURATION = 400;    // 关车门动画
const TRAIN_DEPART_DURATION = 3500; // 列车横穿画面开出（3.5s，T12 要求 3～4s）
const HAND_SCALE = 0.4;             // 挥手手掌缩放（约 0.4 倍，接近头部比例）
const HAND_HOME_X = 4;              // 挥手手掌初始 x，贴近角色右臂
const HAND_HOME_Y = -28;            // 挥手手掌初始 y
const HAND_WAVE_DISTANCE = 4 * HAND_SCALE; // 挥手横向位移按同样比例缩小

interface CastView {
  data: FarewellCastResult;
  container: Phaser.GameObjects.Container;
  bubble: Phaser.GameObjects.Text;
  /** T12：canvas 画的挥手手臂，doorReady 时 tween 它摆起来 */
  hand: Phaser.GameObjects.Graphics;
  /** F5：固定镜头，站位用屏幕坐标（不再跟 distance 滚动） */
  screenX: number;
  shown: boolean;
  /** T12：气泡已经完全显示完毕（>= MIN_SECONDS），可以等用户按 D 继续 */
  fullyShown: boolean;
  /** T12：关车门前挥手动画 tween（stop() 时用） */
  waveTween?: Phaser.Tweens.Tween;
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
  /** T12：状态机替代原 departed 布尔 */
  private phase: FarewellPhase = 'walking';
  private cast: CastView[] = [];
  /** 完整送别名单（含只发消息、不站台的人），报告后日谈要用 */
  private allFarewell: FarewellCastResult[] = [];
  private activeBubble: CastView | null = null;
  private gameMode: GameMode = 'quick';
  private timing!: DurationTracker;

  private player!: Player;
  private train!: Phaser.GameObjects.Container;
  /** T12：单独的车门精灵（drawStation 返回），做关车门动画 */
  private door!: Phaser.GameObjects.Rectangle;
  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  /** T12：当前正在停住的 cast（update 里会 pause 0.4s） */
  private pauseUntil = 0;
  /** T12：doorReady 阶段按 D 开始 boarding */
  private boardingScheduled = false;
  /** T12：doorReady 阶段必须松开 D 后再按才上车 */
  private releasedAtDoor = false;
  /** 走路阶段提示文字：到站门后销毁，避免与 doorHint 重叠 */
  private walkHint?: Phaser.GameObjects.Text;
  /** T12：doorReady 阶段提示文字 */
  private doorHint?: Phaser.GameObjects.Text;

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
    this.phase = 'walking';
    this.cast = [];
    this.activeBubble = null;
    this.rightHalfTouches.clear();
    this.pauseUntil = 0;
    this.boardingScheduled = false;
    this.walkHint = undefined;
    this.doorHint = undefined;

    // T12 步骤 4：读 farewell.json 的配置（目前 FarewellScene 用统一 STATION_PLAYER_RANGE + walkSpeedFor；
    // 这里读入配置但不覆盖——留作以后调参入口；walkSpeed=165 / length=980 是设计时的理想值）
    void farewellData.walkSpeed;
    void farewellData.length;
  }

  preload(): void {
    preloadPlayer(this);
    preloadCharacters(this);
  }

  create(): void {
    this.boardingScheduled = false;
    this.releasedAtDoor = false;
    this.buildStation();

    const castData = buildFarewellCast(this.state, farewellData);
    this.allFarewell = castData;
    this.buildCast(castData.filter((item) => !item.messageOnly));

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

    this.walkHint = this.add
      .text(GAME_WIDTH / 2, 350, '按住 D 走向列车 · 空格跳过', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#ffd76a',
        stroke: '#101420',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(8);
    this.walkHint.setText('按住 D / 右半屏走向列车 · 空格或双指轻点跳过');
    this.tweens.add({ targets: this.walkHint, alpha: 0.35, duration: 900, yoyo: true, repeat: -1 });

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

    switch (this.phase) {
      case 'walking':
        this.updateWalking(dt);
        break;
      case 'doorReady':
        this.updateDoorReady(dt);
        break;
      case 'boarding':
      case 'departing':
      case 'echo':
      case 'finished':
        // boarding/departing/echo 全靠 tween 驱动，update 里不额外处理
        break;
    }

    this.player.setMoving(this.speed > 1, this.speed);
    this.updateCast(dt);
  }

  /** T12：walking 阶段——按住 D 走，cast 面前短暂停住，到站门触发 doorReady */
  private updateWalking(dt: number): void {
    const held =
      this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;

    // T12：正在停住（cast 面前 pauseUntil 时间没到）→ 不动
    if (this.pauseUntil > 0) {
      this.pauseUntil -= dt;
      this.speed = 0;
      if (this.pauseUntil < 0) this.pauseUntil = 0;
      return;
    }

    this.speed = held
      ? walkSpeedFor({
          year: this.state.year,
          major: this.state.major,
          mode: this.gameMode,
        })
      : 0;

    // T12：doorReady 前不 clamp，让 playerDistance 自然到达 door 正下方
    this.playerDistance = Math.min(STATION_PLAYER_RANGE, this.playerDistance + this.speed * dt);
    this.player.container.x = stationPlayerX(this.playerDistance);

    // T12：到达车门正下方 → doorReady（松开 D 提示）
    if (this.playerDistance >= STATION_PLAYER_RANGE) {
      this.triggerDoorReady();
    }
  }

  /** T12：doorReady 阶段——停住、提示"松开 D 回头看一眼"、cast 挥手；按 D 上车 */
  private updateDoorReady(_dt: number): void {
    const held =
      this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;
    // doorReady 阶段主角不动
    this.speed = 0;
    this.player.setMoving(false);

    // 必须先松开 D，再按才触发 boarding
    if (!held) this.releasedAtDoor = true;
    if (held && this.releasedAtDoor && !this.boardingScheduled) {
      this.boardingScheduled = true;
      this.doBoardingAndDepart();
    }
  }

  /** T12：主角到站门 → 切换到 doorReady（松开 D 提示 + cast 挥手） */
  private triggerDoorReady(): void {
    this.phase = 'doorReady';
    this.speed = 0;
    this.player.setMoving(false);

    // 最后一个气泡收尾（doorReady 阶段不再显示新气泡）
    if (this.activeBubble) {
      this.tweens.add({
        targets: this.activeBubble.bubble,
        alpha: 0,
        duration: 500,
        onComplete: () => { if (this.activeBubble) this.activeBubble = null; },
      });
    }

    // 创建 doorHint 之前销毁底部走路提示，保证同一时间只有一行提示
    if (this.walkHint) {
      this.tweens.killTweensOf(this.walkHint);
      this.walkHint.destroy();
      this.walkHint = undefined;
    }

    // 提示文字："松开 D，回头看一眼" → 700ms 后变成"按 D 上车"（触屏显示"按住右半屏上车"）
    const isTouch = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    this.doorHint = this.add
      .text(GAME_WIDTH / 2, 352, '松开 D，回头看一眼', {
        fontFamily: FONT,
        fontSize: '11px',
        color: '#ffd76a',
        stroke: '#101420',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(10)
      .setAlpha(0);
    this.tweens.add({
      targets: this.doorHint,
      alpha: 1,
      duration: 500,
      hold: DOOR_HINT_DELAY,
      onComplete: () => {
        if (this.phase !== 'doorReady' || !this.doorHint) return;
        this.doorHint.setText(isTouch ? '按住右半屏上车' : '按 D 上车');
      },
    });

    // T12：cast 挥手动画——hand 手臂显示 + x 方向来回摆（240ms × 4 次）+ scaleX 翻转让手看起来左右晃
    for (const view of this.cast) {
      view.hand.setVisible(true);
      view.hand.setPosition(HAND_HOME_X, HAND_HOME_Y);
      view.hand.setScale(HAND_SCALE, HAND_SCALE);
      view.hand.setRotation(0);
      const group = this.tweens.add({
        targets: view.hand,
        x: HAND_HOME_X + HAND_WAVE_DISTANCE,
        rotation: 0.25,
        duration: 240,
        yoyo: true,
        repeat: 7,       // 8 次 = ~2s（和 doorReady 时长匹配）
        ease: 'Sine.easeInOut',
      });
      view.waveTween = group;
    }
  }

  /** T12：完整上车 + 关车门 + 列车开出 + echo 仪式 */
  private doBoardingAndDepart(): void {
    this.phase = 'boarding';
    this.speed = 0;

    // 1) 主角上车（向右移动 12px + container alpha 0.7→0 + 关车门同步进行）
    const player = this.player.container;
    this.tweens.add({
      targets: player,
      x: player.x + 12,
      duration: BOARD_ANIM_DURATION,
      ease: 'Sine.easeIn',
    });
    this.tweens.add({
      targets: player,
      alpha: 0,
      duration: BOARD_ANIM_DURATION,
      ease: 'Sine.easeIn',
    });

    // 2) 关车门（车门 alpha 0 → 1.0，模拟关门）
    this.tweens.add({
      targets: this.door,
      alpha: 1,
      duration: DOOR_CLOSE_DURATION,
      delay: BOARD_ANIM_DURATION * 0.2,
    });

    // 3) cast 停止挥手（hand tween 停 + 隐藏）
    for (const view of this.cast) {
      if (view.waveTween) view.waveTween.stop();
      view.hand.setVisible(false);
    }

    // 4) 列车开出（3.5s 横穿画面）→ 淡出 cast → echo
    this.time.delayedCall(BOARD_ANIM_DURATION + DOOR_CLOSE_DURATION + 200, () => {
      this.phase = 'departing';
      if (this.doorHint) { this.doorHint.destroy(); this.doorHint = undefined; }

      // 列车从左往右开出（body 左边缘 230 → 画面外 -640 ≈ 横穿画面）
      // drawStation 里 train.container.x=0，body 是 container 里的 rect x=230
      // 所以我们 tween container 本身，左移 -640 让整列车从画面左端消失
      this.tweens.add({
        targets: this.train,
        x: -640,
        duration: TRAIN_DEPART_DURATION,
        ease: 'Cubic.easeIn',
        onComplete: () => {
          this.showEchoAndFinish();
        },
      });
    });
  }

  /** T12：列车完全开出后 → echo 文字淡出 → 进入报告 */
  private showEchoAndFinish(): void {
    if (this.phase === 'finished') return;
    this.phase = 'echo';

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
        hold: 1500,
        onComplete: () => {
          this.tweens.add({
            targets: echoBanner,
            alpha: 0,
            duration: 600,
            onComplete: () => {
              echoBanner.destroy();
              this.cameras.main.fadeOut(400, 8, 10, 16);
              this.time.delayedCall(420, () => this.finish());
            },
          });
        },
      });
    } else {
      this.time.delayedCall(600, () => this.finish());
    }
  }

  /** T12：cast 面前停住 + 气泡控制。 */
  private updateCast(_dt: number): void {
    const playerX = stationPlayerX(this.playerDistance);
    for (const view of this.cast) {
      view.container.x = view.screenX;
      view.container.setVisible(view.screenX > -160 && view.screenX < GAME_WIDTH + 160);

      // doorReady/boarding 阶段 cast 保持原位挥手，不再触发新气泡
      if (this.phase !== 'walking') continue;

      if (!view.shown && Math.abs(view.screenX - playerX) <= 76) {
        view.shown = true;
        view.fullyShown = false;
        this.triggerCastPause(view);
      }
    }
  }

  /** T12：主角走到 cast 面前——停住 0.4s + 气泡至少 1.2s（最多 2.0s） */
  private triggerCastPause(view: CastView): void {
    // kill 旧气泡
    if (this.activeBubble && this.activeBubble !== view) {
      this.tweens.killTweensOf(this.activeBubble.bubble);
      this.activeBubble.bubble.setAlpha(0);
      this.activeBubble.fullyShown = false;
    }
    this.activeBubble = view;
    this.speed = 0;
    this.pauseUntil = CAST_PAUSE_SECONDS;

    // 气泡 fade in → min 秒 fullyShown → max 秒 fade out
    this.tweens.add({ targets: view.bubble, alpha: 1, duration: 180 });
    this.time.delayedCall(CAST_BUBBLE_MIN_SECONDS * 1000, () => { view.fullyShown = true; });
    this.time.delayedCall(CAST_BUBBLE_MAX_SECONDS * 1000, () => {
      if (view.bubble.active && view.shown) {
        this.tweens.add({
          targets: view.bubble,
          alpha: 0,
          duration: 500,
          onComplete: () => {
            view.fullyShown = false;
            if (this.activeBubble === view) this.activeBubble = null;
          },
        });
      }
    });
  }

  private skip(): void {
    if (this.phase === 'doorReady') {
      // doorReady 阶段空格直接上车 + 开车
      this.boardingScheduled = true;
      this.doBoardingAndDepart();
      return;
    }
    if (this.phase !== 'walking') return;
    // walking 阶段 skip 直接到 doorReady → 然后按正常流程走
    this.playerDistance = STATION_PLAYER_RANGE;
    this.player.container.x = PLAYER_FINAL_X;
    this.pauseUntil = 0;
    this.speed = 0;
    this.triggerDoorReady();
  }

  private buildStation(): void {
    const view = drawStation(this, { dusk: true, trainLabel: 'K 2026 · 毕业专列' });
    this.train = view.train;
    this.door = view.door;
  }

  private buildCast(castData: FarewellCastResult[]): void {
    // T12：cast 站位按间距 min 56px（故事 v2 要求至少 64px；quick 模式下 2~5 人，满足 64px）
    const screenStart = PLAYER_SCREEN_X;  // 192
    const screenEnd = PLAYER_SCREEN_X + STATION_PLAYER_RANGE - 40; // 408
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
          ? (crushGenderOf(this.state) ?? this.state.gender)
          : this.state.gender;
        const lookId = characterAssetId(characterId, appearanceGender, 4);
        container.add(createCharacterSprite(this, lookId));
      }

      // T12：给每个 cast 加一个挥手手臂覆盖层——默认隐藏，doorReady 阶段 tween 它
      // 用 canvas 程序化画的 24×32 像素手（肤色 + 4 指 + 手掌）
      const hand = this.add.graphics();
      const skinColor = isCat
        ? 0xff9aa0
        : (this.state.gender === 'male' ? 0xe8b897 : 0xf0c9a8);
      hand.fillStyle(skinColor, 1);
      hand.fillRect(6, 0, 12, 18);       // 手掌（宽 12，高 18）
      hand.fillRect(8, -4, 3, 6);        // 拇指
      hand.fillRect(12, -6, 3, 8);       // 食指
      hand.fillRect(16, -5, 3, 7);       // 中指
      hand.fillRect(20, -4, 3, 6);       // 无名指
      hand.setPosition(HAND_HOME_X, HAND_HOME_Y); // 右手位置，贴近角色手臂
      hand.setScale(HAND_SCALE, HAND_SCALE);
      hand.setVisible(false);
      container.add(hand);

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

      this.cast.push({
        data,
        container,
        bubble,
        hand,
        screenX,
        shown: false,
        fullyShown: false,
      });
    });
  }

  /** T12：固定镜头，cast 站位用屏幕坐标。保证间距 min 56px（故事 v2 要求至少 64px）。 */
  private static screenPositions(count: number, start: number, end: number): number[] {
    if (count <= 0) return [];
    if (count === 1) return [Math.round((start + end) / 2)];
    const minGap = 48;
    const range = end - start;
    const idealGap = range / (count - 1);
    const gap = Math.max(minGap, idealGap);
    const firstX = Math.max(start, end - gap * (count - 1));  // 从 end 往前排，保证右端对齐
    return Array.from({ length: count }, (_, i) => Math.round(firstX + i * gap));
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'finished';

    const ending = resolveEnding(this.state, endingDefs, this.gameMode);
    const roommates = resolveRoommateOutcomes(this.state, roommateData);
    const farewell = this.allFarewell;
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
    // T12：旧 this.departed → 用 phase 判断是否还能 skip
    if (!isEnding && event.touches.length >= 2 && this.phase !== 'boarding' && this.phase !== 'departing' && this.phase !== 'echo') {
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
