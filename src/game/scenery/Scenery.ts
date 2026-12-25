import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, FEATURE_SIGNBOARDS } from '../../config';
import { buildSceneLayout, seasonFromTimeline, seasonalFrame, seasonalGroundFrame } from '../../core/scenery';
import {
  BAND_PARALLAX,
  PARALLAX_FACTORS,
  SCENERY_BUILDING_Y,
  SCENERY_GROUND_Y,
  SCENERY_MAX_VISIBLE_OBJECTS,
  VISTA_PULLBACK_OFFSET_Y,
  WEATHER_PARTICLE_LIMITS,
  parallaxBandFactorsFor,
  parallaxFactorsFor,
} from '../../core/sceneryTypes';
import type {
  SceneArtConfig,
  SceneLayout,
  SceneryBand,
  SceneryFrameKind,
  SceneryLayer,
  ScenerySeason,
  SceneryTime,
  SceneryWeather,
} from '../../core/sceneryTypes';
import { ChunkBuilder } from './ChunkBuilder';
import { ParallaxLayer, createGroundTile, createGroundBandTile } from './ParallaxLayer';
import { SignboardManager } from './SignboardManager';
import { atlasTextureKey, memoryEstimateForYear, preloadNextYear, sceneryManifest } from './assets';

/** 环境动态粒子总量上限（与天气粒子分开统计）。 */
const AMBIENT_PARTICLE_BUDGET = 40;
/** 季节天空色调的混合强度：1 会把白天压暗，0.3 只带一点季节倾向。 */
const SKY_TINT_STRENGTH = 0.3;

export interface SceneryOptions {
  config: SceneArtConfig;
  length: number;
  seed: number;
  year: number;
  season?: string;
  time?: SceneryTime;
  weather?: SceneryWeather;
  transitionLength?: number;
  lookahead?: import('../../core/scenery').LayoutLookahead;
  /** 名场面 id，写入布局 */
  vista?: string;
  /** 名场面拉远强度 0～1；进入场景时直接生效 */
  pullback?: number;
  /** manifest 的季节替代帧表 */
  seasonalMap?: Record<string, Partial<Record<ScenerySeason, string>>>;
  /** 需要空出来的场景内 x 位置（机会牌 / 事件「！」牌） */
  keepClear?: number[];
  /** 有值时只保留 layer 在其中的物件 */
  onlyLayers?: string[];
}

export interface SceneryStats {
  fps: number;
  objects: number;
  chunks: number;
  memoryMB: number;
  overBudget: boolean;
}

// 所有渐变停靠色均属于 art-bible 的 D-40；时段 tint 是乘法调制，不新增色板。
const SKY_COLORS: Record<SceneryTime, [string, string, string]> = {
  dawn: ['#2f3550', '#8a8fa8', '#e2b18d'],
  day: ['#5f8fbd', '#9fc4d8', '#e2b18d'],
  dusk: ['#2b2440', '#a86658', '#e2b18d'],
  night: ['#1a1a24', '#2a2f3d', '#35589c'],
};

