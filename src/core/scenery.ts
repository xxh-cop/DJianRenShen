/**
 * 场景美术的确定性布局。
 * 纯逻辑：不依赖 Phaser、DOM、Canvas 或 Node 文件系统。
 */
import { check } from './conditions';
import { RNG } from './rng';
import {
  PARALLAX_FACTORS,
  SCENERY_BUILDING_Y,
  SCENERY_CHUNK_SIZE,
  SCENERY_GROUND_Y,
  SCENERY_PROP_Y,
} from './sceneryTypes';
import type {
  LayoutInstance,
  SceneArtConfig,
  SceneLayout,
  SceneVistaConfig,
  ScenerySeason,
  SceneryTime,
  SceneryWeather,
  VisibleChunks,
} from './sceneryTypes';
import type { GameState } from './types';

export interface LayoutLookahead {
  landmark?: SceneArtConfig['landmark'];
  skyline?: SceneArtConfig['skyline'];
}

export interface LayoutOptions {
  config: SceneArtConfig;
  length: number;
  seed: number;
  time?: SceneryTime;
  weather?: SceneryWeather;
  season?: ScenerySeason;
  year?: number;
  /** 布局额外向场景首尾延伸的距离，默认一个块 */
  margin?: number;
  /** walk 衔接时，当前场景末尾的过渡带长度（300～600） */
  transitionLength?: number;
  /** 同校步行时，提前放在场景边界后的下一景地标 / 天际线 */
  lookahead?: LayoutLookahead;
  /** 名场面 id；写入布局供渲染层与调试使用 */
  vista?: string;
  /** manifest 的季节替代帧表；缺省时沿用内置的 tree_ / ground_ 规则 */
  seasonalMap?: Record<string, Partial<Record<ScenerySeason, string>>>;
}

export interface ResolveSceneArtOptions {
  /** 名场面 id（timeline 里的 vista 字段） */
  vista?: string;
  /** sceneArt.json 的 vistas 段 */
  vistas?: Record<string, SceneVistaConfig>;
  season?: ScenerySeason;
  /** 用于名场面条件变体（例如道心破碎灰调版） */
  state?: GameState;
}

/** L1 系数小，要覆盖屏幕右侧需要约 3000px 的世界范围。 */
export const SKYLINE_WORLD_MARGIN = 3200;

const DEFAULT_TIME: Record<number, SceneryTime> = { 1: 'day', 2: 'day', 3: 'dusk', 4: 'dusk' };

export function defaultTimeForYear(year: number): SceneryTime {
  return DEFAULT_TIME[year] ?? 'day';
}

