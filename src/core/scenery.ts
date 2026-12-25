/**
 * 场景美术的确定性布局。
 * 纯逻辑：不依赖 Phaser、DOM、Canvas 或 Node 文件系统。
 */
import { check } from './conditions';
import { RNG } from './rng';
import {
  BAND_PARALLAX,
  PARALLAX_FACTORS,
  SCENERY_BUILDING_BASELINE,
  SCENERY_CHUNK_SIZE,
  SCENERY_GROUND_Y,
  SCENERY_GROUND_BACK_TOP,
  SCENERY_GROUND_BACK_BOTTOM,
  SCENERY_GROUND_WALK_TOP,
  SCENERY_GROUND_WALK_BOTTOM,
  SCENERY_GROUND_FRONT_TOP,
  SCENERY_GROUND_FRONT_BOTTOM,
  SCENERY_PROP_Y,
} from './sceneryTypes';
import type {
  GroundConfig,
  GroundField,
  LayoutInstance,
  SceneryBand,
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
  /** 需要空出来的场景内 x 位置（机会牌 / 事件「！」牌） */
  keepClear?: number[];
  /** 有值时只保留 layer 在其中的物件（风景路段只留指定层） */
  onlyLayers?: string[];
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

/**
 * B31 旧 string ground 写法 → 真实三带 key（与 generate-buildings.ts GROUND_SPECS 产出一致）。
 * sceneArt.json 保持 ground: "ground_campus_path" 这种短写法即可，resolveGroundConfig 自动派生三带。
 * track_rubber / station_tile / city_sidewalk / campus_paving 是新 spec 名（resolveGroundConfig 直接查表）。
 */
export const GROUND_COMPANION: Record<string, GroundConfig> = {
  // 旧短名 → 新三带 key（全部来自 generate-buildings.ts GROUND_SPECS）
  ground_campus_path: { walk: 'ground_campus_path', back: 'ground_back_campus_path', front: 'ground_front_campus_path' },
  ground_city_road:   { walk: 'ground_city_road',   back: 'ground_back_city_roadside', front: 'ground_front_city_curb' },
  ground_old_street:  { walk: 'ground_old_street',  back: 'ground_back_old_stone',    front: 'ground_front_old_kerb' },
  ground_station:     { walk: 'ground_station',     back: 'ground_back_station',      front: 'ground_front_station' },
  ground_grass:       { walk: 'ground_grass',       back: 'ground_back_grass',        front: 'ground_front_grass' },
  ground_snow:        { walk: 'ground_snow',        back: 'ground_back_snow',         front: 'ground_front_snow' },
  ground_leaves:      { walk: 'ground_leaves',      back: 'ground_back_leaves',       front: 'ground_front_leaves' },
  // 新 spec 名（也支持直接在 sceneArt.json 里写）
  track_rubber:       { walk: 'ground_walk_track_rubber', back: 'ground_back_track',      front: 'ground_front_track' },
  station_tile:       { walk: 'ground_walk_station_tile', back: 'ground_back_station',    front: 'ground_front_station' },
  city_sidewalk:      { walk: 'ground_walk_city_sidewalk', back: 'ground_back_city_roadside', front: 'ground_front_city_curb' },
  campus_paving:      { walk: 'ground_walk_campus_paving', back: 'ground_back_campus_path', front: 'ground_front_campus_path' },
};

/** 季节 → 行走带覆盖层（冬雪 / 秋叶）；undefined 表示无覆盖。 */
const GROUND_OVERLAY_MAP: Partial<Record<ScenerySeason, string>> = {
  winter: 'ground_overlay_snow',
  autumn: 'ground_overlay_leaves',
};

/** 旧 foreground 资产 → 新 band：canopy（顶部遮挡）或 curb_silhouette（前带剪影）或 foreground_old（兼容）。 */
const CANOPY_KEYS = new Set(['tree_canopy', 'arch_canopy', 'awning', 'eaves']);
const CURB_KEYS = new Set(['bollard', 'curb_hedge', 'curb_chain', 'railing_short', 'hedge', 'hedge_row', 'low_wall', 'railing', 'flowerbed']);

export function resolveGroundConfig(field: GroundField): GroundConfig {
  if (typeof field === 'string') {
    // B31：GROUND_COMPANION 现在直接存完整 GroundConfig。
    const mapped = GROUND_COMPANION[field];
    if (mapped) return mapped;
    // 兜底：把输入本身当 walk key，back/front 按命名派生
    return {
      walk: field,
      back: `ground_back_${field.replace('ground_', '')}`,
      front: `ground_front_${field.replace('ground_', '')}`,
    };
  }
  if ('bands' in field) {
    return {
      walk: field.bands.walk.frame,
      back: field.bands.back.frame,
      front: field.bands.front.frame,
    };
  }
  return field;
}

/** prop 资产 key → band（buildSceneLayout 调用）。 */
export function propBandFor(asset: string): SceneryBand {
  if (asset === 'tree_plane' || asset.startsWith('tree_')) return 'props_walk';
  if (asset === 'lamp_street' || asset.startsWith('lamp_')) return 'props_walk';
  if (asset.startsWith('bench_') || asset === 'bench') return 'props_walk';
  if (asset.startsWith('trash_') || asset === 'trash') return 'props_walk';
  if (asset.startsWith('bike_') || asset === 'bike') return 'props_walk';
  if (asset.startsWith('street_sign') || asset === 'street_sign') return 'props_walk';
  if (asset.startsWith('hedge_') || asset === 'hedge') return 'props_back';
  if (asset.startsWith('railing_') || asset === 'railing') return 'props_back';
  if (asset.startsWith('flower') || asset.startsWith('花坛')) return 'props_back';
  if (asset.startsWith('wall_') || asset === 'low_wall' || asset === '矮墙') return 'props_back';
  return 'props_walk';
}

/** foreground 资产 → band（canopy / curb_silhouette / foreground_old）。 */
export function foregroundBandFor(asset: string): SceneryBand {
  if (CANOPY_KEYS.has(asset)) return 'canopy';
  if (CURB_KEYS.has(asset)) return 'props_front';
  return 'foreground_old';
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
  band: SceneryBand;
  factor: number;
  prefix: string;
}

function emit(params: EmitParams, x: number, asset: string, scale: number, variant: number, depth: number, floors?: number): void {
  const safeX = round(x);
  const chunk = Math.floor(safeX / SCENERY_CHUNK_SIZE);
  const ordinal = params.instances.filter((item) => item.chunk === chunk && item.layer === params.layer).length;
  params.instances.push({
    id: `${params.sceneId}:${params.layer}:${chunk}:${ordinal}:${params.prefix}`,
    layer: params.layer,
    band: params.band,
    factor: params.factor,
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
    params.instances[params.instances.length - 1].anchored = true;
    usedAnchors.add(round(x));
  }

  if (rule.every === undefined) return;
  const isBuilding = params.kind === 'building';
  const fallback = isBuilding ? 320 : 180;
  let x = isBuilding ? -240 : nextGap(rule.every, rng, fallback) * 0.55;
  let guard = 0;
  while (x <= length + SCENERY_CHUNK_SIZE && guard < 1000) {
    if (!usedAnchors.has(round(x))) {
      const variant = nextVariant();
      const s = rng.int(Math.round(scale[0] * 100), Math.round(scale[1] * 100)) / 100;
      const floors = isBuilding ? rng.int(2, 5) : undefined;
      emit(params, x, assetForVariant(variant), s, variant, params.y, floors);
    }
    const gap = nextGap(rule.every, rng, fallback);
    x += isBuilding ? Math.max(116, gap * 0.5) : gap;
    guard += 1;
  }
}

/** 地标与楼之间的最小水平间距（px）：同速后避免两栋建筑叠在一起。 */
const BUILDING_MIN_GAP = 112;

/**
 * 去掉离已保留建筑 / 地标过近的实例。
 * 优先级：主地标 → 下一景地标 → 其他地标 → 楼；同优先级按原顺序。
 */
export function separateBuildings(instances: LayoutInstance[]): LayoutInstance[] {
  const priority = (item: LayoutInstance): number => {
    if (item.kind === 'building') return 3;
    const prefix = item.id.slice(item.id.lastIndexOf(':') + 1);
    if (prefix === 'landmark') return 0;
    if (prefix === 'next_landmark') return 1;
    return 2;
  };
  const candidates = instances.filter((item) => item.kind === 'landmark' || item.kind === 'building');
  const order = new Map<LayoutInstance, number>();
  candidates.forEach((item, index) => order.set(item, index));
  const ranked = [...candidates].sort((a, b) => priority(a) - priority(b) || order.get(a)! - order.get(b)!);
  const kept: { x: number; y: number }[] = [];
  const removed = new Set<LayoutInstance>();
  for (const item of ranked) {
    const clash = kept.some((other) => Math.abs(other.x - item.x) < BUILDING_MIN_GAP && Math.abs(other.y - item.y) < BUILDING_MIN_GAP);
    if (clash) {
      removed.add(item);
      continue;
    }
    kept.push({ x: item.x, y: item.y });
  }
  return removed.size === 0 ? instances : instances.filter((item) => !removed.has(item));
}

/** 各道具可见宽度（不含透明边）；未列出的按前缀或默认值。 */
export const PROP_WIDTH: Record<string, number> = {
  bench: 50,
  trash_can: 26,
  recycling_bin: 36,
  planter: 44,
  street_sign: 40,
  bus_sign: 28,
  traffic_light: 19,
  vending_machine: 38,
  notice_board: 42,
  major_poster: 56,
  map_board: 44,
  shared_bike: 46,
  bollard: 20,
  booth: 90,
  soccer_goal: 84,
  railing: 62,
  hedge: 60,
  flowerbed: 58,
  bike_rack: 60,
  power_pole: 30,
};

function propWidth(asset: string): number {
  const width = PROP_WIDTH[asset];
  if (width !== undefined) return width;
  if (asset.startsWith('tree_')) return 54;
  if (asset.startsWith('lamp_')) return 23;
  return 48;
}

/** 机会牌 / 「！」牌占用的半宽。 */
const KEEP_CLEAR_HALF = 46;
/** 道具间额外安全边距。 */
const PROP_PADDING = 4;
/** 挪位步长与最大偏移。 */
const PROP_SHIFT_STEP = 8;
const PROP_SHIFT_MAX = 80;

/**
 * 路边物件防重叠：让开 keepClear 和其他物件，冲突时先右后左每次挪 8px。
 * anchored / transition 找不到空位时留在原位，其余物件没空位就不摆。
 */
export function spreadProps(instances: LayoutInstance[], keepClear: number[] = []): LayoutInstance[] {
  const target = instances.filter(
    (item) => item.layer === 'props' && item.y === SCENERY_PROP_Y && item.asset !== 'zebra_crossing',
  );
  if (target.length === 0) return instances;
  const occupied = keepClear.map((x) => ({ left: x - KEEP_CLEAR_HALF, right: x + KEEP_CLEAR_HALF }));
  const fixed = target.filter((item) => item.anchored || item.kind === 'transition');
  const movable = target
    .filter((item) => !item.anchored && item.kind !== 'transition')
    .sort((a, b) => a.x - b.x);
  const offsets = [0];
  for (let d = PROP_SHIFT_STEP; d <= PROP_SHIFT_MAX; d += PROP_SHIFT_STEP) offsets.push(d, -d);
  const overlaps = (left: number, right: number): boolean =>
    occupied.some((zone) => left < zone.right && right > zone.left);
  const dropped = new Set<LayoutInstance>();
  for (const item of [...fixed, ...movable]) {
    const half = (propWidth(item.asset) * item.scale) / 2 + PROP_PADDING;
    let placedX: number | null = null;
    for (const offset of offsets) {
      const candidate = item.x + offset;
      if (!overlaps(candidate - half, candidate + half)) {
        placedX = candidate;
        break;
      }
    }
    if (placedX === null) {
      if (!item.anchored && item.kind !== 'transition') {
        dropped.add(item);
        continue;
      }
      placedX = item.x;
    }
    if (placedX !== item.x) {
      item.x = placedX;
      item.chunk = Math.floor(placedX / SCENERY_CHUNK_SIZE);
    }
    occupied.push({ left: placedX - half, right: placedX + half });
  }
  return dropped.size === 0 ? instances : instances.filter((item) => !dropped.has(item));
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
          layer: 'skyline', kind: 'skyline', band: 'skyline', factor: BAND_PARALLAX.skyline,
          y: 278, prefix: 'skyline',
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
  const mainLandmarkAt = config.sceneIdentity?.firstScreenLandmarkAt ?? config.landmark.at ?? 0.48;
  const mainLandmarkX = mainLandmarkAt * safeLength;
  emit(
    {
      instances, sceneId: config.id, length: safeLength, seed, season,
      layer: 'buildings', kind: 'landmark', band: 'landmark', factor: BAND_PARALLAX.landmark,
      y: SCENERY_BUILDING_BASELINE, prefix: 'landmark',
    },
    mainLandmarkX,
    config.landmark.key,
    landmarkScale,
    0,
    -40,
  );

  // === C3 规则：前置地标延伸（at≤0.15 时自动在 distance=0 处 emit 小一号延伸建筑） ===
  if (mainLandmarkAt <= 0.15 || config.landmark.leadExtend) {
    emit(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'buildings', kind: 'landmark', band: 'landmark', factor: BAND_PARALLAX.landmark,
        y: SCENERY_BUILDING_BASELINE, prefix: 'landmark_extend',
      },
      0,
      config.landmark.key,
      landmarkScale * 0.72,
      1,
      -35,
    );
  }

  // === C3 规则：中段附属地标（midMarker=true 时在 at+0.2 处 emit 小一号） ===
  if (config.landmark.midMarker) {
    const midAt = Math.min(1, mainLandmarkAt + 0.22);
    emit(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'buildings', kind: 'landmark', band: 'landmark', factor: BAND_PARALLAX.landmark,
        y: SCENERY_BUILDING_BASELINE, prefix: 'landmark_mid',
      },
      midAt * safeLength,
      config.landmark.key,
      landmarkScale * 0.55,
      2,
      -30,
    );
  }

  for (const [index, building] of config.buildings.entries()) {
    const styles = Array.isArray(building.style) ? building.style : [building.style];
    const rngForRow = sceneryRng(config.id, seed, index + 11);
    // 先枚举“风格 × 本学年两个编号”的实际资产对，再做无重复随机袋；
    // 不能用 variant % styles.length / variant % 2 隐式映射，否则会碰撞。
    const buildingAssets = styles.flatMap((style) => [0, 1].map((offset) => `building_${style}_${(year - 1) * 2 + offset}`));
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'buildings', kind: 'building', band: 'buildings', factor: BAND_PARALLAX.buildings,
        y: SCENERY_BUILDING_BASELINE, prefix: `building${index}`,
      },
      building,
      rngForRow,
      safeLength,
      (variant) => buildingAssets[variant % buildingAssets.length],
      buildingAssets.length,
    );
  }

  for (const [index, prop] of config.props.entries()) {
    const band = propBandFor(prop.key);
    const factor = BAND_PARALLAX[band];
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'props', kind: 'prop', band, factor,
        y: SCENERY_PROP_Y, prefix: `prop${index}`,
      },
      prop,
      sceneryRng(config.id, seed, 101 + index),
      safeLength,
      () => prop.key,
      1,
    );
  }

  for (const [index, prop] of config.foreground.entries()) {
    const band = foregroundBandFor(prop.key);
    const factor = BAND_PARALLAX[band];
    // 前景不遮挡主角 x±48 / y 282–330：
    //   canopy 天然在 y=60 不会挡主角；
    //   props_front（路桩/灌木剪影）y 放在 366+ 避开主角脚底 330；
    //   foreground_old 过渡期保留在 SCENERY_PROP_Y=330（P2 逐步淘汰）。
    const fgY = band === 'canopy' ? 60
      : band === 'props_front' ? 366
      : SCENERY_PROP_Y;
    addRepeated(
      {
        instances, sceneId: config.id, length: safeLength, seed, season,
        layer: 'foreground', kind: 'foreground', band, factor,
        y: fgY, prefix: `fg${index}`,
      },
      prop,
      sceneryRng(config.id, seed, 201 + index),
      safeLength,
      () => prop.key,
      1,
    );
  }

  // === C2 增强：建筑之间补 hedge / railing / low_wall，保证后带视觉连续 ===
  // 密度：每 160px 一个，rng 决定 30% 是 hedge / 40% railing / 30% low_wall。
  {
    const hedgeRng = sceneryRng(config.id, seed, 301);
    const rowY = SCENERY_GROUND_BACK_BOTTOM - 8; // y=284，后带底沿上方 8px
    const hedgeBand = 'props_back' as SceneryBand;
    const hedgeFactor = BAND_PARALLAX.props_back;
    for (let hx = 60; hx < safeLength; hx += 160 + hedgeRng.int(-20, 20)) {
      const r = hedgeRng.next();
      const key = r < 0.33 ? 'hedge_row' : r < 0.73 ? 'railing' : 'low_wall';
      emit(
        {
          instances, sceneId: config.id, length: safeLength, seed, season,
          layer: 'props', kind: 'prop', band: hedgeBand, factor: hedgeFactor,
          y: rowY, prefix: 'hedge_gap',
        },
        hx, key, 1, 0, rowY,
      );
    }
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
      const band = propBandFor(key);
      emit(
        {
          instances, sceneId: config.id, length: safeLength, seed, season,
          layer: 'props', kind: 'transition', band, factor: BAND_PARALLAX[band],
          y: SCENERY_PROP_Y, prefix: `transition${index}`,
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
        layer: 'buildings', kind: 'landmark', band: 'landmark', factor: BAND_PARALLAX.landmark,
        y: SCENERY_BUILDING_BASELINE, prefix: 'next_landmark',
      },
      Math.max(safeLength - 600, mainLandmarkX + 500),
      next.key,
      (next.scale ?? 0.92) * 0.9,
      1,
      -40,
    );
  }

  const kept = options.onlyLayers
    ? instances.filter((item) => options.onlyLayers!.includes(item.layer))
    : instances;
  const separated = separateBuildings(kept);
  const spread = spreadProps(separated, options.keepClear);
  const groups: Record<number, LayoutInstance[]> = {};
  // manifest 提供季节替代帧时（非 tree_ 前缀的地被 / 道具），统一在实例上重算一次。
  if (options.seasonalMap) {
    for (const instance of spread) {
      instance.frame = seasonalFrame(instance.asset, season, options.seasonalMap);
    }
  }
  spread.sort((a, b) => a.chunk - b.chunk || a.x - b.x || a.id.localeCompare(b.id));
  for (const instance of spread) {
    (groups[instance.chunk] ??= []).push(instance);
  }

  // ground 解析：兼容 string 写法，统一成 GroundConfig 对象；然后返回三带结构。
  const rawGround = config.ground;
  const bandsGround = typeof rawGround !== 'string' && 'bands' in rawGround ? rawGround : null;
  const groundCfg = resolveGroundConfig(rawGround);
  const seasonalOverlay = season in GROUND_OVERLAY_MAP ? GROUND_OVERLAY_MAP[season] : undefined;
  const bandFrame = (band: 'back' | 'walk' | 'front', key: string): string =>
    bandsGround ? bandsGround.bands[band].frame : seasonalGroundFrame(key, season, options.seasonalMap);
  return {
    sceneId: config.id,
    seed,
    year,
    length: safeLength,
    chunkSize: SCENERY_CHUNK_SIZE,
    chunks: Math.ceil((safeLength + margin * 2) / SCENERY_CHUNK_SIZE),
    instances: spread,
    groups,
    ground: {
      // 主底纹 key（兼容旧代码读 `.key`）。
      key: bandsGround ? bandsGround.key : groundCfg.walk,
      frame: bandFrame('walk', groundCfg.walk),
      y: SCENERY_GROUND_Y,
      // 三条带：back / walk / front。
      bands: {
        back: {
          key: bandsGround ? bandsGround.bands.back.frame : groundCfg.back,
          frame: bandFrame('back', groundCfg.back),
          y: SCENERY_GROUND_BACK_TOP,
          height: SCENERY_GROUND_BACK_BOTTOM - SCENERY_GROUND_BACK_TOP,
        },
        walk: {
          key: bandsGround ? bandsGround.bands.walk.frame : groundCfg.walk,
          frame: bandFrame('walk', groundCfg.walk),
          y: SCENERY_GROUND_WALK_TOP,
          height: SCENERY_GROUND_WALK_BOTTOM - SCENERY_GROUND_WALK_TOP,
        },
        front: {
          key: bandsGround ? bandsGround.bands.front.frame : groundCfg.front,
          frame: bandFrame('front', groundCfg.front),
          y: SCENERY_GROUND_FRONT_TOP,
          height: SCENERY_GROUND_FRONT_BOTTOM - SCENERY_GROUND_FRONT_TOP,
        },
      },
      overlay: bandsGround
        ? bandsGround.overlay
          ? {
              key: bandsGround.overlay.frame,
              frame: bandsGround.overlay.frame,
              y: bandsGround.overlay.y,
              height: bandsGround.overlay.height,
            }
          : undefined
        : seasonalOverlay
          ? {
              key: seasonalOverlay,
              frame: seasonalGroundFrame(seasonalOverlay, season, options.seasonalMap),
              y: SCENERY_GROUND_WALK_TOP,
              height: SCENERY_GROUND_WALK_BOTTOM - SCENERY_GROUND_WALK_TOP,
            }
          : undefined,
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
