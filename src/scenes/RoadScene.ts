import Phaser from 'phaser';
import { bus, BUS } from '../bus';
import type {
  EventChoicePayload,
  EventEndPayload,
  MinigameEndPayload,
  SetupConfirmPayload,
} from '../bus';
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  PARALLAX,
  PLAYER_SCREEN_X,
  WALK_ACCELERATION,
  WALK_DECELERATION,
  WALK_SPEED,
  YEAR_SPEED,
} from '../config';
import { computeAppearance } from '../core/appearance';
import type { Appearance } from '../core/appearance';
import { apply } from '../core/effects';
import { isMinigameId, minigameDef } from '../core/minigames';
import { RNG } from '../core/rng';
import { scheduleScene } from '../core/scheduler';
import type { ScheduledEvent } from '../core/scheduler';
import { createSetupState } from '../core/setup';
import { cloneState, createState } from '../core/state';
import { nextSceneRef, resolveTimeline, sceneStart } from '../core/timeline';
import type { TimelineData } from '../core/timeline';
import type { Change, GameEvent, GameState } from '../core/types';
import {
  appearanceData,
  bubbleData,
  eventPool,
  majorDefs,
  sceneDefs,
  timelineData,
  traitDefs,
} from '../game/loadStory';
import { Spawner } from '../game/Spawner';
import { Player } from '../game/Player';
import { preloadPlayer } from '../game/playerAssets';
import { Transition } from '../game/Transition';
import { clearSave, getCleared, saveGame } from '../game/save';
import type { SaveData } from '../game/save';

const PLAYER_FEET_Y = 330;
const SKY_TEXTURE = 'road-sky';
const DISTANT_TEXTURE = 'road-distant';
const GROUND_TEXTURE = 'road-ground';
const MARKER_FIXED_COLOR = 0xff7a59;
const MARKER_RANDOM_COLOR = 0x59c3ff;
/** 距离事件点这么近时直接吸附并触发，避免停在事件点前一小段 */
const EVENT_SNAP_DISTANCE = 1.5;
const YEAR_LABEL = ['大一', '大二', '大三', '大四'];
const TERM_LABEL: Record<string, string> = {
  autumn: '上',
  winter: '寒假',
  spring: '下',
  summer: '暑假',
};
/** 小游戏 id → Phaser 场景 key */
const MINIGAME_SCENES: Record<string, string> = {
  course_grab: 'CourseGrab',
  headwind: 'Headwind',
  headwind_exam: 'Headwind',
  hr_six: 'HrSixSeconds',
  interview: 'Interview',
};

interface Marker {
  at: number;
  view: Phaser.GameObjects.Container;
}

/** 核心行走场景：角色固定在屏幕上，distance 驱动整个世界向前。 */
export class RoadScene extends Phaser.Scene {
  private distance = 0;
  private speed = 0;
  private aPressCount = 0;
  /** 本局有效时长（秒），用于结局报告与试玩码 */
  private elapsed = 0;

  private state!: GameState;
  private timeline: TimelineData = timelineData;
  private bootData: { setup?: SetupConfirmPayload; save?: SaveData } = {};
  private eventsById = new Map<string, GameEvent>();

  private segmentIndex = 0;
  private sceneIndex = 0;
  private sceneEnd = 0;
  private scheduled: ScheduledEvent[] = [];
  private nextIndex = 0;
  private waiting = false;
  private finished = false;
  private currentEventId = '';
  private pendingMinigameEventId = '';

  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private aKey!: Phaser.Input.Keyboard.Key;
  private leftKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  private sky!: Phaser.GameObjects.TileSprite;
  private distant!: Phaser.GameObjects.TileSprite;
  private ground!: Phaser.GameObjects.TileSprite;
  private player!: Player;
  private appearance!: Appearance;
  private debugKeys: Phaser.Input.Keyboard.Key[] = [];
  private debugText!: Phaser.GameObjects.Text;
  private rewindText!: Phaser.GameObjects.Text;
  private rewindTween?: Phaser.Tweens.Tween;
  private turnTimer?: Phaser.Time.TimerEvent;
  private markers: Marker[] = [];
  private transition!: Transition;
  private spawner!: Spawner;
  private spaceKey!: Phaser.Input.Keyboard.Key;