export function seasonFromTimeline(season: string | undefined): ScenerySeason {
  if (season === 'spring' || season === 'summer' || season === 'autumn' || season === 'winter') {
    return season;
  }
  if (season === 'fall') return 'autumn';
  return 'summer';
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 场景 id + 局种子派生，避免不同场景共享随机序列。 */
export function sceneryRng(sceneId: string, seed: number, salt = 0): RNG {
  return new RNG((hashString(sceneId) ^ Math.imul(seed >>> 0, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number): number {
  return Math.round(value);
}

function nextGap(every: number | [number, number] | undefined, rng: RNG, fallback: number): number {
  if (typeof every === 'number') return Math.max(1, every);
  if (Array.isArray(every)) {
    const [min, max] = every;
    return rng.int(Math.min(min, max), Math.max(min, max));
  }
  return fallback;
}

export function seasonalFrame(
  key: string,
  season: ScenerySeason,
  seasonal?: Record<string, Partial<Record<ScenerySeason, string>>>,
): string {
  const mapped = seasonal?.[key]?.[season];
  if (mapped) return mapped;
  if (key.startsWith('tree_')) return `${key}.${season}`;
  if (key === 'ground_season') return `ground_${season}`;
  return key;
}

/** 秋冬替换地被；春夏保留场景自己的路面 / 草地（manifest 有季节地被时优先）。 */
export function seasonalGroundFrame(
  base: string,
  season: ScenerySeason,
  seasonal?: Record<string, Partial<Record<ScenerySeason, string>>>,
): string {
  const mapped = seasonal?.[base]?.[season];
  if (mapped) return mapped;
  if (season === 'winter') return 'ground_snow';
  if (season === 'autumn') return 'ground_leaves';
  return base;
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) (result as Record<string, unknown>)[key] = item;
  }
  return result;
}

/**
 * 合并「基础场景 + 名场面变体 + 季节覆盖」。
 * id 始终保持基础场景 id，保证布局随机序列与实例 id 稳定。
 */
export function resolveSceneArt(
  config: SceneArtConfig,
  options: ResolveSceneArtOptions = {},
): SceneArtConfig {
  const { vista, vistas, season, state } = options;
  let resolved: SceneArtConfig = { ...config };

  const vistaConfig = vista ? vistas?.[vista] : undefined;
  // base 只用于声明「这套覆盖属于哪个场景」；不匹配时条目沿用基础场景配置。
  if (vistaConfig && (!vistaConfig.base || vistaConfig.base === config.id)) {
    const override = { ...vistaConfig } as Partial<SceneArtConfig> & { base?: string; variants?: unknown };
    delete override.base;
    delete override.variants;
    resolved = { ...resolved, ...withoutUndefined(override), id: config.id };
    for (const variant of vistaConfig.variants ?? []) {
      if (state && check(variant.when, state)) {
        resolved = { ...resolved, ...withoutUndefined(variant.override), id: config.id };
      }
    }
  }

  const seasonal = season ? resolved.seasonal?.[season] : undefined;
  if (seasonal) {
    resolved = {
      ...resolved,
      props: seasonal.props ?? resolved.props,
      foreground: seasonal.foreground ?? resolved.foreground,
      ambient: seasonal.ambient ?? resolved.ambient,
      ground: seasonal.ground ?? resolved.ground,
      skyTint: seasonal.skyTint ?? resolved.skyTint,
    };
  }
  return resolved;
}

/** 全局行走距离转当前场景局部距离；Scenery 布局只接受局部坐标。 */
export function sceneLocalDistance(globalDistance: number, sceneStart: number): number {
  return Math.max(0, globalDistance - sceneStart);
}

interface EmitParams {
  instances: LayoutInstance[];
  sceneId: string;
  length: number;
  seed: number;
  season: ScenerySeason;
  layer: LayoutInstance['layer'];
  kind: LayoutInstance['kind'];
  y: number;
  prefix: string;
}

function emit(params: EmitParams, x: number, asset: string, scale: number, variant: number, depth: number, floors?: number): void {
  const safeX = round(x);
  const chunk = Math.floor(safeX / SCENERY_CHUNK_SIZE);
  const ordinal = params.instances.filter((item) => item.chunk === chunk && item.layer === params.layer).length;
  params.instances.push({
    id: `${params.sceneId}:${params.layer}:${chunk}:${ordinal}:${params.prefix}`,
    layer: params.layer,
    x: safeX,
    y: params.y,
    asset,
    frame: seasonalFrame(asset, params.season),
    // 建筑与路灯共用发光层：建筑是窗光，路灯是光晕；由渲染层按 key 区分。
    glowFrame: asset.startsWith('building_')
      ? `${asset}_glow`
      : asset.startsWith('lamp_') ? `${asset}_glow` : undefined,
    scale,
    variant,
    season: params.season,
    chunk,
    depth,
    kind: params.kind,
    floors,
  });
}

function addRepeated(
  params: EmitParams,
  rule: { at?: number | number[]; every?: number | [number, number]; scale?: [number, number] },
  rng: RNG,
  length: number,
  assetForVariant: (variant: number) => string,
  variantCount: number,
): void {
  const atList = rule.at === undefined ? [] : Array.isArray(rule.at) ? rule.at : [rule.at];
  const scale = rule.scale ?? [0.94, 1.04];
  const usedAnchors = new Set<number>();
  // 随机袋：一轮内不重复变体，洗完再开下一轮，避免同屏连续两栋完全相同。
  const bag = Array.from({ length: Math.max(1, variantCount) }, (_, index) => index);
  let bagIndex = 0;
  const nextVariant = (): number => {
    if (bagIndex >= bag.length) {
      for (let i = bag.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      bagIndex = 0;
    }
    return bag[bagIndex++];
  };

  for (const relative of atList) {
    const x = clamp(relative, 0, 1) * length;
    const variant = nextVariant();
    emit(params, x, assetForVariant(variant), rng.int(Math.round(scale[0] * 100), Math.round(scale[1] * 100)) / 100, variant, params.y);
    usedAnchors.add(round(x));
  }

  if (rule.every === undefined) return;
  const fallback = params.kind === 'building' ? 320 : 180;
  let x = nextGap(rule.every, rng, fallback) * 0.55;
  let guard = 0;
  while (x <= length + SCENERY_CHUNK_SIZE && guard < 1000) {
    if (!usedAnchors.has(round(x))) {
      const variant = nextVariant();
      const s = rng.int(Math.round(scale[0] * 100), Math.round(scale[1] * 100)) / 100;
      const floors = params.kind === 'building' ? rng.int(2, 5) : undefined;
      emit(params, x, assetForVariant(variant), s, variant, params.y, floors);
    }
    x += nextGap(rule.every, rng, fallback);
    guard += 1;
  }
}

export function buildSceneLayout(options: LayoutOptions): SceneLayout {
  const { config, length, seed, season = 'summer', year = 1, margin = SCENERY_CHUNK_SIZE } = options;
  const skylineMargin = Math.max(margin, SKYLINE_WORLD_MARGIN);
  const time = options.time ?? config.time ?? 'day';
  const weather = options.weather ?? config.weather ?? 'clear';
  const instances: LayoutInstance[] = [];
  const safeLength = Math.max(1, Math.round(length));

  const skylineSeed = (config.skyline.seed ?? hashString(config.id)) >>> 0;
  if (config.skyline.style !== 'none') {
    const skyRng = new RNG(skylineSeed);
    const count = Math.ceil((safeLength + skylineMargin * 2) / 220);
    for (let i = 0; i < count; i++) {
      const variant = skyRng.int(0, 3);
      emit(
        {
          instances, sceneId: config.id, length: safeLength, seed, season,
          layer: 'skyline', kind: 'skyline', y: 218, prefix: 'skyline',
        },
        -skylineMargin + i * 220 + skyRng.int(-25, 25),
        `skyline_${config.skyline.style}`,
        1,
        variant,
        -80,
      );
    }
  }

  const landmarkScale = config.landmark.scale ?? 1;
  const mainLandmarkX = (config.landmark.at ?? 0.48) * safeLength;
  emit(
    {
      instances, sceneId: config.id, length: safeLength, seed, season,
      layer: 'buildings', kind: 'landmark', y: SCENERY_BUILDING_Y, prefix: 'landmark',
    },
    mainLandmarkX,
    config.landmark.key,
    landmarkScale,
    0,
    -40,
  );

  for (const [index, building] of config.buildings.entries()) {
    const styles = Array.isArray(building.style) ? building.style : [building.style];
    const rngForRow = sceneryRng(config.id, seed, index + 11);
    // 先枚举“风格 × 本学年两个编号”的实际资产对，再做无重复随机袋；
    // 不能用 variant % styles.length / variant % 2 隐式映射，否则会碰撞。
    const buildingAssets = styles.flatMap((style) => [0, 1].map((offset) => `building_${style}_${(year - 1) * 2 + offset}`));
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'buildings', kind: 'building', y: SCENERY_BUILDING_Y, prefix: `building${index}`,
      },
      building,
      rngForRow,
      safeLength,
      (variant) => buildingAssets[variant % buildingAssets.length],
      buildingAssets.length,
    );
  }

  for (const [index, prop] of config.props.entries()) {
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'props', kind: 'prop', y: SCENERY_PROP_Y, prefix: `prop${index}`,
      },
      prop,
      sceneryRng(config.id, seed, 101 + index),
      safeLength,
      () => prop.key,
      1,
    );
  }

  for (const [index, prop] of config.foreground.entries()) {
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'foreground', kind: 'foreground', y: SCENERY_PROP_Y, prefix: `fg${index}`,
      },
      prop,
      sceneryRng(config.id, seed, 201 + index),
      safeLength,
      () => prop.key,
      1,
    );
  }

  // walk 过渡带：在末端 300～600px 放指路牌 / 林荫 / 斑马线，不改变事件坐标。
  if (options.transitionLength) {
    const transitionLength = Math.max(300, Math.min(600, options.transitionLength));
    const transitionRng = sceneryRng(`${config.id}:transition`, seed);
    const start = safeLength - transitionLength;
    const defaults = config.id === 'dorm' || config.id === 'school_gate'
      ? ['tree_plane', 'street_sign', 'railing']
      : ['street_sign', 'hedge', 'zebra_crossing'];
    const transitionProps = config.transitionProp
      ? [config.transitionProp, ...defaults.filter((key) => key !== config.transitionProp)].slice(0, 3)
      : defaults;
    transitionProps.forEach((key, index) => {
      emit(
        {
          instances, sceneId: config.id, length: safeLength, seed, season,
          layer: 'props', kind: 'transition', y: SCENERY_PROP_Y, prefix: `transition${index}`,
        },
        start + 80 + index * (transitionLength - 140) / Math.max(1, transitionProps.length - 1) + transitionRng.int(-18, 18),
        key,
        index === 2 && key === 'zebra_crossing' ? 0.9 : 1,
        index,
        SCENERY_PROP_Y,
      );
    });
  }

  // 下一景地标在到达前从右侧出现；位置必须晚于当前地标，避免长场景中
  // 下一景预告反而落在当前地标左边。短场景则放到边界外。
  if (options.lookahead?.landmark) {
    const next = options.lookahead.landmark;
    emit(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'buildings', kind: 'landmark', y: SCENERY_BUILDING_Y, prefix: 'next_landmark',
      },
      Math.max(safeLength - 600, mainLandmarkX + 500),
      next.key,
      (next.scale ?? 0.92) * 0.9,
      1,
      -40,
    );
  }

  const groups: Record<number, LayoutInstance[]> = {};
  // manifest 提供季节替代帧时（非 tree_ 前缀的地被 / 道具），统一在实例上重算一次。
  if (options.seasonalMap) {
    for (const instance of instances) {
      instance.frame = seasonalFrame(instance.asset, season, options.seasonalMap);
    }
  }
  instances.sort((a, b) => a.chunk - b.chunk || a.x - b.x || a.id.localeCompare(b.id));
  for (const instance of instances) {
    (groups[instance.chunk] ??= []).push(instance);
  }

  return {
    sceneId: config.id,
    seed,
    year,
    length: safeLength,
    chunkSize: SCENERY_CHUNK_SIZE,
    chunks: Math.ceil((safeLength + margin * 2) / SCENERY_CHUNK_SIZE),
    instances,
    groups,
    ground: {
      key: config.ground,
      frame: seasonalGroundFrame(config.ground, season, options.seasonalMap),
      y: SCENERY_GROUND_Y,
    },
    skyline: { style: config.skyline.style, seed: skylineSeed },
    time,
    weather,
    season,
    lights: {
      windows: config.lights.windows !== false,
      lamps: config.lights.lamps !== false,
    },
    ambient: [...config.ambient],
    vista: options.vista,
    skyTint: config.skyTint,
  };
}

