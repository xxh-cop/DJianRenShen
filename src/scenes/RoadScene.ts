import Phaser from 'phaser';
import forkData from '../data/forks.json';
import windowData from '../data/windows.json';
import { bus, BUS } from '../bus';
import { InputGate } from '../core/inputGate';
import type { ForkSign, WindowSign } from '../core/types';
import {
  branchReady,
  chooseBranch,
  forkStatus,
  forksForScene,
} from '../core/forks';
import {
  DEFAULT_WINDOW_SPAN,
  findRecord,
  missWindow,
  takeWindow,
  windowHasMinGap,
  windowStatus,
  windowsForScene,
} from '../core/windows';
// T5：机会系统 v2 —— 快速模式用新系统
import {
  isOpportunityActive,
  opportunityDeadline,
  opportunityStatus,
  opportunitiesForScene,
  tryTakeOpportunity,
} from '../core/opportunities';
import type { Opportunity } from '../core/opportunities';
import { recordMiss, stubsOfYear } from '../core/ticket';
import { ForkRoad } from '../game/scenery/ForkRoad';
import { WindowSignView, type OpportunityViewStatus } from '../game/scenery/WindowSign';
import type {
  EventChoicePayload,
  EventEndPayload,
  MinigameEndPayload,
  SetupConfirmPayload,
} from '../bus';
import {
  DEPTH_STREET_TEXT,
  GAME_HEIGHT,
  GAME_WIDTH,
  OPENING_QUIZ_ENABLED,
  PLAYER_SCREEN_X,
  WALK_ACCELERATION,
  WALK_DECELERATION,
} from '../config';
import { walkSpeedFor } from '../core/walkFeel';
import { screenToGameX } from '../core/display';
import {
  createPlayerReturn,
  stationArrived as stationArrivedAt,
  stationMarkerScreenX,
  stationPlayerX,
  updatePlayerReturn,
} from '../core/stageShot';
import type { PlayerReturnState } from '../core/stageShot';
import { computeAppearance } from '../core/appearance';
import type { Appearance } from '../core/appearance';
import { apply } from '../core/effects';
import { applyPicks } from '../core/checklist';
import { resolveAtTrigger } from '../core/eventSwap';
import { isMinigameId, minigameDef } from '../core/minigames';
import { RNG } from '../core/rng';
import { defaultTimeForYear, resolveSceneArt, sceneLocalDistance, seasonFromTimeline } from '../core/scenery';
import { catAllowedInScene, catShouldAppear, isCatFriend, resolveNpcProfile } from '../core/characters';
import { normalizeGameMode } from '../core/mode';
import type { GameMode } from '../core/mode';
import { DurationTracker, emptyDurationSummary } from '../core/duration';
import { Cat } from '../game/characters/Cat';
import { preloadCharacters } from '../game/characters/characterAssets';
import { audio } from '../game/Audio';
import { scheduleScene } from '../core/scheduler';
import type { ScheduledEvent } from '../core/scheduler';
import { resolveEnding } from '../core/endings';
import { createSetupState } from '../core/setup';
import { cloneState, createState } from '../core/state';
import { nextSceneRef, resolveTimeline, sceneLink, sceneStart } from '../core/timeline';
import { INTRO_EVENT_ID, scheduleStickyRecovery, setupOpeningStory } from '../core/storySetup';
import type { TimelineData } from '../core/timeline';
import type { Change, GameEvent, GameState } from '../core/types';
import {
  appearanceData,
  bubbleData,
  endingDefs,
  eventPool,
  majorDefs,
  sceneDefs,
  sceneArtData,
  timelineData,
  traitDefs,
} from '../game/loadStory';
import { Spawner } from '../game/Spawner';
import { Player } from '../game/Player';
import { preloadPlayer } from '../game/playerAssets';
import { StageShot } from '../game/StageShot';
import { Scenery } from '../game/scenery/Scenery';
import { RoadViewLayer } from '../game/scenery/RoadViewLayer';
import { recordView, ROAD_VIEWS, viewOf } from '../core/views';
import type { RoadView } from '../core/views';
import { pendingSceneryPages, preloadScenery } from '../game/scenery/assets';
import { Transition } from '../game/Transition';
import { DebugPanel } from '../game/scenery/DebugPanel';
import { clearSave, getCleared, saveGame } from '../game/save';
import type { SaveData } from '../game/save';

