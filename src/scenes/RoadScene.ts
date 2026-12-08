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
import { defaultTimeForYear, resolveSceneArt, sceneLocalDistance, seasonFromTimeline } from '../core/scenery';
import { catAllowedInScene, catShouldAppear, isCatFriend, resolveNpcProfile } from '../core/characters';
import { normalizeGameMode, MODE_CONFIG } from '../core/mode';
import type { GameMode } from '../core/mode';
import { DurationTracker, emptyDurationSummary } from '../core/duration';
import { Cat } from '../game/characters/Cat';
import { preloadCharacters } from '../game/characters/characterAssets';
import { audio } from '../game/Audio';
import { scheduleScene } from '../core/scheduler';
import type { ScheduledEvent } from '../core/scheduler';
import { createSetupState } from '../core/setup';
import { cloneState, createState } from '../core/state';
import { nextSceneRef, resolveTimeline, sceneLink, sceneStart } from '../core/timeline';
import { INTRO_EVENT_ID, scheduleStickyRecovery, setupOpeningStory } from '../core/storySetup';
import type { TimelineData } from '../core/timeline';
import type { Change, GameEvent, GameState } from '../core/types';
import {
  appearanceData,
  bubbleData,
  eventPool,
  majorDefs,
  sceneDefs,
  sceneArtData,
  timelineForMode,
  traitDefs,
} from '../game/loadStory';
import { Spawner } from '../game/Spawner';
import { Player } from '../game/Player';
import { preloadPlayer } from '../game/playerAssets';
import { drawStation } from '../game/stationView';
import { Scenery } from '../game/scenery/Scenery';
import { pendingSceneryPages, preloadScenery } from '../game/scenery/assets';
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
  /** 当前场景在全局时间轴中的起点；Scenery 只接收场景局部距离。 */
  private sceneStartDistance = 0;
  private speed = 0;
  private aPressCount = 0;
  /** 本局有效时长（秒），用于结局报告与试玩码 */
  private elapsed = 0;

  private state!: GameState;
  private timeline: TimelineData = timelineForMode('full');
  private gameMode: GameMode = 'full';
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
  private cat: Cat | null = null;
  private catCheckedScene = '';
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private stationView: { root: Phaser.GameObjects.Container; train: Phaser.GameObjects.Container } | null = null;
  private scenery: Scenery | null = null;
  private sceneryYear = 0;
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
    this.cutscene = false;
    this.walkLook = 0;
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
      this.timeline = resolveTimeline(timelineForMode(this.gameMode), this.state);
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
      // 二周目检测：之前通过任意结局 → 标记 newGamePlus
      this.state.newGamePlus = getCleared() !== null;
      setupOpeningStory(this.state);
      this.timeline = resolveTimeline(timelineForMode(this.gameMode), this.state);
      this.enterScene(0, 0);
    } else {
      // 直接进入场景时的兜底
      this.state = createState('computer', '', '', '', Date.now() >>> 0);
      this.state.newGamePlus = getCleared() !== null;
      setupOpeningStory(this.state);
      this.timeline = resolveTimeline(timelineForMode(this.gameMode), this.state);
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
      },
    );
    this.spawner.enterScene(sceneStart(this.timeline, this.segmentIndex, this.sceneIndex), this.spawnerContext());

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
    this.elapsed = this.timing.totalSeconds;

    if (Phaser.Input.Keyboard.JustDown(this.aKey) || Phaser.Input.Keyboard.JustDown(this.leftKey)) {
      this.playRewindEasterEgg();
    }
    this.handleDebugKeys();

    if (this.transition.isActive && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.transition.skip();
    }

    const upcoming = this.scheduled[this.nextIndex];
    const isForwardHeld =
      this.cutscene
      || this.forwardKey.isDown || this.rightKey.isDown || this.rightHalfTouches.size > 0;

    // 学年越高走得越快；心态低时再乘一个减速；医学专业临床医学 5 年制梗 → 加速 20% 控制时长
    const yearMul = YEAR_SPEED[this.state.year] ?? 1;
    const majorMul = this.state.major === 'medicine' ? 1.2 : 1;
    // 名场面按场景级 speed 放慢（默认 1）。
    const sceneSpeed = this.timeline.segments[this.segmentIndex]?.scenes[this.sceneIndex]?.speed ?? 1;
    const baseSpeed = WALK_SPEED * yearMul * majorMul * (this.appearance?.speedMul ?? 1) * sceneSpeed * MODE_CONFIG[this.gameMode].walkSpeedMul;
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
          this.timeline = resolveTimeline(timelineForMode(this.gameMode), this.state);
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

    this.scenery?.update(sceneLocalDistance(this.distance, this.sceneStartDistance));
    if (this.stationView) {
      this.sky.tilePositionX = Math.round(this.distance * PARALLAX.sky);
      this.distant.tilePositionX = Math.round(this.distance * PARALLAX.skyline);
      this.ground.tilePositionX = Math.round(this.distance * PARALLAX.ground);
    }

    this.player.setMoving(this.speed > 1);
    this.updateWalkFeel(dt);

    this.updateMarkers();
    // cutscene 型名场面不出气泡。
    if (!this.cutscene) this.spawner?.update(delta);
    this.updateCat(delta);
    this.updateDebugText();
  }

  /** 镜头轻微前瞻 + 脚步音效 + 起步前倾；只改表现，不改 distance / 事件坐标。 */
  private walkLook = 0;
  private stepAccumulator = 0;
  private updateWalkFeel(dt: number): void {
    const moving = this.speed > 1;
    const targetLook = moving ? 10 * Math.min(1, this.speed / 220) : 0;
    this.walkLook += (targetLook - this.walkLook) * Math.min(1, dt * (moving ? 3.2 : 1.6));
    const vistaPullback = this.timeline.segments[this.segmentIndex]?.scenes[this.sceneIndex]?.pullback ?? 0;
    this.cameras.main.setScroll(-Math.round(this.walkLook * (1 - vistaPullback * 0.6)), 0);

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
    // 只有真正在播放序章闪回时才用专属站台盖住通用 Scenery；
    // 已看过序章的读档 / 二周目仍应显示普通车站。
    const atOpeningStation = scene.scene === 'train_station' && this.state.year === 1 && this.state.term === 'autumn' && this.introFlashback;
    // 毕业夜名场面的站台段：与序章同一构图（专属站台 + 毕业专列）。
    const atGraduationPlatform = scene.vista === 'graduation_night' && scene.scene === 'train_station';
    const stationMode = atOpeningStation || atGraduationPlatform;
    // 序章闪回使用黄昏站台；闪回结束后同一火车站恢复白天 / 学年默认时段。
    const openingTime = atOpeningStation ? 'dusk' as const : undefined;
    this.stationView?.root.destroy(true);
    this.stationView = stationMode
      ? drawStation(this, {
          dusk: this.introFlashback || atGraduationPlatform,
          trainLabel: this.introFlashback || atGraduationPlatform ? 'K 2026 · 毕业专列' : 'K 2022 · 报到',
        })
      : null;
    for (const layer of [this.sky, this.distant, this.ground]) {
      layer.setVisible(stationMode);
    }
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
    this.mountScenery(scene.scene, scene.length, segment.year, segment.season, start, stationMode, segmentIndex, sceneIndex, openingTime);
    const link = sceneLink(this.timeline, segmentIndex, sceneIndex);
    const sceneDef = sceneDefs.find((item) => item.id === scene.scene);
    if (link === 'walk' && sceneIndex > 0) this.showWalkLinkSign(sceneDef?.name ?? scene.scene, scene.transitionLength ?? 420);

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
    this.spawner?.enterScene(start, this.spawnerContext());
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
      const alive = this.cat.update(Math.min(deltaMs, 50) / 1000, this.speed > 1, localDistance);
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
      const introStation = scene.scene === 'train_station' && this.introFlashback;
      this.mountScenery(
        scene.scene,
        scene.length,
        segment.year,
        segment.season,
        sceneStart(this.timeline, this.segmentIndex, this.sceneIndex),
        introStation,
        this.segmentIndex,
        this.sceneIndex,
        introStation ? 'dusk' : undefined,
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
    // 名场面 / 季节 / 条件变体（例如道心破碎灰调版）在这里统一解析。
    const config = resolveSceneArt(baseConfig, {
      vista: sceneEntry?.vista,
      vistas: sceneArtData.vistas,
      season: resolvedSeason,
      state: this.state,
    });
    const nextRef = nextSceneRef(this.timeline, segmentIndex, sceneIndex);
    const nextScene = nextRef ? this.timeline.segments[nextRef.segmentIndex]?.scenes[nextRef.sceneIndex] : undefined;
    const nextLink = nextRef ? sceneLink(this.timeline, nextRef.segmentIndex, nextRef.sceneIndex) : undefined;
    const nextBase = nextScene ? sceneArtData.scenes[nextScene.scene] : undefined;
    const nextConfig = nextBase
      ? resolveSceneArt(nextBase, { vista: nextScene?.vista, vistas: sceneArtData.vistas, season: resolvedSeason, state: this.state })
      : undefined;
    this.scenery = new Scenery(this, {
      config,
      length,
      seed: this.state.seed,
      year,
      season,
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
    if (link === 'walk') {
      // 同校步行不再用 250ms 路牌黑屏；过渡带由场景配置与路牌 / 行道树承接。
      return;
    }
    if (link === 'subway') {
      this.transition.play('subway', label, () => undefined);
    } else if (link === 'train' || segment.term === 'winter' || segment.term === 'summer') {
      this.transition.play('train', label, () => undefined);
    } else if (link === 'timeskip' || segment.year !== prevYear || segment.term !== prevTerm) {
      this.transition.play('semester', label, () => undefined);
    } else {
      this.transition.play('scene', def?.name ?? scene?.scene ?? '', () => undefined);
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
    this.walkLinkSign = this.add.container(PLAYER_SCREEN_X + 150, 238, [background, label]).setDepth(6).setAlpha(0);
    this.tweens.add({ targets: this.walkLinkSign, alpha: 1, duration: 220, yoyo: true, hold: 800 });
    // transitionLength 只是数据驱动的过渡带长度；路牌显示时长随其略变，不阻塞行走。
    this.time.delayedCall(Math.min(1500, transitionLength * 2), () => {
      this.tweens.add({ targets: this.walkLinkSign, alpha: 0, duration: 260, onComplete: () => this.walkLinkSign?.destroy(true) });
    });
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

    const changes = option.effect ? apply(option.effect, this.state) : [];
    if (option.effect?.path) {
      // 选完方向后，重新解析带 path 条件的分支场景
      this.timeline = resolveTimeline(timelineForMode(this.gameMode), this.state);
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
    if (wasIntro && this.introFlashback) {
      this.introFlashback = false;
      // 序章闪回结束：撤掉毕业专列覆盖物，露出通用车站场景。
      this.stationView?.root.destroy(true);
      this.stationView = null;
      for (const layer of [this.sky, this.distant, this.ground]) layer.setVisible(false);
      this.scenery?.setVisible(true);
      this.scenery?.setTime(this.timeline.segments[this.segmentIndex]?.time ?? defaultTimeForYear(this.state.year));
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

  private updateDebugText(): void {
    const def = sceneDefs.find((item) => item.id === this.state.sceneId);
    const sceneName = def ? def.name : this.state.sceneId || '-';
    const art = this.scenery?.getStats();
    const duration = this.timing.snapshot();
    this.debugText.setText(
      `seed ${this.state.seed}  ${sceneName} ${this.state.year}-${this.state.term}\n` +
        `distance ${Math.floor(this.distance)} / ${this.sceneEnd}\n` +
        `speed ${this.speed.toFixed(1)}  event ${this.nextIndex}/${this.scheduled.length}` +
        (art ? `  FPS ${art.fps} 物件 ${art.objects}/300 ${art.memoryMB}MB` : '') +
        `  NPC ${this.spawner?.getStats().count ?? 0}  ${this.gameMode} ${duration.totalSeconds}s ` +
        `walk ${duration.byCategory.walk}s dialog ${duration.byCategory.dialog}s ` +
        `mini ${duration.byCategory.minigame}s` +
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
      } else if (touch.clientX >= this.screenMidpoint()) {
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

  private screenMidpoint(): number {
    const rect = this.game.canvas.getBoundingClientRect();
    return rect.left + rect.width / 2;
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
    if (document.hidden) this.timing.setActive(false, 'hidden');
    else if (!this.finished) this.timing.setActive(true);
  };

  private readonly handleWindowBlur = (): void => {
    if (!document.hidden) this.timing.setActive(false, 'inactive');
  };

  private readonly handleWindowFocus = (): void => {
    if (!document.hidden && !this.finished) this.timing.setActive(true);
  };

  private cleanup(): void {
    this.load.off('complete', this.remountCurrentSceneScenery);
    this.remountQueued = false;
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('focus', this.handleWindowFocus);
    this.removeTouchInput();
    this.scenery?.destroy();
    this.scenery = null;
    this.walkLinkSign?.destroy(true);
    this.walkLinkSign = null;
    this.spawner?.destroy();
    this.cat?.destroy();
    this.cat = null;
    bus.off(BUS.EVENT_END, this.handleEventEnd);
    bus.off(BUS.EVENT_CHOICE, this.handleChoice);
    bus.off(BUS.MINIGAME_END, this.handleMinigameEnd);
    this.timing.pause('inactive');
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