/** 场景美术总控：core 布局 + Phaser 层渲染 + 天气 / 时段 / 统计。 */
export class Scenery {
  readonly layout: SceneLayout;
  private readonly chunkBuilder: ChunkBuilder;
  private readonly layers: ParallaxLayer[] = [];
  private readonly sky: Phaser.GameObjects.Image;
  private readonly stars: Phaser.GameObjects.Graphics;
  private readonly skyBodies: Phaser.GameObjects.Graphics;
  private readonly clouds: Phaser.GameObjects.TileSprite;
  private ground: Phaser.GameObjects.TileSprite | null = null;
  /** F6：地面三带 + 可选覆盖层（back / walk / front + overlay）。 */
  private groundTiles: {
    back?: Phaser.GameObjects.TileSprite | null;
    walk?: Phaser.GameObjects.TileSprite | null;
    front?: Phaser.GameObjects.TileSprite | null;
    overlay?: Phaser.GameObjects.TileSprite | null;
  } | null = null;
  /** 地面 tile 的扁平列表：每帧滚动直接遍历，不再 Object.entries 分配。 */
  private groundTileList: Array<{ tile: Phaser.GameObjects.TileSprite; band: SceneryBand | null }> = [];
  private weatherEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private weatherOverlay: Phaser.GameObjects.Rectangle;
  private weatherTexture = '';
  private time: SceneryTime;
  private weather: SceneryWeather;
  private season: ScenerySeason;
  private distance = 0;
  private lastGroundFrame = '';
  private nextYearQueued = false;
  private activeChunks = 0;
  private fps = 60;
  private visible = true;
  private factors: Record<SceneryLayer, number> = PARALLAX_FACTORS;
  /** F6：Band 级系数，地面 tile 和 ParallaxLayer 物件共用。名场面拉远时一起插值。 */
  private bandFactors: Record<SceneryBand, number> = BAND_PARALLAX;
  private vistaMix = 0;
  private vistaTween: Phaser.Tweens.Tween | null = null;
  private readonly ambientObjects: Phaser.GameObjects.GameObject[] = [];
  private readonly ambientTimers: Phaser.Time.TimerEvent[] = [];
  private readonly seasonalMap?: Record<string, Partial<Record<ScenerySeason, string>>>;
  private readonly config: SceneArtConfig;
  private frameOverlay: Phaser.GameObjects.Graphics | null = null;
  private reflection: Phaser.GameObjects.TileSprite | null = null;
  private reflectionTimer: Phaser.Time.TimerEvent | null = null;
  /** C3 招牌管理器：为地标家族挂 Canvas 纹理招牌；F0 止血阶段可整体关闭 */
  private signboard?: SignboardManager;

  /** 对外暴露 signboard 数量供 testHooks / autotest 检查 */
  get signboardCount(): number { return this.signboard?.entryCount ?? 0; }

  constructor(private readonly scene: Phaser.Scene, options: SceneryOptions) {
    this.time = options.time ?? options.config.time ?? 'day';
    this.weather = options.weather ?? options.config.weather ?? 'clear';
    this.season = seasonFromTimeline(options.season);
    this.config = options.config;
    this.seasonalMap = options.seasonalMap ?? sceneryManifest.seasonal;
    this.layout = buildSceneLayout({
      config: options.config,
      length: options.length,
      seed: options.seed,
      year: options.year,
      time: this.time,
      weather: this.weather,
      season: this.season,
      transitionLength: options.transitionLength,
      lookahead: options.lookahead,
      vista: options.vista,
      seasonalMap: options.seasonalMap,
      keepClear: options.keepClear,
      onlyLayers: options.onlyLayers,
    });
    this.chunkBuilder = new ChunkBuilder(this.layout);
    this.factors = parallaxFactorsFor(options.pullback ?? 0);
    this.bandFactors = parallaxBandFactorsFor(options.pullback ?? 0);
    this.vistaMix = options.pullback ?? 0;

    this.sky = scene.add.image(-16, 0, this.skyTexture(this.time)).setOrigin(0).setDepth(-100).setDisplaySize(GAME_WIDTH + 32, GAME_HEIGHT);
    this.stars = scene.add.graphics().setDepth(-99);
    this.skyBodies = scene.add.graphics().setDepth(-98);
    this.clouds = scene.add.tileSprite(-16, 24, GAME_WIDTH + 32, 110, this.cloudTexture()).setOrigin(0).setDepth(-97).setAlpha(0.28);
    this.weatherOverlay = scene.add.rectangle(-16, 0, GAME_WIDTH + 32, GAME_HEIGHT, 0x7888a0, 0).setOrigin(0).setDepth(29);
    this.drawStars();
    this.drawSkyBody();
    this.layers = [
      new ParallaxLayer(scene, 'skyline', -80),
      new ParallaxLayer(scene, 'buildings', -50),
      new ParallaxLayer(scene, 'props', 0),
      new ParallaxLayer(scene, 'foreground', 20),
    ];

    // F2 招牌：为唯一的主地标准备 Texture + Sprite，挂到 buildings layer.container 里
    if (FEATURE_SIGNBOARDS) {
      const buildingsLayer = this.layers.find((l) => l.layer === 'buildings');
      this.signboard = new SignboardManager(scene, {
        time: this.time,
        season: this.season,
        manifest: sceneryManifest,
        layer: buildingsLayer,
      });
      this.signboard.prepare(this.layout.instances, this.config.sceneIdentity?.signboard, this.config.id);
    }

    this.setGround(this.layout.ground);
    this.setWeather(this.weather);
    this.setAmbient(this.layout.ambient);
    this.applySkyTint();
    this.setFrame(options.config.frame);
    this.setReflection(options.config.reflection === true);
  }