  constructor() {
    super('RoadScene');
  }

  init(data: { setup?: SetupConfirmPayload; save?: SaveData }): void {
    this.bootData = data ?? {};
    this.elapsed = 0;
  }

  preload(): void {
    preloadPlayer(this);
  }

  create(): void {
    this.createPlaceholderTextures();

    this.sky = this.add
      .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, SKY_TEXTURE)
      .setOrigin(0);
    this.distant = this.add
      .tileSprite(0, 140, GAME_WIDTH, 130, DISTANT_TEXTURE)
      .setOrigin(0);
    this.ground = this.add
      .tileSprite(0, 270, GAME_WIDTH, 90, GROUND_TEXTURE)
      .setOrigin(0);

    this.player = new Player(this, PLAYER_SCREEN_X, PLAYER_FEET_Y);

    this.rewindText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2, '时间不能倒流', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '24px',
        color: '#ffffff',
        stroke: '#252533',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setAlpha(0)
      .setDepth(10);

    this.debugText = this.add
      .text(8, 58, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
        backgroundColor: '#252533',
        padding: { x: 6, y: 4 },
      })
      .setDepth(10);

    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('键盘输入插件未启用');
    }
    this.forwardKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this.aKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.leftKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT);
    this.spaceKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.transition = new Transition(this);

    if (import.meta.env.DEV) {
      const codes = [
        Phaser.Input.Keyboard.KeyCodes.Z,
        Phaser.Input.Keyboard.KeyCodes.X,
        Phaser.Input.Keyboard.KeyCodes.C,
        Phaser.Input.Keyboard.KeyCodes.V,
        Phaser.Input.Keyboard.KeyCodes.B,
        Phaser.Input.Keyboard.KeyCodes.N,
        Phaser.Input.Keyboard.KeyCodes.ONE,
        Phaser.Input.Keyboard.KeyCodes.TWO,
        Phaser.Input.Keyboard.KeyCodes.THREE,
        Phaser.Input.Keyboard.KeyCodes.FOUR,
        Phaser.Input.Keyboard.KeyCodes.FIVE,
      ];
      this.debugKeys = codes.map((code) => keyboard.addKey(code));
    }

    this.bindTouchInput();
    bus.on(BUS.EVENT_END, this.handleEventEnd);
    bus.on(BUS.EVENT_CHOICE, this.handleChoice);
    bus.on(BUS.MINIGAME_END, this.handleMinigameEnd);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);

    for (const event of eventPool) {
      this.eventsById.set(event.id, event);
    }

    const save = this.bootData.save;
    if (save) {
      // 继续游戏：恢复状态与进度，当前场景之后的事件重新排布
      this.state = save.state;
      this.distance = save.state.distance;
      this.elapsed = save.elapsed ?? 0;
      this.timeline = resolveTimeline(timelineData, this.state);
      this.enterScene(save.segmentIndex, save.sceneIndex);
      this.applyRestoreFilter();
    } else if (this.bootData.setup) {
      const setup = this.bootData.setup;
      const major = majorDefs.find((item) => item.id === setup.majorId) ?? majorDefs[0];
      const trait = traitDefs.find((item) => item.id === setup.traitId) ?? traitDefs[0];
      this.state = createSetupState({
        major,
        trait,
        gender: setup.gender,
        name: setup.name,
        seed: setup.seed,
      });
      // 二周目检测：之前通过任意结局 → 标记 newGamePlus
      this.state.newGamePlus = getCleared() !== null;
      this.timeline = resolveTimeline(timelineData, this.state);
      this.enterScene(0, 0);
    } else {
      // 直接进入场景时的兜底
      this.state = createState('computer', '', '', '', Date.now() >>> 0);
      this.state.newGamePlus = getCleared() !== null;
      this.timeline = resolveTimeline(timelineData, this.state);
      this.enterScene(0, 0);
    }

    this.spawner = new Spawner(
      this,
      new RNG((this.state.seed ^ 0xbabbb1e) >>> 0),
      bubbleData,
      {
        distance: () => this.distance,
        state: () => this.state,
        scheduled: () => this.scheduled,
        nextIndex: () => this.nextIndex,
        busy: () => this.waiting || this.transition.isActive || this.finished,
      },
    );
    this.spawner.enterScene(sceneStart(this.timeline, this.segmentIndex, this.sceneIndex));

    this.refreshAppearance();
    this.emitStateChanged([]);
    this.updateDebugText();
    bus.emit(BUS.UI_SCREEN, { screen: 'game' });

    // 调试：URL 带 ?minigame=course_grab 时直接启动对应小游戏，方便单独验收
    if (import.meta.env.DEV) {
      const auto = new URLSearchParams(window.location.search).get('minigame');
      if (auto && isMinigameId(auto)) {
        this.time.delayedCall(500, () => this.launchMinigame(auto, true));
      }
    }
  }

  /** 根据状态重算外观；变化时 Player 会闪一下 */
  private refreshAppearance(): void {
    this.appearance = computeAppearance(this.state, appearanceData);
    this.player.apply(this.appearance);
  }

  update(_time: number, delta: number): void {
    // 限制异常长帧，避免切回页面时角色瞬移。
    const dt = Math.min(delta, 50) / 1000;
    this.elapsed += dt;

    if (Phaser.Input.Keyboard.JustDown(this.aKey) || Phaser.Input.Keyboard.JustDown(this.leftKey)) {
      this.playRewindEasterEgg();
    }
    this.handleDebugKeys();

    if (this.transition.isActive && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.transition.skip();
    }

    const upcoming = this.scheduled[this.nextIndex];
    const isForwardHeld =
      this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;

    // 学年越高走得越快；心态低时再乘一个减速；医学专业临床医学 5 年制梗 → 加速 20% 控制时长
    const yearMul = YEAR_SPEED[this.state.year] ?? 1;
    const majorMul = this.state.major === 'medicine' ? 1.2 : 1;
    const baseSpeed = WALK_SPEED * yearMul * majorMul * (this.appearance?.speedMul ?? 1);
    let targetSpeed =
      isForwardHeld && !this.waiting && !this.finished && !this.transition.isActive
        ? baseSpeed
        : 0;

    // 接近事件点时提前刹停，避免冲过头。
    // 注意不要留额外余量：否则速度归零后可能停在事件点前一小段，永远走不到。
    if (targetSpeed > 0 && upcoming) {
      const remaining = upcoming.at - this.distance;
      const brakeDistance = (this.speed * this.speed) / (2 * WALK_DECELERATION);
      if (remaining <= brakeDistance) {
        targetSpeed = 0;
      }
    }

    const rate = targetSpeed > this.speed ? WALK_ACCELERATION : WALK_DECELERATION;
    if (this.speed < targetSpeed) {
      this.speed = Math.min(targetSpeed, this.speed + rate * dt);
    } else if (this.speed > targetSpeed) {
      this.speed = Math.max(targetSpeed, this.speed - rate * dt);
    }

    this.distance += this.speed * dt;

    if (
      upcoming &&
      !this.waiting &&
      !this.finished &&
      this.distance >= upcoming.at - EVENT_SNAP_DISTANCE
    ) {
      this.distance = upcoming.at;
      this.speed = 0;
      this.triggerEvent(this.nextIndex);
    }

    if (!this.waiting && !this.finished && !this.transition.isActive && this.distance >= this.sceneEnd) {
      const next = nextSceneRef(this.timeline, this.segmentIndex, this.sceneIndex);
      if (next) {
        const prevYear = this.state.year;
        const prevTerm = this.state.term;
        this.distance = this.sceneEnd;
        // 跨学期时按最新标记重新解析分支场景（例如秋招面试是否拿到 HR 通过）
        if (next.segmentIndex !== this.segmentIndex) {
          this.timeline = resolveTimeline(timelineData, this.state);
        }
        this.enterScene(next.segmentIndex, next.sceneIndex);
        this.playSceneTransition(prevYear, prevTerm);
      } else {
        this.distance = this.sceneEnd;
        this.speed = 0;
        this.finished = true;
        bus.emit(BUS.TIMELINE_END, { distance: this.distance });
        console.log('[timeline:end] 已走完当前时间轴');
        this.finishGame();
      }
    }

    this.sky.tilePositionX = Math.round(this.distance * PARALLAX.sky);
    this.distant.tilePositionX = Math.round(this.distance * PARALLAX.distant);
    this.ground.tilePositionX = Math.round(this.distance * PARALLAX.ground);

    this.player.setMoving(this.speed > 1);

    this.updateMarkers();
    this.spawner?.update(delta);
    this.updateDebugText();
  }

  /** 进入某个场景：重新调度事件、摆放方块、切换背景色 */
  private enterScene(segmentIndex: number, sceneIndex: number): void {
    const segment = this.timeline.segments[segmentIndex];
    if (!segment) return;
    const scene = segment.scenes[sceneIndex];
    if (!scene) return;

    const start = sceneStart(this.timeline, segmentIndex, sceneIndex);
    this.segmentIndex = segmentIndex;
    this.sceneIndex = sceneIndex;
    this.sceneEnd = start + scene.length;
    this.nextIndex = 0;
    this.waiting = false;
    this.currentEventId = '';

    this.state.year = segment.year;
    this.state.term = segment.term;
    this.state.sceneIndex = sceneIndex;
    this.state.sceneId = scene.scene;

    // 每个场景用固定派生的随机数，保证刷新继续时事件摆位一致
    const sceneSeed =
      (this.state.seed ^
        Math.imul(segmentIndex + 1, 0x9e3779b1) ^
        Math.imul(sceneIndex + 1, 0x85ebca6b)) >>>
      0;

    this.scheduled = scheduleScene({
      scene,
      sceneStart: start,
      state: this.state,
      rng: new RNG(sceneSeed),
      events: eventPool,
    });

    this.applySceneTint(scene.scene);
    this.createMarkers();
    this.spawner?.enterScene(start);
    this.saveProgress();

    const def = sceneDefs.find((item) => item.id === scene.scene);
    const name = def ? def.name : scene.scene;
    console.log(
      `[scene:start] ${name} 事件数 ${this.scheduled.length}：` +
        this.scheduled.map((item) => `${item.eventId}@${item.at}`).join(', '),
    );
    bus.emit('scene:start', {
      sceneId: scene.scene,
      name,
      year: segment.year,
      term: segment.term,
      segmentIndex,
      sceneIndex,
    });
  }

  /** 场景切换转场：学期日历 / 火车 / 路牌 */
  private playSceneTransition(prevYear: number, prevTerm: string): void {
    const segment = this.timeline.segments[this.segmentIndex];
    if (!segment) return;
    const scene = segment.scenes[this.sceneIndex];
    const def = scene ? sceneDefs.find((item) => item.id === scene.scene) : undefined;
    const label = `${YEAR_LABEL[segment.year - 1] ?? `大${segment.year}`} · ${TERM_LABEL[segment.term] ?? ''}`;

    if (segment.term === 'winter' || segment.term === 'summer') {
      this.transition.play('train', label, () => undefined);
    } else if (segment.year !== prevYear || segment.term !== prevTerm) {
      this.transition.play('semester', label, () => undefined);
    } else {
      this.transition.play('scene', def?.name ?? scene?.scene ?? '', () => undefined);
    }
  }

  private applySceneTint(sceneId: string): void {
    const def = sceneDefs.find((item) => item.id === sceneId);
    if (!def) return;
    const tint = Phaser.Display.Color.HexStringToColor(def.color).color;
    this.sky.setTint(tint);
    this.distant.setTint(tint);
  }

  private createMarkers(): void {
    for (const marker of this.markers) {
      marker.view.destroy();
    }
    this.markers = [];

    for (const item of this.scheduled) {
      const event = this.eventsById.get(item.eventId);
      const color = event?.type === 'fixed' ? MARKER_FIXED_COLOR : MARKER_RANDOM_COLOR;
      const view = this.add.container(0, PLAYER_FEET_Y).setDepth(4);
      // 做成路牌而不是色块，避免被误认成站着的角色
      const pole = this.add.rectangle(0, 0, 2, 32, 0x1b1b24).setOrigin(0.5, 1);
      const board = this.add.rectangle(0, -34, 20, 14, color).setStrokeStyle(1, 0x101018);
      const tip = this.add
        .text(0, -34, '!', {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '10px',
          color: '#101018',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      view.add([pole, board, tip]);
      this.tweens.add({
        targets: view,
        y: PLAYER_FEET_Y - 3,
        duration: 900 + (this.markers.length % 3) * 90,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      this.markers.push({ at: item.at, view });
    }
  }

  private updateMarkers(): void {
    for (const marker of this.markers) {
      const x = marker.at - this.distance + PLAYER_SCREEN_X;
      marker.view.x = Math.round(x);
      marker.view.setVisible(marker.at > this.distance && x > -40 && x < GAME_WIDTH + 40);
    }
  }

  private triggerEvent(index: number): void {
    const item = this.scheduled[index];
    const event = this.eventsById.get(item.eventId);
    if (!item || !event) return;

    this.waiting = true;
    this.nextIndex = index + 1;
    this.currentEventId = event.id;

    console.log(`[event:start] ${event.id}（${event.category}）`);
    event.options.forEach((option) => console.log(`  - ${option.id}: ${option.text}`));

    bus.emit(BUS.EVENT_START, {
      eventId: event.id,
      at: item.at,
      sceneId: this.state.sceneId,
      event,
    });
  }

  /** 界面层只上报选择，属性修改在这里交给 core 执行 */
  private readonly handleChoice = (payload: EventChoicePayload): void => {
    if (!this.waiting || payload.eventId !== this.currentEventId) return;

    const event = this.eventsById.get(payload.eventId);
    const option = event?.options.find((item) => item.id === payload.optionId);
    if (!event || !option) return;

    console.log(`[event:choice] ${event.id} → ${option.id}`);

    this.state.history.push({
      year: this.state.year,
      term: this.state.term,
      scene: this.state.sceneId,
      event: event.id,
      choice: option.id,
    });

    const changes = option.effect ? apply(option.effect, this.state) : [];
    if (option.effect?.path) {
      // 选完方向后，重新解析带 path 条件的分支场景
      this.timeline = resolveTimeline(timelineData, this.state);
    }

    const minigameId = option.effect?.minigame ?? changes.find((change) => change.key === 'minigame')?.value;
    if (minigameId && isMinigameId(String(minigameId))) {
      this.pendingMinigameEventId = event.id;
      this.refreshAppearance();
      this.emitStateChanged(changes.filter((change) => change.key !== 'minigame'));
      // 小游戏场景负责玩法与结果写回，返回后再显示反馈
      this.launchMinigame(String(minigameId), false);
      return;
    }

    this.refreshAppearance();
    this.emitStateChanged(changes);

    bus.emit(BUS.EVENT_FEEDBACK, {
      eventId: event.id,
      text: option.feedback ?? '',
    });
  };

  /** 暂停主场景，启动小游戏；debug 模式只试玩，不挂到事件流程上 */
  private launchMinigame(id: string, debug: boolean): void {
    if (!isMinigameId(id)) return;
    const def = minigameDef(id);
    bus.emit(BUS.MINIGAME_START, { id, title: def.title, instruction: def.instruction });
    this.scene.pause();
    this.scene.launch(MINIGAME_SCENES[id] ?? 'CourseGrab', {
      id,
      state: this.state,
      eventId: debug ? '' : this.currentEventId,
      debug,
    });
  }

  private readonly handleMinigameEnd = (payload: MinigameEndPayload): void => {
    if (payload.debug) {
      this.refreshAppearance();
      this.emitStateChanged(payload.changes);
      this.saveProgress();
      return;
    }
    if (
      payload.eventId !== this.currentEventId ||
      payload.eventId !== this.pendingMinigameEventId
    ) {
      return;
    }

    this.pendingMinigameEventId = '';
    this.refreshAppearance();
    this.emitStateChanged(payload.changes);
    bus.emit(BUS.EVENT_FEEDBACK, {
      eventId: payload.eventId,
      text: payload.result.feedback,
    });
  };

  /** 继续游戏时，跳过已经走过的事件点 */
  private applyRestoreFilter(): void {
    this.scheduled = this.scheduled.filter((item) => item.at > this.distance);
    this.nextIndex = 0;
    this.createMarkers();
  }

  /** 把当前进度写进 localStorage（事件结束 / 进入新学期时） */
  private saveProgress(): void {
    this.state.distance = this.distance;
    saveGame({
      state: cloneState(this.state),
      segmentIndex: this.segmentIndex,
      sceneIndex: this.sceneIndex,
      elapsed: Math.round(this.elapsed),
    });
  }

  /** 走完时间轴：进入送别长廊，由 FarewellScene 判定结局并交给报告 */
  private finishGame(): void {
    this.state.distance = this.distance;
    clearSave();
    this.scene.start('FarewellScene', {
      state: cloneState(this.state),
      durationSeconds: Math.round(this.elapsed),
    });
  }

  private emitStateChanged(changes: Change[]): void {
    bus.emit(BUS.STATE_CHANGED, {
      changes,
      state: cloneState(this.state),
    });
  }

  private readonly handleEventEnd = (payload: EventEndPayload): void => {
    if (payload.eventId !== this.currentEventId) return;
    this.waiting = false;
    this.currentEventId = '';
    console.log(`[event:end] ${payload.eventId}`);
    this.saveProgress();
  };

  private playRewindEasterEgg(): void {
    this.aPressCount += 1;
    this.state.counters.pressA += 1;

    this.turnTimer?.remove(false);
    this.player.setFacing(-1);
    this.turnTimer = this.time.delayedCall(500, () => {
      this.player.setFacing(1);
    });

    this.rewindTween?.stop();
    this.rewindText.setAlpha(0);
    this.rewindTween = this.tweens.add({
      targets: this.rewindText,
      alpha: 1,
      duration: 180,
      hold: 450,
      yoyo: true,
      onComplete: () => this.rewindText.setAlpha(0),
    });
  }

  private updateDebugText(): void {
    const def = sceneDefs.find((item) => item.id === this.state.sceneId);
    const sceneName = def ? def.name : this.state.sceneId || '-';
    this.debugText.setText(
      `seed ${this.state.seed}  ${sceneName} ${this.state.year}-${this.state.term}\n` +
        `distance ${Math.floor(this.distance)} / ${this.sceneEnd}\n` +
        `speed ${this.speed.toFixed(1)}  event ${this.nextIndex}/${this.scheduled.length}` +
        (this.waiting ? '  [waiting]' : '') +
        (this.finished ? '  [end]' : '') +
        (import.meta.env.DEV
          ? '\n[debug] Z 心态 X 能力 C 学业 V 金钱 B 学年 N 下一场景 1 抢课 2 期末 3 考前 4 HR 5 面试'
          : ''),
    );
  }

  /** 开发环境调试：循环修改属性，验证外观变化 */
  private handleDebugKeys(): void {
    if (!import.meta.env.DEV || this.debugKeys.length === 0) return;

    let changed = false;
    const [
      moodKey,
      skillKey,
      studyKey,
      moneyKey,
      yearKey,
      nextSceneKey,
      courseKey,
      windKey,
      examKey,
      hrKey,
      interviewKey,
    ] = this.debugKeys;
    const canLaunchMinigame = !this.waiting && !this.finished && !this.transition.isActive;
    if (courseKey && Phaser.Input.Keyboard.JustDown(courseKey) && canLaunchMinigame) {
      this.launchMinigame('course_grab', true);
      return;
    }
    if (windKey && Phaser.Input.Keyboard.JustDown(windKey) && canLaunchMinigame) {
      this.launchMinigame('headwind', true);
      return;
    }
    if (examKey && Phaser.Input.Keyboard.JustDown(examKey) && canLaunchMinigame) {
      this.launchMinigame('headwind_exam', true);
      return;
    }
    if (hrKey && Phaser.Input.Keyboard.JustDown(hrKey) && canLaunchMinigame) {
      this.launchMinigame('hr_six', true);
      return;
    }
    if (interviewKey && Phaser.Input.Keyboard.JustDown(interviewKey) && canLaunchMinigame) {
      this.launchMinigame('interview', true);
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(moodKey)) {
      this.state.attrs.mood = this.state.attrs.mood - 15 < 0 ? 90 : this.state.attrs.mood - 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(skillKey)) {
      this.state.attrs.skill = this.state.attrs.skill >= 75 ? 30 : this.state.attrs.skill + 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(studyKey)) {
      this.state.attrs.study = this.state.attrs.study >= 75 ? 30 : this.state.attrs.study + 15;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(moneyKey)) {
      this.state.money = this.state.money >= 80 ? 0 : 90;
      changed = true;
    }
    if (Phaser.Input.Keyboard.JustDown(yearKey)) {
      this.state.year = this.state.year === 4 ? 1 : this.state.year + 1;
      changed = true;
    }
    if (nextSceneKey && Phaser.Input.Keyboard.JustDown(nextSceneKey)) {
      // 调试：跳到本场景末尾，触发场景 / 学期转场
      this.distance = this.sceneEnd - 0.5;
    }

    if (changed) {
      this.refreshAppearance();
      this.emitStateChanged([]);
    }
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

  private cleanup(): void {
    this.removeTouchInput();
    this.spawner?.destroy();
    bus.off(BUS.EVENT_END, this.handleEventEnd);
    bus.off(BUS.EVENT_CHOICE, this.handleChoice);
    bus.off(BUS.MINIGAME_END, this.handleMinigameEnd);
  }

  private createPlaceholderTextures(): void {
    this.createTexture(SKY_TEXTURE, 256, GAME_HEIGHT, (context) => {
      context.fillStyle = '#79a7c7';
      context.fillRect(0, 0, 256, GAME_HEIGHT);
      context.fillStyle = '#a9c9d8';
      context.fillRect(0, 180, 256, 180);
      context.fillStyle = '#e7f0dc';
      context.fillRect(24, 48, 56, 12);
      context.fillRect(36, 36, 32, 12);
      context.fillRect(164, 92, 64, 12);
      context.fillRect(176, 80, 36, 12);
    });

    this.createTexture(DISTANT_TEXTURE, 256, 130, (context) => {
      context.fillStyle = '#66877f';
      for (let x = 0; x < 256; x += 64) {
        context.beginPath();
        context.moveTo(x, 130);
        context.lineTo(x + 32, 40);
        context.lineTo(x + 64, 130);
        context.fill();
      }
      context.fillStyle = '#4f6d62';
      for (let x = 0; x < 256; x += 64) {
        context.fillRect(x + 12, 100, 16, 30);
        context.fillRect(x + 40, 112, 20, 18);
      }
    });

    this.createTexture(GROUND_TEXTURE, 128, 90, (context) => {
      context.fillStyle = '#334c3c';
      context.fillRect(0, 0, 128, 90);
      context.fillStyle = '#55704a';
      context.fillRect(0, 0, 128, 16);
      context.fillStyle = '#50505a';
      context.fillRect(0, 30, 128, 60);
      context.fillStyle = '#c7bd83';
      context.fillRect(8, 56, 40, 4);
      context.fillRect(72, 56, 40, 4);
      context.fillStyle = '#6d7f52';
      context.fillRect(16, 8, 4, 8);
      context.fillRect(88, 4, 4, 12);
    });
  }

  private createTexture(
    key: string,
    width: number,
    height: number,
    draw: (context: CanvasRenderingContext2D) => void,
  ): void {
    // 纹理是全局的：重开一局或从其它场景返回时，已存在的占位纹理直接复用。
    if (this.textures.exists(key)) return;
    const texture = this.textures.createCanvas(key, width, height);
    if (!texture) {
      throw new Error(`无法创建纹理：${key}`);
    }
    const context = texture.getContext();
    context.imageSmoothingEnabled = false;
    draw(context);
    texture.refresh();
  }
}