const PLAYER_FEET_Y = 330;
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
  headwind_civil_exam: 'Headwind',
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
  /** 当前场景在全局时间轴中的起点；Scenery 只接收场景局部距离。 */
  private sceneStartDistance = 0;
  private speed = 0;
  private aPressCount = 0;
  /** 本局有效时长（秒），用于结局报告与试玩码 */
  private elapsed = 0;

  private state!: GameState;
  private timeline: TimelineData = timelineData;
  private gameMode: GameMode = 'quick';
  private timing!: DurationTracker;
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
  /** T10：序章 Quiz 前测等待中；为 true 时 RoadScene 暂停事件触发 */
  private quizPrePending = false;

  // T3：岔路口 InputGate——防止按住 D 走进岔路瞬间自动确认
  private readonly forkGate = new InputGate();

  private forwardKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private upKey!: Phaser.Input.Keyboard.Key;
  private downKey!: Phaser.Input.Keyboard.Key;
  private aKey!: Phaser.Input.Keyboard.Key;
  private leftKey!: Phaser.Input.Keyboard.Key;
  private readonly rightHalfTouches = new Set<number>();

  /** C3 Phase 2：机会路牌（每场景 enterScene 时重建） */
  private windowSigns: Array<{ sign: WindowSign; view: WindowSignView }> = [];
  /** F7 B36：全局一次性操作说明是否已弹过（跨 scene 只弹一次） */
  private firstWindowPromptGlobal = false;
  /** F7 B36：路牌触发的速度放缓（0.6s 内降到 50% 后自然回升） */
  private windowSlowdown: { remaining: number; total: number } | null = null;
  /** C3 Phase 2：upKey 上一帧状态，用于 justDown 一次性触发 */
  private upKeyWasDown = false;
  /** C5 Phase 1：岔路口状态 */
  private forkActive = false;
  private forkRoad!: ForkRoad;
  private currentFork: ForkSign | null = null;
  private forkUpWasDown = false;
  private forkDownWasDown = false;

  private player!: Player;
  private appearance!: Appearance;
  private debugPanel: DebugPanel | null = null;
  private rewindText!: Phaser.GameObjects.Text;
  private rewindTween?: Phaser.Tweens.Tween;
  private turnTimer?: Phaser.Time.TimerEvent;
  private markers: Marker[] = [];
  private transition!: Transition;
  private spawner!: Spawner;
  private cat: Cat | null = null;
  private catCheckedScene = '';
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private stageShot: StageShot | null = null;
  private stationKind: 'intro' | 'graduation' | null = null;
  private introArrived = false;
  /** 固定镜头站台轨道的起点（全局 distance）。站台世界不滚动，主角屏幕 x = 192 + (distance - 起点)。 */
  private stationStart = 0;
  private playerX = PLAYER_SCREEN_X;
  private playerReturn: PlayerReturnState | null = null;
  private timeFlipActive = false;
  /** playSceneTransition 被调用后、Phaser timer 真正 start 之前，transition.isActive 还是 false。
   *  这个 pending 标记用来拦住 walking 分支在 transition 即将开始的那一帧里跳变 playerX。 */
  private transitionPending = false;
  private scenery: Scenery | null = null;
  private sceneryYear = 0;
  /** 路上风景渲染层（仅风景路段存在） */
  private viewLayer: RoadViewLayer | null = null;
  private activeView: RoadView | null = null;
  /** 新游戏序章：先以毕业站台开场，序章结束后切换为四年前的白天。 */
  private introFlashback = false;
  /** cutscene 型名场面：自动前进，不接受前进键，也不生成气泡。 */
  private cutscene = false;

  constructor() {
    super('RoadScene');
  }

  init(data: { setup?: SetupConfirmPayload; save?: SaveData }): void {
    this.bootData = data ?? {};
    // Phaser 会复用 Scene 实例：新一局必须清空上一局的行走 / 事件状态。
    this.distance = 0;
    this.speed = 0;
    this.segmentIndex = 0;
    this.sceneIndex = 0;
    this.sceneEnd = 0;
    this.nextIndex = 0;
    this.scheduled = [];
    this.waiting = false;
    this.finished = false;
    this.currentEventId = '';
    this.pendingMinigameEventId = '';
    this.introFlashback = false;
    this.stageShot = null;
    this.stationKind = null;
    this.introArrived = false;
    this.stationStart = 0;
    this.playerX = PLAYER_SCREEN_X;
    this.playerReturn = null;
    this.timeFlipActive = false;
    this.cutscene = false;
    this.viewLayer = null;
    this.activeView = null;
    this.stepAccumulator = 0;
    this.elapsed = data?.save?.elapsed ?? 0;
    this.gameMode = normalizeGameMode(data?.save?.mode ?? data?.save?.state.mode ?? data?.setup?.gameMode);
    this.timing = DurationTracker.fromSummary(
      data?.save?.timing ?? emptyDurationSummary(this.gameMode, this.elapsed),
    );
    this.timing.start();
  }

  preload(): void {
    preloadPlayer(this);
    preloadScenery(this, 1);
    preloadCharacters(this);
  }

  create(): void {
    this.createPlaceholderTextures();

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
      .setDepth(DEPTH_STREET_TEXT);

    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('键盘输入插件未启用');
    }
    this.forwardKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
    this.upKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.downKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.aKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.leftKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT);
    this.spaceKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    // C5 Phase 1：岔路口渲染组件
    this.forkRoad = new ForkRoad(this);
    this.transition = new Transition(this);

    // 调试面板（DEV only，正式构建下 new DebugPanel 整行被 DCE 移除）
    this.debugPanel = import.meta.env.DEV ? new DebugPanel(this, {
      state: this.state,
      distance: () => this.distance,
      sceneEnd: () => this.sceneEnd,
      speed: () => this.speed,
      nextIndex: () => this.nextIndex,
      scheduled: () => this.scheduled,
      waiting: () => this.waiting,
      finished: () => this.finished,
      gameMode: () => this.gameMode,
      timeline: () => this.timeline,
      scenery: () => this.scenery,
      timing: () => this.timing,
      spawner: () => this.spawner,
      sceneDefs: () => sceneDefs,
      transition: () => this.transition,
      refreshAppearance: () => this.refreshAppearance(),
      emitStateChanged: (changes) => this.emitStateChanged(changes),
      launchMinigame: (id, debug) => this.launchMinigame(id, debug),
      enterScene: (seg, scn) => this.enterScene(seg, scn),
      setDistance: (v) => { this.distance = v; },
      setGameMode: (v) => { this.gameMode = v as GameMode; },
      setTimeline: (v) => { this.timeline = v as TimelineData; },
    }) : null;

    this.bindTouchInput();
    bus.on(BUS.EVENT_END, this.handleEventEnd);
    bus.on(BUS.EVENT_CHOICE, this.handleChoice);
    bus.on(BUS.MINIGAME_END, this.handleMinigameEnd);
    bus.on(BUS.QUIZ_PRE_TEST_DONE, this.handleQuizPreDone);
    bus.on(BUS.GAME_PAUSE, this.handleGamePause);
    bus.on(BUS.GAME_LEAVE, this.handleGameLeave);
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('focus', this.handleWindowFocus);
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
      this.timing = DurationTracker.fromSummary(
        save.timing ?? emptyDurationSummary(this.gameMode, this.elapsed),
      );
      this.timing.start();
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
        mode: this.gameMode,
      });
      // C6-4：心动线设置进入 state，缺省 off（不开启）
      this.state.crushPref = setup.crushPref ?? 'off';
      // C7：入学年份（开局可跳过）
      this.state.enrollYear = setup.enrollYear;
      // 二周目检测：之前通过任意结局 → 标记 newGamePlus
      this.state.newGamePlus = getCleared() !== null;
      setupOpeningStory(this.state);
      this.timeline = resolveTimeline(timelineData, this.state);
      this.enterScene(0, 0);
    } else {
      // 直接进入场景时的兜底
      this.state = createState('computer', '', '', '', Date.now() >>> 0);
      this.state.newGamePlus = getCleared() !== null;
      setupOpeningStory(this.state);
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
        moving: () => this.speed > 1,
        playerScreenX: () => this.playerX,
      },
    );
    this.spawner.enterScene(sceneStart(this.timeline, this.segmentIndex, this.sceneIndex), this.spawnerContext());

    this.refreshAppearance();
    this.emitStateChanged([]);
    bus.emit(BUS.UI_SCREEN, { screen: 'game' });

    // 调试：URL 带 ?minigame=course_grab 时直接启动对应小游戏，方便单独验收
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(window.location.search);
      const auto = params.get('minigame');
      if (auto && isMinigameId(auto)) {
        this.time.delayedCall(500, () => this.launchMinigame(auto, true));
      }
      const c1shot = params.get('c1shot');
      if (c1shot === 'graduation') {
        this.time.delayedCall(0, () => this.debugPanel?.debugEnterGraduationForCapture());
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
    this.elapsed = this.timing.totalSeconds;

    if (Phaser.Input.Keyboard.JustDown(this.aKey) || Phaser.Input.Keyboard.JustDown(this.leftKey)) {
      this.playRewindEasterEgg();
    }
    this.debugPanel?.update();

    if (this.timeFlipActive && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.stageShot?.skipTimeFlip();
    } else if (this.transition.isActive && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.transition.skip();
    }

    if (this.playerReturn) {
      const result = updatePlayerReturn(this.playerReturn, dt);
      this.playerReturn = result.state;
      this.playerX = result.x;
      this.player.container.x = this.playerX;
    }

    const upcoming = this.scheduled[this.nextIndex];
    const returning = this.playerReturn !== null;
    const isForwardHeld =
      !this.timeFlipActive
      && !returning
      && (this.cutscene
        || this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0);

    // F4 A'：行走速度全部走 walkFeel.walkSpeedFor() 纯函数
    const sceneSpeed = this.timeline.segments[this.segmentIndex]?.scenes[this.sceneIndex]?.speed ?? 1;
    const baseSpeed = walkSpeedFor({
      year: this.state.year,
      major: this.state.major,
      mode: this.gameMode,
      appearance: this.appearance,
      sceneSpeed,
    });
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

    // F7 B36：路牌首次进入 open_ready 时速度放缓 0.6s（从 50% 线性回升到 100%）
    // 不是暂停——只是让玩家有时间看清"↑ W"提示。
    if (this.windowSlowdown) {
      this.windowSlowdown.remaining -= dt;
      const progress = this.windowSlowdown.total > 0
        ? Math.max(0, this.windowSlowdown.remaining / this.windowSlowdown.total)
        : 0;
      const factor = 0.5 + 0.5 * progress;
      targetSpeed *= factor;
      if (this.windowSlowdown.remaining <= 0) this.windowSlowdown = null;
    }

    const rate = targetSpeed > this.speed ? WALK_ACCELERATION : WALK_DECELERATION;
    if (this.speed < targetSpeed) {
      this.speed = Math.min(targetSpeed, this.speed + rate * dt);
    } else if (this.speed > targetSpeed) {
      this.speed = Math.max(targetSpeed, this.speed - rate * dt);
    }

    if (returning || this.timeFlipActive) this.speed = 0;
    // 归位 / 年份翻转是纯表现时间，不推进全局 distance，也不越过事件点。
    if (!returning && !this.timeFlipActive) this.distance += this.speed * dt;

    if (
      upcoming &&
      !this.waiting &&
      !this.finished &&
      !returning &&
      !this.timeFlipActive &&
      this.distance >= upcoming.at - EVENT_SNAP_DISTANCE
    ) {
      this.distance = upcoming.at;
      this.speed = 0;
      this.triggerEvent(this.nextIndex);
    }

    if (
      !this.waiting
      && !this.finished
      && !this.transition.isActive
      && !this.timeFlipActive
      && !returning
      && this.distance >= this.sceneEnd
    ) {
      const next = nextSceneRef(this.timeline, this.segmentIndex, this.sceneIndex);
      if (next) {
        const prevYear = this.state.year;
        const prevTerm = this.state.term;
        const prevStation = this.stationKind;
        this.distance = this.sceneEnd;
        // 跨学期时按最新标记重新解析分支场景（例如秋招面试是否拿到 HR 通过）
        if (next.segmentIndex !== this.segmentIndex) {
          this.timeline = resolveTimeline(timelineData, this.state);
        }
        this.enterScene(next.segmentIndex, next.sceneIndex);
        // 站台 → walking 过渡：createPlayerReturn 让 playerX 从站台末端（~448）
        // 在动态时长（≈256/V）内 smoothstep 回 PLAYER_SCREEN_X（192）。
        // 期间 distance 继续以 V 推进 → 主角相对地面位移 ≈ 0（追赶滚动的地面，不是后退）。
        // walking 分支的 `!this.playerReturn` guard 保护不会覆盖 playerReturn 的过渡值。
        if (prevStation && this.stationKind === null) {
          this.playerReturn = createPlayerReturn(this.playerX, this.speed);
        }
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

    const localDistance = sceneLocalDistance(this.distance, this.sceneStartDistance);
    this.scenery?.update(localDistance);
    if (this.viewLayer) {
      const forwardHeld = this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;
      const still = !forwardHeld
        && this.speed < 1
        && !this.waiting
        && !this.transition.isActive
        && !this.transitionPending;
      if (this.viewLayer.update(dt, localDistance, still)) this.completeView();
    }
    let stationArrived = false;
    if (this.stationKind) {
      if (!this.playerReturn) {
        // F5：固定镜头段的 playerDistance = distance - 站台轨道起点（当前站台场景的起点）。
        const playerDistance = this.distance - this.stationStart;
        this.playerX = stationPlayerX(playerDistance);
        this.player.container.x = this.playerX;
        stationArrived = stationArrivedAt(playerDistance);
      }
    } else if (!this.playerReturn && !this.transition.isActive && !this.transitionPending) {
      // 只在 transition 既没 active 也没 pending 时写 PLAYER_SCREEN_X。
      // transition 期间 + transition 即将 start 的那一帧（isActive 还是 false 但 timer 已创建）
      // 都保持 playerX 不变，由 playSceneTransition 的 onDone 回调统一归位。
      this.playerX = PLAYER_SCREEN_X;
      this.player.container.x = PLAYER_SCREEN_X;
    }

    // 已走到车门正下方时不再播放走路动画（站台是固定镜头，再走就是原地踏步）。
    const walking = this.speed > 1 && !this.playerReturn && !this.timeFlipActive && !stationArrived;
    this.player.setMoving(walking, this.speed);
    this.updateWalkFeel(dt, walking);

    // C3 Phase 2：按 W / 上方向键触发 takeWindow（isDown + wasDown 做 justDown 一次性触发）
    const upNow = this.upKey.isDown;
    if (upNow && !this.upKeyWasDown) {
      if (!this.forkActive) this.tryTakeWindowSign();
    }
    this.upKeyWasDown = upNow;

    // C5 Phase 1：岔路口状态机 + W/S/D 输入
    this.updateForkApproach();
    this.handleForkInput();

    this.updateMarkers();
    // C3 Phase 2：每帧更新路牌状态
    this.updateWindowSigns();
    // cutscene 型名场面不出气泡；固定镜头站台与风景路段不生成路人。
    if (!this.cutscene && !this.stationKind && !this.viewLayer) this.spawner?.update(delta);
    this.updateCat(delta);
  }

  /** 脚步音效与起步节奏；镜头保持固定（C1 方案：前瞻不移动主相机，避免全屏层露边）。 */
  private stepAccumulator = 0;
  private updateWalkFeel(dt: number, moving: boolean): void {
    this.cameras.main.setScroll(0, 0);

    if (moving) {
      this.stepAccumulator += dt * this.speed;
      if (this.stepAccumulator > 104) {
        this.stepAccumulator = 0;
        const id = this.state.sceneId;
        const surface = this.state.term === 'winter' ? 'snow'
          : ['playground'].includes(id) ? 'grass'
            : ['library', 'teaching_building', 'major_building', 'study_room', 'dorm', 'rental'].includes(id) ? 'wood'
              : 'concrete';
        audio.playStep(surface as 'concrete' | 'grass' | 'wood' | 'snow');
      }
    } else {
      this.stepAccumulator = 70;
    }
  }

  /** 进入某个场景：重新调度事件、摆放方块、切换背景色 */
  private enterScene(segmentIndex: number, sceneIndex: number): void {
    const segment = this.timeline.segments[segmentIndex];
    if (!segment) return;
    const scene = segment.scenes[sceneIndex];
    if (!scene) return;

    const start = sceneStart(this.timeline, segmentIndex, sceneIndex);
    this.sceneStartDistance = start;
    this.segmentIndex = segmentIndex;
    this.sceneIndex = sceneIndex;
    this.sceneEnd = start + scene.length;
    this.nextIndex = 0;
    this.waiting = false;
    this.currentEventId = '';
    this.introFlashback =
      scene.scene === 'train_station' &&
      segment.year === 1 &&
      segment.term === 'autumn' &&
      this.state.pending.some((pending) => pending.event === INTRO_EVENT_ID);

    if (this.state.year !== segment.year || this.state.term !== segment.term || this.state.energy === undefined) {
      // T5：每学期开始重置精力为 3；同一学期换场景不回满
      this.state.energy = 3;
    }
    this.state.year = segment.year;
    this.state.term = segment.term;
    this.state.sceneIndex = sceneIndex;
    this.state.sceneId = scene.scene;
    this.state.mode = this.gameMode;
    this.timing.setSpan({
      category: 'walk',
      year: segment.year,
      sceneId: scene.scene,
      vista: scene.vista,
    });
    if (segment.year === 4 && segment.term === 'autumn' && scene.scene === 'dorm') {
      const recovery = scheduleStickyRecovery(this.state);
      if (recovery) this.state.pending.push(recovery);
    }
    const firstOpeningScene = scene.scene === 'train_station'
      && segmentIndex === 0
      && sceneIndex === 0
      && this.state.year === 1
      && this.state.term === 'autumn';
    // 读档落在站台段、或二周目已看过序章时，直接以“报到站台”初始化（不播年份翻转）。
    const resumeArrival = firstOpeningScene
      && !this.introFlashback
      && this.state.flags.includes('intro_seen');
    const atOpeningStation = firstOpeningScene && (this.introFlashback || resumeArrival);
    // 毕业送别站台 = 大四最后一个场景的火车站：固定镜头，主角从左走到车门正下方。
    // 毕业夜名场面（如 4-summer 的 graduation_night 长镜头）不是最后一个场景，保持正常滚动行走，
    // 否则长轨道在固定镜头下会变成原地踏步。
    const atGraduationPlatform = scene.scene === 'train_station'
      && segment.year === 4
      && sceneIndex === segment.scenes.length - 1;
    const stationMode = atOpeningStation || atGraduationPlatform;
    const nextStationKind: 'intro' | 'graduation' | null = atOpeningStation
      ? 'intro'
      : atGraduationPlatform
        ? 'graduation'
        : null;
    const openingTime = atOpeningStation ? 'dusk' as const : undefined;

    if (nextStationKind !== this.stationKind || (!stationMode && this.stageShot)) {
      this.stageShot?.destroy();
      this.stageShot = null;
    }
    this.stationKind = nextStationKind;
    if (stationMode && !this.stageShot) {
      this.stageShot = new StageShot(this);
      this.introArrived = Boolean(resumeArrival);
    }
    if (this.stageShot && this.introArrived) this.stageShot.setArrival();

    if (stationMode) {
      // 固定镜头站台：轨道 = 当前场景自身（长度必须 ≤ 主角屏幕移动范围 + 32px，由 validate 校验）。
      this.stationStart = start;
    } else {
      this.stationStart = 0;
    }
    this.player?.setLuggageVisible((atOpeningStation || this.introArrived) && segmentIndex === 0 && sceneIndex <= 1);
    // cutscene 型名场面：自动前进、隐藏主角、不出气泡。
    this.cutscene = scene.vistaKind === 'cutscene';
    this.player?.container.setVisible(!this.cutscene);

    if (this.sceneryYear !== segment.year) {
      const queuedPages = preloadScenery(this, segment.year);
      this.sceneryYear = segment.year;
      const waitingPages = pendingSceneryPages(this, segment.year);
      if (queuedPages > 0 || waitingPages > 0) {
        // 包括“上一学年 55% 已开始预加载、跨学年仍未完成”的情况。
        // 回调读取当前场景，避免快速走过多个路段后仍重挂旧场景。
        this.load.once('complete', this.remountCurrentSceneScenery);
        if (queuedPages > 0 && !this.load.isLoading()) this.load.start();
      }
    }
    this.mountScenery(scene.scene, scene.length, segment.year, scene.season ?? segment.season, start, stationMode, segmentIndex, sceneIndex, openingTime);
    this.mountView(scene.view, scene.length);
    const link = sceneLink(this.timeline, segmentIndex, sceneIndex);
    const sceneDef = sceneDefs.find((item) => item.id === scene.scene);
    if (!scene.view && link === 'walk' && sceneIndex > 0) this.showWalkLinkSign(sceneDef?.name ?? scene.scene, scene.transitionLength ?? 420);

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
    // 快速模式开场站台没有随机空位（slots:0/pool:[]），但 pending 里的序章事件仍需落位；
    // 不改时间轴数据，在此补齐序章摆位并消费 pending。
    if (this.introFlashback && !this.scheduled.some((item) => item.eventId === INTRO_EVENT_ID)) {
      const introAt = Math.round(scene.length / 2);
      this.scheduled.push({ at: start + introAt, eventId: INTRO_EVENT_ID });
      this.scheduled.sort((a, b) => a.at - b.at || a.eventId.localeCompare(b.eventId));
      const pendingIdx = this.state.pending.findIndex((item) => item.event === INTRO_EVENT_ID);
      if (pendingIdx >= 0) this.state.pending.splice(pendingIdx, 1);
      if (!this.state.seenEvents.includes(INTRO_EVENT_ID)) this.state.seenEvents.push(INTRO_EVENT_ID);
    }

    this.createMarkers();

    // C3 Phase 2：初始化路牌（每场景重建）
    this.initWindowSigns(scene);

    // C5 Phase 1：初始化岔路口（每场景重建，每场景最多 1 个 active）
    this.initForks(scene);

    // 固定镜头站台是静态构图，风景路段只要风景；其余场景按确定性布局生成。
    this.spawner?.enterScene(start, stationMode || scene.view ? undefined : this.spawnerContext());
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

  /** 图集加载完成后始终重挂当前场景；重复注册由 remountQueued 合并。 */
  private remountQueued = false;

  /** 橘猫只在喂过之后出现；每个场景段最多遇到一次，不改变任何数值。 */
  private updateCat(deltaMs: number): void {
    const sceneId = this.state.sceneId;
    const encounterKey = `${this.segmentIndex}:${this.sceneIndex}:${sceneId}`;
    const friend = isCatFriend(this.state.counters.feedCat ?? 0, this.state.flags);
    if (!friend || !catAllowedInScene(sceneId)) {
      this.cat?.destroy();
      this.cat = null;
      this.catCheckedScene = '';
      return;
    }
    if (this.catCheckedScene !== encounterKey) {
      this.catCheckedScene = encounterKey;
      if (this.cat) {
        this.cat.destroy();
        this.cat = null;
      }
      if (catShouldAppear(encounterKey, this.state.seed)) {
        // 从主角前方约 190px 处出现，随后跟一段；坐标使用场景局部距离。
        const localDistance = Math.max(0, this.distance - this.sceneStartDistance);
        this.cat = new Cat(this, localDistance + 190, 330);
        audio.playSfx('cat_meow');
      }
    }
    if (this.cat) {
      const localDistance = Math.max(0, this.distance - this.sceneStartDistance);
      const alive = this.cat.update(Math.min(deltaMs, 50) / 1000, this.speed > 1, localDistance, this.playerX);
      if (!alive) {
        this.cat.destroy();
        this.cat = null;
      }
    }
  }

  /** Spawner 需要的当前场景上下文；季节 / 天气与 Scenery 使用同一解析结果。 */
  private spawnerContext(): import('../game/Spawner').SpawnerSceneContext {
    const segment = this.timeline.segments[this.segmentIndex];
    const scene = segment?.scenes[this.sceneIndex];
    const sceneId = scene?.scene ?? 'school_gate';
    const base = sceneArtData.scenes[sceneId];
    const season = seasonFromTimeline(segment?.season);
    const resolved = resolveSceneArt(base, {
      vista: scene?.vista,
      vistas: sceneArtData.vistas,
      season,
      state: this.state,
    });
    const weather = scene?.weather ?? resolved.weather ?? 'clear';
    return {
      sceneId,
      sceneStart: sceneStart(this.timeline, this.segmentIndex, this.sceneIndex),
      length: scene?.length ?? 1600,
      year: segment?.year ?? 1,
      season,
      weather,
      term: segment?.term,
      profile: resolveNpcProfile(resolved.npc ?? { density: 0.4, behaviors: ['walk_toward'] }, {
        year: segment?.year ?? 1,
        season,
        weather,
        term: segment?.term,
      }),
      seed: (this.state.seed ^ Math.imul(this.segmentIndex + 1, 0x9e3779b1) ^ Math.imul(this.sceneIndex + 1, 0x85ebca6b)) >>> 0,
    };
  }

  private readonly remountCurrentSceneScenery = (): void => {
    if (this.remountQueued) return;
    this.remountQueued = true;
    this.time.delayedCall(0, () => {
      this.remountQueued = false;
      const segment = this.timeline.segments[this.segmentIndex];
      const scene = segment?.scenes[this.sceneIndex];
      if (!segment || !scene) return;
      const stationMode = this.stationKind !== null;
      this.mountScenery(
        scene.scene,
        scene.length,
        segment.year,
        scene.season ?? segment.season,
        sceneStart(this.timeline, this.segmentIndex, this.sceneIndex),
        stationMode,
        this.segmentIndex,
        this.sceneIndex,
        stationMode && this.stationKind === 'intro' && !this.introArrived ? 'dusk' : undefined,
      );
    });
  };

  private mountScenery(sceneId: string, length: number, year: number, season: string, globalStart = 0, hidden = false, segmentIndex = 0, sceneIndex = 0, timeOverride?: import('../core/sceneryTypes').SceneryTime): void {
    this.scenery?.destroy();
    this.scenery = null;
    const baseConfig = sceneArtData.scenes[sceneId];
    if (!baseConfig) return;
    const sceneEntry = this.timeline.segments[segmentIndex]?.scenes[sceneIndex];
    const resolvedSeason = seasonFromTimeline(season);
    const view = sceneEntry?.view ? viewOf(sceneEntry.view) : null;
    // 名场面 / 季节 / 条件变体（例如道心破碎灰调版）在这里统一解析。
    const resolvedConfig = resolveSceneArt(baseConfig, {
      vista: sceneEntry?.vista,
      vistas: sceneArtData.vistas,
      season: resolvedSeason,
      state: this.state,
    });
    const config = view
      ? { ...resolvedConfig, ambient: [], foreground: [], ground: view.ground ?? resolvedConfig.ground }
      : resolvedConfig;
    const nextRef = nextSceneRef(this.timeline, segmentIndex, sceneIndex);
    const nextScene = nextRef ? this.timeline.segments[nextRef.segmentIndex]?.scenes[nextRef.sceneIndex] : undefined;
    const nextLink = nextRef ? sceneLink(this.timeline, nextRef.segmentIndex, nextRef.sceneIndex) : undefined;
    const nextBase = nextScene ? sceneArtData.scenes[nextScene.scene] : undefined;
    const nextConfig = nextBase
      ? resolveSceneArt(nextBase, { vista: nextScene?.vista, vistas: sceneArtData.vistas, season: resolvedSeason, state: this.state })
      : undefined;
    const keepClear = [
      ...opportunitiesForScene(this.state.year, this.state.term, sceneId).map((o) => o.at),
      ...(sceneEntry?.fixed ?? []).map((item) => item.at),
    ];
    this.scenery = new Scenery(this, {
      config,
      length,
      seed: this.state.seed,
      year,
      season,
      keepClear,
      onlyLayers: view ? view.keep : undefined,
      vista: sceneEntry?.vista,
      pullback: sceneEntry?.pullback ?? 0,
      // 时段优先级：时间轴条目 → 场景配置 → timeline 片段 → 学年默认。
      time: timeOverride ?? sceneEntry?.time ?? config.time ?? this.timeline.segments[segmentIndex]?.time ?? defaultTimeForYear(year),
      weather: sceneEntry?.weather ?? config.weather,
      // transitionLength 标在“进入场景”的 link 上，因此当前末端要读下一场景。
      transitionLength: nextLink === 'walk' ? nextScene?.transitionLength ?? 420 : undefined,
      lookahead: nextLink === 'walk' && nextConfig ? { landmark: nextConfig.landmark, skyline: nextConfig.skyline } : undefined,
    });
    audio.setSceneContext({
      time: timeOverride ?? sceneEntry?.time ?? config.time ?? this.timeline.segments[segmentIndex]?.time ?? defaultTimeForYear(year),
      weather: sceneEntry?.weather ?? config.weather ?? 'clear',
      vista: sceneEntry?.vista ?? null,
      musicCue: sceneEntry?.musicCue ?? null,
    });
    this.scenery.update(sceneLocalDistance(this.distance, globalStart));
    this.sceneStartDistance = globalStart;
    this.scenery.setVisible(!hidden);
  }

  /** 路上风景：先销毁旧层；有风景就新建并发提示，没有就收起。 */
  private mountView(kind: string | undefined, length: number): void {
    this.viewLayer?.destroy();
    this.viewLayer = null;
    this.activeView = null;
    const view = kind ? viewOf(kind) : null;
    if (!view) {
      bus.emit(BUS.UI_VIEW, null);
      return;
    }
    const year = this.state.year;
    const isTouch = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    this.viewLayer = new RoadViewLayer(this, view, {
      length,
      gender: this.state.gender,
      year,
      yearText: String(2022 + year),
    });
    this.activeView = view;
    bus.emit(BUS.UI_VIEW, {
      title: view.caption,
      hint: isTouch ? '松开手，停一会儿' : '松开 D，停一会儿',
    });
  }

  /** 风景看完（站定满 VIEW_STAY_SECONDS）：记 flag、音效、换成已看过的提示并保存。 */
  private completeView(): void {
    const view = this.activeView;
    if (!view) return;
    recordView(this.state, view.kind);
    audio.playSfx('title_unlock');
    bus.emit(BUS.UI_VIEW, {
      title: view.seen,
      hint: `车票上多了一枚章：${view.name}`,
      seen: true,
    });
    this.emitStateChanged([]);
    this.saveProgress();
  }

  /** 场景切换转场：学期日历 / 火车 / 路牌 */
  private playSceneTransition(prevYear: number, prevTerm: string): void {
    const segment = this.timeline.segments[this.segmentIndex];
    if (!segment) return;
    const scene = segment.scenes[this.sceneIndex];
    const def = scene ? sceneDefs.find((item) => item.id === scene.scene) : undefined;
    const label = `${YEAR_LABEL[segment.year - 1] ?? `大${segment.year}`} · ${TERM_LABEL[segment.term] ?? ''}`;

    const link = sceneLink(this.timeline, this.segmentIndex, this.sceneIndex);
    // cutscene 型名场面自带过场（车窗视角等），不再叠加火车 / 学期过场。
    if (scene?.vistaKind === 'cutscene') return;
    const onTransitionDone = () => {
      // transition 结束后显式归位 playerX —— transition 期间 walking 分支
      // guard 不动 playerX，让它保持 enterScene 前的值（避免 I4 跳变）。
      this.playerX = PLAYER_SCREEN_X;
      this.player.container.x = PLAYER_SCREEN_X;
      this.transitionPending = false;
    };
    if (segment.year !== prevYear) {
      const stubs = stubsOfYear(this.state, prevYear);
      if (stubs.length > 0) {
        this.transitionPending = true;
        bus.emit('ui:toast', { text: '' });
        const yearView = ROAD_VIEWS.find((item) => item.year === prevYear);
        bus.emit(BUS.YEAR_TICKET, {
          yearLabel: YEAR_LABEL[prevYear - 1] ?? `大${prevYear}`,
          nextLabel: label,
          stubs,
          ...(yearView
            ? {
                view: {
                  short: yearView.short,
                  color: yearView.color,
                  seen: this.state.flags.includes(`view_${yearView.kind}`),
                },
              }
            : {}),
        });
        this.transition.play('year', label, () => {
          bus.emit(BUS.YEAR_TICKET, null);
          onTransitionDone();
        });
        return;
      }
    }
    if (link === 'walk') {
      // 同校步行不再用 250ms 路牌黑屏；过渡带由场景配置与路牌 / 行道树承接。
      return;
    }
    bus.emit('ui:toast', { text: '' });
    if (link === 'subway') {
      this.transitionPending = true;
      this.transition.play('subway', label, onTransitionDone);
    } else if (link === 'train' || segment.term === 'winter' || segment.term === 'summer') {
      this.transitionPending = true;
      this.transition.play('train', label, onTransitionDone);
    } else if (link === 'timeskip' || segment.year !== prevYear || segment.term !== prevTerm) {
      this.transitionPending = true;
      this.transition.play('semester', label, onTransitionDone);
    } else {
      this.transitionPending = true;
      this.transition.play('scene', def?.name ?? scene?.scene ?? '', onTransitionDone);
    }
  }

  private walkLinkSign: Phaser.GameObjects.Container | null = null;

  private showWalkLinkSign(name: string, transitionLength: number): void {
    this.walkLinkSign?.destroy(true);
    const background = this.add.rectangle(0, 0, 150, 26, 0x141a26, 0.88).setStrokeStyle(1, 0x6f7d96);
    const label = this.add.text(0, 0, name, {
      fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
      fontSize: '12px',
      color: '#ffd76a',
    }).setOrigin(0.5);
    this.walkLinkSign = this.add.container(GAME_WIDTH / 2, 78, [background, label]).setDepth(DEPTH_STREET_TEXT).setAlpha(0);
    this.tweens.add({ targets: this.walkLinkSign, alpha: 1, duration: 220 });
    // transitionLength 只是数据驱动的过渡带长度；路牌显示时长随其略变，不阻塞行走。
    this.time.delayedCall(Math.min(1500, transitionLength * 2), () => {
      this.tweens.add({ targets: this.walkLinkSign, alpha: 0, duration: 260, onComplete: () => this.walkLinkSign?.destroy(true) });
    });
  }

  private createMarkers(): void {
    for (const marker of this.markers) {
      marker.view.destroy();
    }
    this.markers = [];

    for (const item of this.scheduled) {
      const event = this.eventsById.get(item.eventId);
      const color = event?.type === 'fixed' ? MARKER_FIXED_COLOR : MARKER_RANDOM_COLOR;
      const view = this.add.container(0, PLAYER_FEET_Y).setDepth(641);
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
    // 站台固定镜头：世界不滚动，标记固定在站台坐标系里（屏幕 x 只取决于它在轨道上的位置）。
    const stationStart = this.stationKind ? this.stationStart : 0;
    for (const marker of this.markers) {
      const x = this.stationKind
        ? stationMarkerScreenX(marker.at, stationStart)
        : marker.at - this.distance + this.playerX;
      marker.view.x = Math.round(x);
      marker.view.setVisible(marker.at > this.distance && x > -40 && x < GAME_WIDTH + 40);
    }
  }

  /** C3/T5：为当前场景重建路牌列表（进场景时调用） */
  private initWindowSigns(scene: { scene: string; length: number; fixed: { at: number; event: string }[]; slots: number }): void {
    const isQuick = this.gameMode === 'quick';
    let recordedNew = false;
    // 离开上一场景时把没处理的牌子全部补记：有些牌子的截止点在场景终点之后，
    // 玩家离开时还没过期，不补记就会从车票上消失。
    if (isQuick) {
      for (const w of this.windowSigns) {
        if (recordMiss(w.sign as unknown as Opportunity, this.state)) recordedNew = true;
      }
    }
    for (const w of this.windowSigns) w.view.destroy();
    this.windowSigns = [];

    // T5：快速模式走新 opportunities 系统；完整模式暂时继续读旧 windows.json（N42）
    const candidates = this.gameMode === 'quick'
      ? opportunitiesForScene(this.state.year, this.state.term, this.state.sceneId)
          .filter((o) => isOpportunityActive(o, this.state.year, this.state.term, this.state.path))
          .map((o) => ({ sign: o as any, isOpportunity: true }))
      : windowsForScene(windowData.windows as WindowSign[], this.state, this.gameMode)
          .map((sign) => ({ sign, isOpportunity: false }));

    const localDistance = this.distance - this.sceneStartDistance;

    for (const { sign } of candidates) {
      // 冲突检查
      const gap = windowHasMinGap(sign.at, scene.length, scene.fixed, scene.slots);
      if (!gap.ok) {
        console.log(`[window:skip] ${sign.id} at=${sign.at} 与事件标记冲突 @${gap.conflict?.at}`);
        continue;
      }

      const view = new WindowSignView(this, sign);
      view.worldX = this.sceneStartDistance + sign.at;

      // 初始状态：快速模式用 opportunityStatus（含 previewed），完整模式用 windowStatus
      if (this.gameMode === 'quick') {
        const initialStatus = opportunityStatus(sign as Opportunity, localDistance, this.state);
        // 进场时已经在范围内也先设为 upcoming，让下一帧正常触发一次提示
        view.status = (initialStatus === 'open_ready' ? 'upcoming' : initialStatus) as any;
        view.onTap = () => {
          if (!this.forkActive) this.tryTakeWindowSign();
        };
      } else {
        view.status = (findRecord(this.state, sign.id)?.result ?? 'upcoming') as any;
      }

      this.windowSigns.push({ sign, view });
      console.log(`[window:add] ${sign.id} @${sign.at} status=${view.status}`);
    }

    // 初始化时如果 distance 已经走过路牌位置（还原存档），补 missed
    for (const w of this.windowSigns) {
      const sign = w.sign as any;
      if (this.gameMode === 'quick') {
        // 新系统：走过 deadline 算 missed（neverExpires 除外）
        const dl = opportunityDeadline(sign as Opportunity);
        if (dl !== null && localDistance >= dl) {
          if (recordMiss(sign as Opportunity, this.state)) recordedNew = true;
          w.view.status = 'missed';
        }
      } else {
        if (!findRecord(this.state, sign.id) && localDistance >= sign.at + (sign.span ?? DEFAULT_WINDOW_SPAN)) {
          missWindow(sign as WindowSign, this.state, localDistance, 'passed');
          w.view.status = 'missed';
        }
      }
    }

    if (recordedNew) this.emitStateChanged([]);
  }

  /** C3/T5：每帧更新路牌状态（update 里紧跟 updateMarkers 之后调用） */
  private updateWindowSigns(): void {
    if (this.transition.isActive || this.transitionPending) return;
    if (this.windowSigns.length === 0) return;
    const localDistance = this.distance - this.sceneStartDistance;
    const isQuick = this.gameMode === 'quick';

    for (const w of this.windowSigns) {
      const sign = w.sign as any;

      // 已 taken 的不再更新
      if (isQuick) {
        if (this.state.flags.includes(`opt_${sign.id}_taken`)) {
          w.view.update(this.distance, this.playerX, false);
          continue;
        }
      } else {
        if (findRecord(this.state, w.sign.id)) {
          w.view.update(this.distance, this.playerX, false);
          continue;
        }
      }

      const prevSt = w.view.status;
      const st: OpportunityViewStatus = isQuick
        ? opportunityStatus(sign as Opportunity, localDistance, this.state)
        : (windowStatus(sign, this.state, localDistance) as OpportunityViewStatus);

      // missed 处理
      if (isQuick) {
        if (st === 'missed' && prevSt !== 'missed') {
          // T5：自动算错过（neverExpires 不会到这里）
          // 从 open_blocked 变成 missed 时显示锁定原因，而不是通用的报名截止
          const opp = sign as Opportunity;
          if (recordMiss(opp, this.state)) {
            // 车票新多一道，立刻刷新顶部
            this.emitStateChanged([]);
          }
          const missedText = prevSt === 'open_blocked'
            ? (w.view.lockedText || opp.lockedText || `${sign.name} · 已截止`)
            : (opp.missText || `${sign.name} · 已截止`);
          bus.emit('ui:toast', { text: missedText, duration: 1600 });
        }
        // open_blocked 时传 lockedText 给 view
        if (st === 'open_blocked') {
          w.view.lockedText = (sign as Opportunity).lockedText ?? '条件未满足';
        } else {
          w.view.lockedText = '';
        }
      } else {
        if (st === 'missed') {
          missWindow(sign, this.state, localDistance, 'passed');
          if (prevSt !== 'missed') {
            bus.emit('ui:toast', { text: `${sign.name} · 已截止`, duration: 1600 });
          }
        }
      }

      w.view.status = st;

      // T5 B36：**每块路牌第一次进入 open_ready 时**触发降速 + 提示音 + 操作说明
      if (prevSt !== 'open_ready' && st === 'open_ready') {
        this.windowSlowdown = { remaining: 0.8, total: 0.8 };
        audio.playSfx('bike_bell');

        const cost = (sign as Opportunity).cost ?? 0;
        const costPart = cost > 0 ? `（精力 −${cost}）` : '';
        const isTouch = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
        // 全局第一块牌子：完整教学提示；之后每块只发一条提示
        if (!this.firstWindowPromptGlobal) {
          this.firstWindowPromptGlobal = true;
          this.windowSlowdown = { remaining: 1.2, total: 1.2 };
          bus.emit('ui:toast', {
            text: isTouch
              ? `机会：${sign.name}  点牌子走进去${costPart}，不要就继续走`
              : `机会：${sign.name}  按 W 走进去${costPart}，不要就按住 D`,
            duration: 3200,
          });
        } else {
          bus.emit('ui:toast', {
            text: isTouch
              ? `机会：${sign.name}  点牌子${costPart}`
              : `机会：${sign.name}  按 W${costPart}`,
            duration: 1800,
          });
        }
      }

      w.view.update(this.distance, this.playerX, st === 'open_ready');
    }
  }

  /** C3/T5：按 W / 上方向键触发进入机会（只处理当前 open_ready 路牌） */
  private tryTakeWindowSign(): boolean {
    if (this.waiting || this.finished || this.timeFlipActive || this.playerReturn !== null) return false;
    if (this.transition.isActive) return false;
    const localDistance = this.distance - this.sceneStartDistance;
    const isQuick = this.gameMode === 'quick';

    // 取最近一个 open_ready 的路牌（at ≤ localDistance ≤ at+span）
    let best: { sign: any; view: WindowSignView; dist: number } | null = null;
    for (const w of this.windowSigns) {
      const st: OpportunityViewStatus = isQuick
        ? opportunityStatus(w.sign as unknown as Opportunity, localDistance, this.state)
        : (windowStatus(w.sign as WindowSign, this.state, localDistance) as OpportunityViewStatus);
      if (st !== 'open_ready') continue;
      const d = localDistance - (w.sign as any).at;
      if (!best || d < best.dist) best = { ...w, dist: d };
    }
    if (!best) return false;

    if (isQuick) {
      // T5 新系统：走 tryTakeOpportunity
      const result = tryTakeOpportunity(best.sign as Opportunity, this.state);
      if (!result.ok) {
        // open_blocked 不会走到这里（前面过滤了 open_ready），但保险起见
        bus.emit('ui:toast', { text: result.blockedReason ?? '条件未满足', duration: 1500 });
        return false;
      }

      // 应用 changes 到 state：effects 已由 tryTakeOpportunity 内的 apply 写入，这里只处理精力、标记与硬撑扣心态
      for (const c of result.changes) {
        if (c.key === 'energy') {
          this.state.energy = (c.value as number) ?? 0;
        } else if (c.key.startsWith('flag:')) {
          const flag = c.key.slice(5);
          if ((c.value as boolean) === true && !this.state.flags.includes(flag)) this.state.flags.push(flag);
        } else if (result.hardPush && c.key === 'mood' && c.delta === -10) {
          this.state.attrs.mood = Math.max(0, Math.min(100, this.state.attrs.mood + c.delta));
        }
      }

      best.view.status = 'taken';
      this.emitStateChanged(result.changes);

      const toastText = result.hardPush
        ? `✓ ${best.sign.name}：${best.sign.takeText} · 硬撑进去（心态 −10）`
        : `✓ ${best.sign.name}：${best.sign.takeText}`;
      bus.emit('ui:toast', { text: toastText, duration: 2200 });

      console.log(`[opportunity:take] ${best.sign.id} hardPush=${result.hardPush}`);
    } else {
      takeWindow(best.sign, this.state, localDistance);
      best.view.status = 'taken';
      console.log(`[window:take] ${best.sign.id}`);
    }

    return true;
  }

  /** C5 Phase 1：为当前场景初始化岔路口候选（每场景最多 1 个 active） */
  private initForks(scene: { scene: string }): void {
    this.currentFork = null;
    this.forkActive = false;
    this.forkRoad.cleanup();

    const candidates = forksForScene((forkData as any).forks as ForkSign[], this.state, this.gameMode);
    // 每场景最多 1 个岔路口（取第一个未选过的）
    this.currentFork = candidates[0] ?? null;
    if (this.currentFork) {
      console.log(`[fork:init] ${this.currentFork.id} in ${scene.scene}`);
    }
  }

  /** C5 Phase 1：每帧查 forkStatus 并在 active 时停住 + 激活 ForkRoad */
  private updateForkApproach(): void {
    if (!this.currentFork) return;
    if (this.forkActive && this.forkRoad.busy) return;

    const localDistance = this.distance - this.sceneStartDistance;
    const st = forkStatus(this.currentFork, this.state, localDistance);

    if (st === 'active' && !this.forkActive) {
      // 第一次进入 active —— 减速停住 + 激活 ForkRoad
      this.forkActive = true;
      this.forkRoad.activate(
        this.currentFork,
        (b) => branchReady(b, this.state),
        this.state.flags.includes('opt_career_talk_taken'),
      );
      this.waiting = true;
      this.speed = 0;
      bus.emit('ui:toast', { text: 'W/S 选路，D 确认', duration: 1500 });
      console.log(`[fork:active] ${this.currentFork.id} at local=${Math.round(localDistance)}`);
      // T3：打开 InputGate——快照激活瞬间已按住的键（防止按住 D 走进岔路后自动 confirm）
      const held = new Set<string>();
      if (this.forwardKey.isDown) held.add('KeyD');
      if (this.upKey.isDown) held.add('KeyW');
      if (this.downKey.isDown) held.add('KeyS');
      this.forkGate.open(this.time.now, held);
    }
  }

  /** C5 Phase 1：处理岔路口期间的 W/S/D 输入
   *  T3：D 确认必须是玩家主动的新按键（InputGate 闸门）。
   *  Phaser Key.justDown=true 映射到 event.repeat=false。
   */
  private handleForkInput(): void {
    if (!this.forkActive || !this.currentFork || this.forkRoad.busy) return;

    const upNow = this.upKey.isDown;
    const downNow = this.downKey.isDown;
    const dNow = this.forwardKey.isDown;
    // T3：keyup 时通知闸门该键已松开
    if (!dNow) this.forkGate.markReleased('KeyD');
    if (!upNow) this.forkGate.markReleased('KeyW');
    if (!downNow) this.forkGate.markReleased('KeyS');

    if (upNow && !this.forkUpWasDown) this.forkRoad.cycleHighlight(-1);
    this.forkUpWasDown = upNow;

    if (downNow && !this.forkDownWasDown) this.forkRoad.cycleHighlight(1);
    this.forkDownWasDown = downNow;

    // T3：D 键确认必须通过 InputGate
    // Phaser 没有 event.repeat 概念——InputGate 条件 2（held 穿过）已经挡住持续按住的情况
    // 激活瞬间 KeyD 已按住 → 必须先 markReleased（玩家真松开再按）
    if (dNow && this.forkGate.consume('fork-d', this.time.now, 'KeyD', false)) {
      const chosen = this.forkRoad.confirm();
      if (chosen && this.currentFork) {
        const result = chooseBranch(this.currentFork, chosen, this.state);
        if (result) {
          console.log(`[fork:choose] ${this.currentFork.id} → ${chosen.id}`);
          // 播放室友退场动画（1.3s）后释放 walking
          this.time.delayedCall(1400, () => {
            this.waiting = false;
            this.forkActive = false;
            this.currentFork = null;
            this.forkRoad.cleanup();
            this.forkUpWasDown = false;
            this.forkDownWasDown = false;
            // T3：关闭闸门
            this.forkGate.close();
          });
        }
      }
    }
  }

  private triggerEvent(index: number): void {
    const item = this.scheduled[index];
    if (!item) return;
    const rawEvent = this.eventsById.get(item.eventId);
    if (!rawEvent) return;
    const event = resolveAtTrigger(rawEvent, this.state, this.eventsById);

    // T10：序章 intro_train_station 之前先弹 Quiz 前测（只在首次、未做过时触发）
    if (OPENING_QUIZ_ENABLED && event.id === INTRO_EVENT_ID && this.state.quizSeed === undefined) {
      this.state.quizSeed = (this.state.seed ^ 0x12345678) >>> 0;
      this.quizPrePending = true;
      this.waiting = true; // 暂停自动前进，等 Quiz 完成
      bus.emit(BUS.QUIZ_PRE_TEST, { state: this.state, quizSeed: this.state.quizSeed });
      return;
    }

    this.waiting = true;
    this.nextIndex = index + 1;
    this.currentEventId = event.id;
    this.timing.setSpan({ category: 'dialog', sceneId: this.state.sceneId, year: this.state.year });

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

    const pickChanges = applyPicks(event, payload.picks ?? [], this.state);
    const changes = [
      ...pickChanges,
      ...(option.effect ? apply(option.effect, this.state) : []),
    ];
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
      skipFeedback: payload.skipFeedback === true && event.id === INTRO_EVENT_ID,
    });
  };

  /** 暂停主场景，启动小游戏；debug 模式只试玩，不挂到事件流程上 */
  private launchMinigame(id: string, debug: boolean): void {
    if (!isMinigameId(id)) return;
    const def = minigameDef(id);
    bus.emit(BUS.MINIGAME_START, { id, title: def.title, instruction: def.instruction });
    this.timing.setSpan({ category: 'minigame', minigameId: id, year: this.state.year, sceneId: this.state.sceneId });
    this.scene.pause();
    // B38：进入小游戏前清掉 Phaser key state + 释放 DOM key state
    // 玩家按住 D 不放时 DOM keydown 不会再发 → HrSix/Interview 永远收不到 D
    this.resetAllKeys();
    try {
      // 模拟派发 keyup 让浏览器把 D/W/RIGHT 视为 released → 之后玩家按 D 会触发新 keydown
      for (const k of ['d', 'D', 'w', 'W', 'ArrowRight']) {
        window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
      }
    } catch { /* 某些无头环境下 dispatchEvent 可能失败，忽略 */ }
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
    this.timing.setSpan({ category: 'dialog', year: this.state.year, sceneId: this.state.sceneId });
    this.refreshAppearance();
    this.emitStateChanged(payload.changes);
    bus.emit(BUS.EVENT_FEEDBACK, {
      eventId: payload.eventId,
      text: payload.result.feedback,
    });
  };

  /** T10：序章 Quiz 前测完成 —— 存答题记录，恢复 RoadScene，继续触发 intro 事件 */
  private readonly handleQuizPreDone = (payload: { record: import('../core/quiz').QuizRecord }): void => {
    if (!this.quizPrePending) return;
    this.state.quizPre = payload.record;
    this.quizPrePending = false;
    // 继续触发 intro_train_station
    const introIdx = this.scheduled.findIndex((s) => s.eventId === INTRO_EVENT_ID);
    if (introIdx >= 0) {
      this.triggerEvent(introIdx);
    }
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
      elapsed: this.timing.totalSeconds,
      mode: this.gameMode,
      timing: this.timing.snapshot(),
    });
  }

  /** 走完时间轴：进入送别长廊，由 FarewellScene 判定结局并交给报告 */
  private finishGame(): void {
    this.state.distance = this.distance;
    clearSave(this.gameMode);
    this.timing.setSpan({ category: 'farewell' });
    this.scene.start('FarewellScene', {
      state: cloneState(this.state),
      durationSeconds: this.timing.totalSeconds,
      gameMode: this.gameMode,
      timing: this.timing.snapshot(),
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
    const wasIntro = payload.eventId === INTRO_EVENT_ID;
    this.waiting = false;
    this.currentEventId = '';
    this.timing.setSpan({
      category: 'walk',
      year: this.state.year,
      sceneId: this.state.sceneId,
      vista: this.timeline.segments[this.segmentIndex]?.scenes[this.sceneIndex]?.vista,
    });
    if (wasIntro && this.introFlashback && this.stationKind === 'intro') {
      this.introFlashback = false;
      this.timeFlipActive = true;
      this.speed = 0;
      this.player.setMoving(false);
      this.stageShot?.playTimeFlip(() => {
        this.timeFlipActive = false;
        this.introArrived = true;
        this.stageShot?.setArrival();
        this.player.setLuggageVisible(true);
        this.scenery?.setTime('day');
        this.saveProgress();
      });
    }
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

  private readonly handleTouch = (event: TouchEvent): void => {
    // 触摸落在对话 / 选项 / 叙事面板等 DOM 界面上时不拦截默认行为，
    // 否则浏览器不会派发 click，触屏玩家点选项和对话框会毫无反应。
    const target = event.target as Element | null;
    if (target?.closest?.('.dialog, .choices, .narrative-frame, .screen, .quiz-layer, .hr-layer, .interview-layer, button, input')) {
      return;
    }
    event.preventDefault();
    const isEnding = event.type === 'touchend' || event.type === 'touchcancel';

    for (const touch of Array.from(event.changedTouches)) {
      if (isEnding) {
        this.rightHalfTouches.delete(touch.identifier);
      } else if (this.isRightHalfTouch(touch.clientX)) {
        if (!this.rightHalfTouches.has(touch.identifier)) {
          audio.vibrate(10);
          this.player?.container.setAlpha(0.86);
          this.time.delayedCall(90, () => this.player?.container.setAlpha(1));
        }
        this.rightHalfTouches.add(touch.identifier);
      } else {
        this.rightHalfTouches.delete(touch.identifier);
      }
    }
  };

  /** 触摸事件先统一换算到 640 宽逻辑坐标，再判断右半屏。 */
  private isRightHalfTouch(clientX: number): boolean {
    const rect = this.game.canvas.getBoundingClientRect();
    const scale = rect.width / GAME_WIDTH;
    return screenToGameX(clientX, rect.left, scale) >= GAME_WIDTH / 2;
  }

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
    if (document.hidden) {
      this.timing.setActive(false, 'hidden');
      this.resetAllKeys();
    } else if (!this.finished) {
      this.timing.setActive(true);
    }
  };

  private readonly handleGamePause = (payload: { paused: boolean }): void => {
    if (payload.paused) {
      this.resetAllKeys();
      this.timing.pause('inactive');
      this.scene.pause();
    } else {
      if (this.scene.isPaused()) this.scene.resume();
      if (!this.finished && !document.hidden) this.timing.setActive(true);
    }
  };

  private readonly handleGameLeave = (payload: { to: 'title' | 'ticket' }): void => {
    if (payload.to !== 'ticket' || this.finished) return;
    this.finished = true;
    this.resetAllKeys();
    this.state.distance = this.distance;
    const ending = resolveEnding(this.state, endingDefs, this.gameMode);
    bus.emit(BUS.GAME_ENDED, {
      ending,
      state: cloneState(this.state),
      durationSeconds: this.timing.totalSeconds,
      gameMode: this.gameMode,
      timing: this.timing.snapshot(),
      early: true,
    });
  };

  private readonly handleWindowBlur = (): void => {
    if (!document.hidden) {
      this.timing.setActive(false, 'inactive');
      this.resetAllKeys();
    }
  };

  private readonly handleWindowFocus = (): void => {
    if (!document.hidden && !this.finished) this.timing.setActive(true);
  };

  /** C8-3：切后台 / blur 时清掉所有按键状态，防止回来后 D 还按着 */
  private resetAllKeys(): void {
    // Phaser Keyboard.Key.reset() 清 isDown / justDown / justUp
    this.forwardKey?.reset();
    this.rightKey?.reset();
    this.upKey?.reset();
    this.downKey?.reset();
    this.spaceKey?.reset();
    // 触屏 hold 也要清
    this.rightHalfTouches.clear();
  }

  private cleanup(): void {
    this.load.off('complete', this.remountCurrentSceneScenery);
    this.remountQueued = false;
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('focus', this.handleWindowFocus);
    this.removeTouchInput();
    // C8-3：兜底清理所有动态添加的场景对象，防止 SHUTDOWN 时残留 tween/timer
    this.forkRoad?.cleanup();
    for (const ws of this.windowSigns) ws.view?.destroy();
    this.windowSigns = [];
    this.scenery?.destroy();
    this.scenery = null;
    this.viewLayer?.destroy();
    this.viewLayer = null;
    this.activeView = null;
    bus.emit(BUS.UI_VIEW, null);
    this.stageShot?.destroy();
    this.stageShot = null;
    this.walkLinkSign?.destroy(true);
    this.walkLinkSign = null;
    this.spawner?.destroy();
    this.cat?.destroy();
    this.cat = null;
    this.debugPanel?.destroy();
    this.debugPanel = null;
    bus.off(BUS.EVENT_END, this.handleEventEnd);
    bus.off(BUS.EVENT_CHOICE, this.handleChoice);
    bus.off(BUS.MINIGAME_END, this.handleMinigameEnd);
    bus.off(BUS.QUIZ_PRE_TEST_DONE, this.handleQuizPreDone);
    bus.off(BUS.GAME_PAUSE, this.handleGamePause);
    bus.off(BUS.GAME_LEAVE, this.handleGameLeave);
    this.timing.pause('inactive');
  }

  private createPlaceholderTextures(): void {
    // WindowSign + ForkRoad 共用的 1×1 纯白占位——setTint() 纯 tint 绘制
    this.createTexture('__blank_pixel', 1, 1, (context) => {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 1, 1);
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