  /** 季节天空微调：只对天空层做 tint，不改渐变贴图。 */
  private applySkyTint(): void {
    const seasonal = this.config.seasonal?.[this.season];
    const tint = seasonal?.skyTint ?? this.config.skyTint ?? this.layout.skyTint;
    this.layout.skyTint = tint;
    if (!tint) {
      this.sky.setTint(0xffffff);
      return;
    }
    // 只取季节色的一小部分强度：整幅相乘会把白天压成夜晚。
    const value = Number.parseInt(tint.replace('#', ''), 16);
    const mix = (channel: number): number => Math.round(255 + (channel - 255) * SKY_TINT_STRENGTH);
    const r = mix((value >> 16) & 0xff);
    const g = mix((value >> 8) & 0xff);
    const b = mix(value & 0xff);
    this.sky.setTint((r << 16) | (g << 8) | b);
  }

  /**
   * 环境动态：落叶 / 花瓣 / 雪粒 / 飞鸟 / 蒸汽用粒子，烟花用定时爆发，
   * 霓虹闪烁与风筝用单个对象。粒子总量上限 40，计入对象预算。
   */
  setAmbient(kinds: string[]): void {
    this.clearAmbient();
    this.layout.ambient = [...kinds];
    let budget = AMBIENT_PARTICLE_BUDGET;
    for (const kind of kinds) {
      if (kind === 'fireworks') {
        const emitter = this.scene.add.particles(0, 0, this.ambientTexture('fireworks'), {
          lifespan: 900,
          speed: { min: 40, max: 120 },
          angle: { min: 0, max: 360 },
          gravityY: 60,
          scale: { start: 1, end: 0.4 },
          blendMode: Phaser.BlendModes.ADD,
          emitting: false,
          maxParticles: 30,
        });
        emitter.setDepth(30);
        this.ambientObjects.push(emitter);
        this.ambientTimers.push(this.scene.time.addEvent({
          delay: 1100,
          loop: true,
          callback: () => {
            if (!this.visible) return;
            emitter.explode(10, 120 + Math.random() * 400, 40 + Math.random() * 90);
          },
        }));
        budget -= 10;
        continue;
      }
      if (kind === 'neon_flicker') {
        const glow = this.scene.add.rectangle(0, SCENERY_BUILDING_Y - 70, GAME_WIDTH, 26, 0xffd76a, 0.12)
          .setOrigin(0)
          .setDepth(29)
          .setBlendMode(Phaser.BlendModes.ADD);
        this.ambientObjects.push(glow);
        this.ambientTimers.push(this.scene.time.addEvent({
          delay: 140,
          loop: true,
          callback: () => glow.setAlpha(Math.random() < 0.25 ? 0.04 : 0.14),
        }));
        continue;
      }
      if (kind === 'kite') {
        const frame = sceneryManifest.frames['kite_f0'];
        if (!frame) continue;
        const kite = this.scene.add.image(420, 96, atlasTextureKey(frame.atlas), frame.frame).setDepth(28);
        this.scene.tweens.add({
          targets: kite,
          y: 76,
          x: 452,
          duration: 2600,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
        this.ambientObjects.push(kite);
        continue;
      }
      const count = kind === 'birds' ? 6 : kind === 'steam' ? 8 : kind === 'snow_flakes' ? 14 : 12;
      const used = Math.max(2, Math.min(count, budget));
      budget -= used;
      const emitter = this.scene.add.particles(0, 0, this.ambientTexture(kind), {
        x: { min: -20, max: GAME_WIDTH + 20 },
        y: kind === 'steam' ? { min: 200, max: 250 } : kind === 'birds' ? { min: 40, max: 120 } : -10,
        lifespan: kind === 'birds' ? 5200 : 4600,
        speedX: kind === 'birds' ? { min: 30, max: 60 } : { min: -20, max: 12 },
        speedY: kind === 'birds' ? { min: -6, max: 6 } : kind === 'steam' ? { min: -30, max: -14 } : { min: 26, max: 58 },
        scale: { start: 1, end: kind === 'steam' ? 1.6 : 0.7 },
        alpha: { start: kind === 'steam' ? 0.5 : 0.9, end: 0 },
        frequency: kind === 'birds' ? 900 : 320,
        quantity: 1,
        maxParticles: used,
      });
      emitter.setDepth(30);
      this.ambientObjects.push(emitter);
    }
  }

  private ambientTexture(kind: string): string {
    const key = `scenery-ambient-${kind}`;
    if (this.scene.textures.exists(key)) return key;
    const color = kind === 'leaves' ? '#d6b85c'
      : kind === 'petals' ? '#e05a76'
      : kind === 'snow_flakes' ? '#e8e8f0'
      : kind === 'birds' ? '#2b2440'
      : kind === 'fireworks' ? '#ffd76a'
      : '#e6e9f2';
    const size = kind === 'birds' ? 4 : 3;
    const texture = this.scene.textures.createCanvas(key, size, size);
    const context = texture?.getContext();
    if (texture && context) {
      context.fillStyle = color;
      context.fillRect(0, 0, size, kind === 'birds' ? 2 : size);
      texture.refresh();
    }
    return key;
  }

  private clearAmbient(): void {
    for (const timer of this.ambientTimers) timer.remove(false);
    this.ambientTimers.length = 0;
    for (const object of this.ambientObjects) object.destroy();
    this.ambientObjects.length = 0;
  }

  /**
   * 屏幕级取景框：把整幅场景当作窗外景色。只画车厢内壁、窗柱、窗台与玻璃反光，
   * 不缩放相机，因此 UI 与像素对齐都不受影响。
   */
  private setFrame(kind?: SceneryFrameKind): void {
    this.frameOverlay?.destroy();
    this.frameOverlay = null;
    if (kind !== 'train_window') return;
    const g = this.scene.add.graphics().setDepth(45);
    const top = 26;
    const bottom = GAME_HEIGHT - 44;
    const side = 22;
    const pillar = 14;
    // 车厢内壁
    g.fillStyle(0x2a2f3d, 1);
    g.fillRect(0, 0, GAME_WIDTH, top);
    g.fillRect(0, bottom, GAME_WIDTH, GAME_HEIGHT - bottom);
    g.fillRect(0, 0, side, GAME_HEIGHT);
    g.fillRect(GAME_WIDTH - side, 0, side, GAME_HEIGHT);
    g.fillRect(210, 0, pillar, GAME_HEIGHT);
    g.fillRect(416, 0, pillar, GAME_HEIGHT);
    // 窗框内侧受光边（左上主光）
    g.fillStyle(0x4b5166, 1);
    g.fillRect(side, top, GAME_WIDTH - side * 2, 3);
    g.fillRect(side, top, 3, bottom - top);
    g.fillRect(210, top, 3, bottom - top);
    g.fillRect(416, top, 3, bottom - top);
    g.fillRect(side, bottom - 3, GAME_WIDTH - side * 2, 3);
    // 窗台木条
    g.fillStyle(0x8a6248, 1);
    g.fillRect(0, bottom + 3, GAME_WIDTH, 6);
    g.fillStyle(0xa86658, 1);
    g.fillRect(0, bottom + 3, GAME_WIDTH, 2);
    // 玻璃反光：三块玻璃各一道斜向亮带
    g.fillStyle(0xe6e9f2, 0.07);
    for (const x of [70, 276, 482]) {
      g.fillPoints([
        new Phaser.Geom.Point(x, bottom - 6),
        new Phaser.Geom.Point(x + 46, bottom - 6),
        new Phaser.Geom.Point(x + 96, top + 6),
        new Phaser.Geom.Point(x + 50, top + 6),
      ], true);
    }
    this.frameOverlay = g;
  }

  /** 地面积水倒影：随地面滚动的加色亮带，亮度跟着霓虹抖动。 */
  private setReflection(enabled: boolean): void {
    this.reflectionTimer?.remove(false);
    this.reflectionTimer = null;
    this.reflection?.destroy();
    this.reflection = null;
    if (!enabled) return;
    const key = 'scenery-reflection';
    if (!this.scene.textures.exists(key)) {
      const texture = this.scene.textures.createCanvas(key, 256, 64);
      const context = texture?.getContext();
      if (texture && context) {
        const bands: Array<[number, number, number, number, string]> = [
          [18, 8, 70, 4, '#ffd76a'],
          [96, 22, 54, 3, '#6fd3e8'],
          [160, 12, 64, 4, '#e05a76'],
          [40, 40, 88, 5, '#ffd76a'],
          [140, 46, 60, 4, '#6fd3e8'],
          [210, 30, 40, 3, '#ffd76a'],
        ];
        for (const [x, y, w, h, color] of bands) {
          context.fillStyle = color;
          context.globalAlpha = 0.5;
          context.fillRect(x, y, w, h);
          context.globalAlpha = 0.25;
          context.fillRect(x + 6, y + h + 2, Math.max(4, w - 12), 2);
        }
        texture.refresh();
      }
    }
    this.reflection = this.scene.add.tileSprite(-16, SCENERY_GROUND_Y, GAME_WIDTH + 32, 64, key)
      .setOrigin(0)
      .setDepth(-9)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.55);
    this.reflectionTimer = this.scene.time.addEvent({
      delay: 140,
      loop: true,
      callback: () => this.reflection?.setAlpha(Math.random() < 0.25 ? 0.3 : 0.6),
    });
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.sky.setVisible(visible);
    this.stars.setVisible(visible && this.time === 'night');
    this.skyBodies.setVisible(visible);
    this.clouds.setVisible(visible);
    this.ground?.setVisible(visible);
    if (this.groundTiles) {
      (['back', 'walk', 'front', 'overlay'] as const).forEach((k) => this.groundTiles?.[k]?.setVisible(visible));
    }
    this.weatherOverlay.setVisible(visible);
    for (const layer of this.layers) layer.setVisible(visible);
    this.weatherEmitter?.setVisible(visible);
    for (const object of this.ambientObjects) {
      if ('setVisible' in object) {
        (object as unknown as Phaser.GameObjects.Components.Visible).setVisible(visible);
      }
    }
    this.frameOverlay?.setVisible(visible);
    this.reflection?.setVisible(visible);
  }

  update(distance: number): void {
    if (!this.visible) return;
    this.distance = distance;
    const result = this.chunkBuilder.update(distance, 640, 640, this.factors);
    this.activeChunks = result.max - result.min + 1;
    const offsetY = Math.round(VISTA_PULLBACK_OFFSET_Y * this.vistaMix);
    const elapsed = this.scene.time.now / 1000;
    for (const layer of this.layers) {
      // ChunkBuilder 已按层分好组（块范围变化时才重算），这里不再每帧 filter。
      // F6：同时传 factors（Layer 级，ChunkBuilder 兼容）和 bandFactors（Band 级，实例 x 计算用）。
      // ParallaxLayer 优先用 bandFactors 实时查 band 系数，不再信任固化的 item.factor。
      layer.update(
        distance, result.byLayer[layer.layer], this.time, this.layout.lights.windows,
        this.factors, offsetY, elapsed, this.bandFactors,
      );
    }
    // F6：地面三带 tile 和它上面的 band 物件用同一个系数——"脚下那条地面带的速度"。
    // 地面带 ↔ band 映射：back→props_back, walk→props_walk, front→props_front, overlay→props_walk。
    const bands = this.bandFactors;
    const tiles = this.groundTileList;
    for (let i = 0; i < tiles.length; i++) {
      const entry = tiles[i];
      entry.tile.tilePositionX = Math.round(distance * (entry.band ? bands[entry.band] : 1));
    }
    if (this.reflection) this.reflection.tilePositionX = Math.round(distance);
    this.clouds.tilePositionX = Math.round(distance * this.factors.sky);
    // C3 招牌跟随视差滚动（F0 关闭后 signboard 为 undefined，空安全跳过）
    this.signboard?.update(distance);
    if (!this.nextYearQueued && distance > this.layout.length * 0.55) {
      this.nextYearQueued = true;
      this.scene.load.once('complete', () => {
        if (!this.scene.sys.isActive()) return;
        this.chunkBuilder.reset();
      });
      const queued = preloadNextYear(this.scene, this.layout.year);
      if (queued > 0) this.scene.load.start();
    }
  }

  setTime(time: SceneryTime): void {
    this.time = time;
    this.layout.time = time;
    this.sky.setTexture(this.skyTexture(time));
    this.applySkyTint();
    this.stars.setVisible(time === 'night');
    this.clouds.setAlpha(time === 'night' ? 0.1 : time === 'dusk' || time === 'dawn' ? 0.18 : 0.28);
    this.drawSkyBody();
  }

  setWeather(weather: SceneryWeather): void {
    this.weather = weather;
    this.layout.weather = weather;
    this.clearWeather();
    this.weatherOverlay.setAlpha(weather === 'cloudy' ? 0.13 : weather === 'rain' ? 0.1 : weather === 'snow' ? 0.06 : 0);
    if (weather === 'clear' || weather === 'cloudy') return;
    const key = this.ensureWeatherTexture(weather);
    const limit = WEATHER_PARTICLE_LIMITS[weather];
    const emitter = this.scene.add.particles(0, 0, key, {
      x: { min: -40, max: GAME_WIDTH + 40 },
      y: weather === 'rain' ? -20 : { min: -30, max: 80 },
      lifespan: weather === 'rain' ? 900 : 4200,
      speedY: weather === 'rain' ? { min: 520, max: 720 } : { min: 35, max: 75 },
      speedX: weather === 'rain' ? -90 : { min: -25, max: 15 },
      scale: { start: weather === 'rain' ? 1 : 0.8, end: 0.7 },
      quantity: 2,
      frequency: weather === 'rain' ? 18 : 70,
      maxParticles: limit,
      blendMode: weather === 'rain' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL,
    });
    emitter.setDepth(30);
    this.weatherEmitter = emitter;
  }

  setSeason(season: ScenerySeason): void {
    this.season = season;
    this.layout.season = season;
    for (const group of Object.values(this.layout.groups)) {
      for (const item of group) {
        item.season = season;
        item.frame = seasonalFrame(item.asset, season, this.seasonalMap);
      }
    }
    // 季节只改变帧，不重排位置；重建当前块精灵即可。
    for (const layer of this.layers) layer.clear();
    this.chunkBuilder.reset();
    // 季节变化：重算每条带（back / walk / front / overlay）的季节帧，然后整体更新。
    const gl = this.layout.ground;
    const bands = gl.bands;
    gl.frame = seasonalGroundFrame(gl.key, season, this.seasonalMap); // 兼容旧字段
    bands.back.frame = seasonalGroundFrame(bands.back.key, season, this.seasonalMap);
    bands.walk.frame = seasonalGroundFrame(bands.walk.key, season, this.seasonalMap);
    bands.front.frame = seasonalGroundFrame(bands.front.key, season, this.seasonalMap);
    if (gl.overlay) {
      const overlaySeasonalMap = season === 'winter' ? this.seasonalMap : undefined; // 夏季无雪 / 秋无叶
      gl.overlay.frame = seasonalGroundFrame(gl.overlay.key, season, overlaySeasonalMap);
      if (!overlaySeasonalMap) gl.overlay = undefined;
    }
    this.setGround(this.layout.ground);
    this.applySkyTint();
    this.update(this.distance);
  }

  /**
   * 名场面「拉远」：只改各层视差系数与远景偏移，不缩放相机，
   * 因此 UI、主角与像素对齐都不受影响。
   */
  setVistaMix(mix: number, immediate = false): void {
    const target = Math.max(0, Math.min(1, mix));
    this.vistaTween?.stop();
    this.vistaTween = null;
    if (immediate || Math.abs(target - this.vistaMix) < 0.001) {
      this.applyVistaMix(target);
      return;
    }
    const state = { mix: this.vistaMix };
    this.vistaTween = this.scene.tweens.add({
      targets: state,
      mix: target,
      duration: 800,
      ease: 'Sine.easeInOut',
      onUpdate: () => this.applyVistaMix(state.mix),
      onComplete: () => {
        this.vistaTween = null;
      },
    });
  }

  private applyVistaMix(mix: number): void {
    this.vistaMix = mix;
    this.factors = parallaxFactorsFor(mix);
    // F6：Band 级系数也要插值，地面 tile 和 ParallaxLayer 物件实时共用。
    this.bandFactors = parallaxBandFactorsFor(mix);
    // 系数变化会改变可见块范围，必须重算块集合。
    this.chunkBuilder.reset();
    if (this.visible) this.update(this.distance);
  }

  getStats(): SceneryStats {
    const objects = this.layers.reduce((sum, layer) => sum + layer.activeCount, 0)
      + 6
      + this.ambientObjects.length
      + (this.frameOverlay ? 1 : 0)
      + (this.reflection ? 1 : 0);
    this.fps = Math.round(this.scene.game.loop.actualFps || 60);
    return {
      fps: this.fps,
      objects,
      chunks: this.activeChunks,
      memoryMB: Math.round((memoryEstimateForYear(this.layout.year) / (1024 * 1024)) * 10) / 10,
      overBudget: objects > SCENERY_MAX_VISIBLE_OBJECTS,
    };
  }

  destroy(): void {
    this.vistaTween?.stop();
    this.vistaTween = null;
    // F2 B01：招牌必须在 ParallaxLayer destroy 之前清理 sprite（否则 container.destroy 会先把子对象带走）
    this.signboard?.destroy();
    this.signboard = undefined;
    this.clearAmbient();
    this.clearWeather();
    this.reflectionTimer?.remove(false);
    this.reflectionTimer = null;
    this.reflection?.destroy();
    this.reflection = null;
    this.frameOverlay?.destroy();
    this.frameOverlay = null;
    for (const layer of this.layers) layer.destroy();
    this.sky.destroy();
    this.stars.destroy();
    this.skyBodies.destroy();
    this.clouds.destroy();
    this.weatherOverlay.destroy();
    this.ground?.destroy();
    this.ground = null;
    if (this.groundTiles) {
      (['back', 'walk', 'front', 'overlay'] as const).forEach((k) => this.groundTiles?.[k]?.destroy());
      this.groundTiles = null;
    }
    this.groundTileList = [];
  }

  private setGround(frameOrLayout: string | typeof this.layout.ground): void {
    // 新写法：接收 GroundLayout 对象，用三带 + 可选 overlay 渲染。
    if (typeof frameOrLayout !== 'string' && frameOrLayout.bands) {
      const bands = frameOrLayout.bands;
      const overlay = frameOrLayout.overlay;
      const key = frameOrLayout.key ?? 'ground';
      const sig = `${key}:${bands.back.frame}:${bands.walk.frame}:${bands.front.frame}:${overlay?.frame ?? 'none'}`;
      if (sig === this.lastGroundFrame && this.groundTiles) return;
      // 清理旧 tile
      this.ground?.destroy();
      this.ground = null;
      if (this.groundTiles) {
        (['back', 'walk', 'front', 'overlay'] as const).forEach((k) => this.groundTiles?.[k]?.destroy());
      }
      this.groundTiles = {
        back: createGroundBandTile(this.scene, bands.back.frame, bands.back.y, bands.back.height),
        walk: createGroundBandTile(this.scene, bands.walk.frame, bands.walk.y, bands.walk.height),
        front: createGroundBandTile(this.scene, bands.front.frame, bands.front.y, bands.front.height),
        overlay: overlay ? createGroundBandTile(this.scene, overlay.frame, overlay.y, overlay.height, -9) : null,
      };
      this.rebuildGroundTileList();
      this.lastGroundFrame = sig;
      return;
    }
    // 旧单 tile 兼容 fallback（字符串入参）。
    const frame = typeof frameOrLayout === 'string' ? frameOrLayout : frameOrLayout.frame;
    if (frame === this.lastGroundFrame && this.ground) return;
    if (this.groundTiles) {
      (['back', 'walk', 'front', 'overlay'] as const).forEach((k) => this.groundTiles?.[k]?.destroy());
      this.groundTiles = null;
    }
    this.ground?.destroy();
    this.ground = createGroundTile(this.scene, frame);
    this.rebuildGroundTileList();
    this.lastGroundFrame = frame;
  }

  /** 地面 tile 变化后重建扁平列表；band 决定滚动系数（"脚下那条地面带的速度"）。 */
  private rebuildGroundTileList(): void {
    const list: Array<{ tile: Phaser.GameObjects.TileSprite; band: SceneryBand | null }> = [];
    const tiles = this.groundTiles;
    if (tiles) {
      const pairs: Array<[Phaser.GameObjects.TileSprite | null | undefined, SceneryBand]> = [
        [tiles.back, 'props_back'],
        [tiles.walk, 'props_walk'],
        [tiles.front, 'props_front'],
        [tiles.overlay, 'props_walk'],
      ];
      for (const [tile, band] of pairs) {
        if (tile) list.push({ tile, band });
      }
    }
    if (this.ground) list.push({ tile: this.ground, band: null });
    this.groundTileList = list;
  }

  private skyTexture(time: SceneryTime): string {
    const key = `scenery-sky-${time}`;
    if (this.scene.textures.exists(key)) return key;
    const colors = SKY_COLORS[time];
    const texture = this.scene.textures.createCanvas(key, 16, GAME_HEIGHT);
    const context = texture?.getContext();
    if (texture && context) {
      const gradient = context.createLinearGradient(0, 0, 0, GAME_HEIGHT);
      gradient.addColorStop(0, colors[0]);
      gradient.addColorStop(0.58, colors[1]);
      gradient.addColorStop(1, colors[2]);
      context.fillStyle = gradient;
      context.fillRect(0, 0, 16, GAME_HEIGHT);
      texture.refresh();
    }
    return key;
  }

  private cloudTexture(): string {
    const key = 'scenery-clouds';
    if (this.scene.textures.exists(key)) return key;
    const texture = this.scene.textures.createCanvas(key, 256, 80);
    const context = texture?.getContext();
    if (texture && context) {
      context.fillStyle = '#e6e9f2';
      context.globalAlpha = 0.5;
      const puffs = [[20, 38, 64, 12], [44, 28, 38, 16], [120, 48, 86, 10], [150, 36, 42, 14], [210, 22, 30, 9]];
      for (const [x, y, w, h] of puffs) {
        context.fillRect(x, y, w, h);
        context.fillRect(x + 10, y - 6, Math.max(8, w - 28), 8);
      }
      texture.refresh();
    }
    return key;
  }

  private drawSkyBody(): void {
    this.skyBodies.clear();
    if (this.time === 'night') {
      this.skyBodies.fillStyle(0xe8e8f0, 0.9);
      this.skyBodies.fillCircle(548, 54, 13);
      this.skyBodies.fillStyle(0x1a1a24, 1);
      this.skyBodies.fillCircle(553, 50, 11);
    } else {
      this.skyBodies.fillStyle(this.time === 'day' ? 0xf0d79a : 0xffd76a, this.time === 'day' ? 0.55 : 0.8);
      this.skyBodies.fillCircle(536, this.time === 'day' ? 52 : 76, 16);
    }
  }

  private drawStars(): void {
    this.stars.clear();
    this.stars.fillStyle(0xe6e9f2, 0.75);
    const points = [[48, 38], [126, 64], [218, 28], [310, 52], [402, 24], [512, 66], [594, 35], [362, 88], [84, 96], [470, 102]];
    for (const [x, y] of points) this.stars.fillRect(x, y, 2, 2);
    this.stars.setVisible(this.time === 'night');
  }

  private ensureWeatherTexture(weather: SceneryWeather): string {
    const key = `scenery-weather-${weather}`;
    if (this.scene.textures.exists(key)) return key;
    const texture = this.scene.textures.createCanvas(key, 4, 4);
    const context = texture?.getContext();
    if (texture && context) {
      context.fillStyle = weather === 'rain' ? '#9ccfff' : '#f4f7ff';
      if (weather === 'rain') context.fillRect(1, 0, 1, 4);
      else {
        context.fillRect(1, 0, 2, 2);
        context.fillRect(0, 1, 4, 1);
      }
      texture.refresh();
    }
    this.weatherTexture = key;
    return key;
  }

  private clearWeather(): void {
    this.weatherEmitter?.stop();
    this.weatherEmitter?.destroy();
    this.weatherEmitter = null;
    if (this.weatherTexture && this.scene.textures.exists(this.weatherTexture)) {
      // 纹理保留到场景 shutdown，供后续切换复用；只销毁发射器。
      this.weatherTexture = '';
    }
  }
}