export function visibleChunks(
  layout: SceneLayout,
  distance: number,
  width = 640,
  margin = SCENERY_CHUNK_SIZE,
  factors: Record<keyof typeof PARALLAX_FACTORS, number> = PARALLAX_FACTORS,
): VisibleChunks {
  // 低视差层的世界坐标会被压缩，左右都需要按 1/factor 扩大查询范围；
  // 否则屏幕左缘需要的天际线实例尚未进入候选集合。
  const skylineLeft = distance - width / factors.skyline - margin;
  const skylineRight = distance + width / factors.skyline + margin;
  const left = Math.min(distance - margin, skylineLeft);
  const right = Math.max(distance + width + margin, skylineRight);
  const min = Math.floor(left / layout.chunkSize);
  const max = Math.floor(right / layout.chunkSize);
  const instances: LayoutInstance[] = [];
  for (let chunk = min; chunk <= max; chunk++) {
    const group = layout.groups[chunk];
    if (group) instances.push(...group);
  }
  return { min, max, instances };
}

export function parallaxX(
  layer: keyof typeof PARALLAX_FACTORS,
  worldX: number,
  distance: number,
  screenX = 192,
  factors: Record<keyof typeof PARALLAX_FACTORS, number> = PARALLAX_FACTORS,
): number {
  // 世界坐标与距离都在 L4 尺度；视差层只缩放两者的差值，
  // 这样物件会在 distance ≈ worldX 时经过角色，而不是提前在 worldX/factor 处。
  return screenX + (worldX - distance) * factors[layer];
}

/** 预算只统计视口附近，和渲染层的可见对象口径一致。 */
export function countVisibleObjects(
  layout: SceneLayout,
  distance: number,
  width = 640,
  factors: Record<keyof typeof PARALLAX_FACTORS, number> = PARALLAX_FACTORS,
): number {
  return visibleChunks(layout, distance, width, 0, factors).instances.filter((item) => {
    const x = parallaxX(item.layer, item.x, distance, 192, factors);
    return x > -260 && x < width + 260;
  }).length;
}

export const _internals = { hashString, nextGap, clamp };
