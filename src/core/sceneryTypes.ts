/**
 * 场景美术的共享数据契约。
 * 该文件只包含类型与纯常量，供 core、scripts、Phaser 层共同使用。
 */
import type { Condition } from './types';

export const SCENERY_CHUNK_SIZE = 640;
export const SCENERY_GROUND_Y = 270;
/** 后带：路沿石 + 草坪/绿篱/矮墙底座（y 270～292）。 */
export const SCENERY_GROUND_BACK_TOP = 270;
export const SCENERY_GROUND_BACK_BOTTOM = 292;
/** 行走带：人行道铺装（y 292～346）。 */
export const SCENERY_GROUND_WALK_TOP = 292;
export const SCENERY_GROUND_WALK_BOTTOM = 346;
/** 前带：前方路沿 + 少量草地/排水沟（y 346～360）。 */
export const SCENERY_GROUND_FRONT_TOP = 346;
export const SCENERY_GROUND_FRONT_BOTTOM = 360;
export const SCENERY_BUILDING_Y = 286;
/** 建筑脚底落在后带的后沿（y=292），视觉上在草坪/围栏后面。 */
export const SCENERY_BUILDING_BASELINE = SCENERY_GROUND_BACK_BOTTOM;
export const SCENERY_PROP_Y = 330;
export const SCENERY_ATLAS_PAGE_LIMIT = 2048;
export const SCENERY_ATLAS_MEMORY_LIMIT = 30 * 1024 * 1024;
export const SCENERY_MAX_VISIBLE_OBJECTS = 300;
export const WEATHER_PARTICLE_LIMITS = { clear: 0, cloudy: 0, rain: 180, snow: 120 } as const;

/**
 * 地面落点带 → 视差系数（唯一真相）。
 * 每个物件实例在 buildSceneLayout 时写入 band + factor；渲染层只读 item.factor。
 * 建筑/地标/天际线按 layer 级保持旧值；其余按脚底落点带决定。
 */
export type SceneryBand =
  | 'sky'
  | 'skyline'
  | 'buildings'
  | 'landmark'
  | 'props_back'       // 后带后面：绿篱、围栏、花坛、矮墙（0.85～0.9）
  | 'props_walk'       // 行走带上：树、长椅、路灯、垃圾桶、自行车、告示牌（1.0）
  | 'props_front'      // 前带剪影：路桩、少量灌木（1.05）
  | 'canopy'           // 画面顶部树冠/屋檐遮挡（0.95，不透明）
  | 'ground_back'      // 后带（1.0）
  | 'ground_walk'      // 行走带（1.0）
  | 'ground_front'     // 前带（1.0）
  | 'foreground_old';  // 兼容：旧半透明灌木前景（F6 后逐步淘汰，新场景不再使用）

/** 环境动态词表：ambient 只能取这些值，由渲染层实现。 */
export const AMBIENT_KINDS = [
  'leaves',
  'petals',
  'snow_flakes',
  'fireworks',
  'kite',
  'birds',
  'neon_flicker',
  'steam',
] as const;
export type AmbientKind = (typeof AMBIENT_KINDS)[number];

/** 名场面：速度倍率与单段时长范围（秒）。
 *  T1 把 WALK_SPEED 从 300 改成 100（×1/3），speed 倍率乘 3 让 duration 范围不变。 */
export const VISTA_SPEED = 2.4;
export const VISTA_MIN_SECONDS = 8;
export const VISTA_MAX_SECONDS = 15;
/** 名场面数量的验收值。 */
export const VISTA_COUNT = 6;

/**
 * D-40 总色板：D-24 角色 / UI 基础色 + 16 个场景色。
 * 场景 JSON 的 palette 只能取这些值；新增颜色必须先更新美术规范与这里。
 */
export const ART_PALETTE_GROUPS = {
  sky: ['#5f8fbd', '#9fc4d8', '#e2b18d'],
  warmArchitecture: ['#a86658', '#c47b5b', '#d8c9ae', '#8a6248'],
  coldArchitecture: ['#5d7896', '#8fa3b8'],
  plants: ['#4f7d57', '#79a85f', '#d6b85c'],
  ground: ['#6b6f78', '#9a9384'],
  lights: ['#f0d79a', '#ffd76a'],
  people: [
    '#f2c4a0', '#d99e78', '#2b2440', '#4a3d63', '#4d7bd1', '#35589c',
    '#e6e9f2', '#b9c2d8', '#58b86f', '#3d8a52', '#f7f9ff', '#2f3550',
    '#e8e8f0', '#b9bcc9', '#1a1a24', '#b3615d', '#2a2f3d', '#6fd3e8',
    '#8a8fa8', '#7fb6e8', '#e05a76', '#0a0a12', '#4b5166', '#252533',
  ],
} as const;

export const ART_PALETTE = [...new Set(Object.values(ART_PALETTE_GROUPS).flat().map((color) => color.toUpperCase()))] as string[];

export type SceneryLayer = 'sky' | 'skyline' | 'buildings' | 'props' | 'ground' | 'foreground';
export type SceneryTime = 'dawn' | 'day' | 'dusk' | 'night';
export type SceneryWeather = 'clear' | 'cloudy' | 'rain' | 'snow';
export type ScenerySeason = 'spring' | 'summer' | 'autumn' | 'winter';
export type SceneLink = 'walk' | 'train' | 'subway' | 'timeskip';
export type BuildingTemplate =
  | 'dorm'
  | 'teaching'
  | 'office'
  | 'shop'
  | 'old_residential'
  | 'hometown';

export interface SceneryRange {
  /** 固定间隔，或 [最小, 最大] 随机闭区间 */
  every?: number | [number, number];
  /** 场景长度的相对位置 0～1；与 every 同时存在时作为首个锚点 */
  at?: number | number[];
}

export interface SceneryBuildingConfig extends SceneryRange {
  style: BuildingTemplate | BuildingTemplate[];
  floors?: [number, number];
  /** 同栋楼的缩放范围，默认 [0.9, 1.08] */
  scale?: [number, number];
}

export interface SceneryPropConfig extends SceneryRange {
  key: string;
  /** 允许从同一 key 的季节帧中自动选择；默认 true */
  seasonal?: boolean;
  scale?: [number, number];
}

export interface SceneryLandmarkConfig {
  key: string;
  /** 默认 0.48；快速模式场景 override 为 0.05～0.1 让第一屏看到地标 */
  at?: number;
  scale?: number;
  /** 前置地标 at≤0.15 时，在 distance=0 处再 emit 一次"同 key 的延伸建筑群" */
  leadExtend?: boolean;
  /** 中段（≈at+0.2）再 emit 一次小一号的附属地标 */
  midMarker?: boolean;
}

/** 场景辨识签名：每场景至少 1 个专属建筑模板、3 个专属道具、1 个招牌。 */
export interface SceneIdentityConfig {
  /**
   * 招牌配置。支持两种写法：
   *   - string —— 旧格式，自动视为 verified=false（占位）
   *   - { text, verified } —— 新格式。verified=false 的不渲染
   * TODO(content) 包裹的自动剥掉并标记 verified=false
   */
  signboard?: string | { text: string; verified?: boolean };
  /** 强制前置地标位置（at≤0.15） */
  firstScreenLandmarkAt?: number;
}

export interface ScenerySkylineConfig {
  style: 'campus_low' | 'city_mid' | 'old_town' | 'station' | 'none';
  seed?: number;
}

export interface SceneryLightsConfig {
  windows?: boolean;
  lamps?: boolean;
}

/** 某个季节对场景配置的覆盖：树 / 地被 / 环境动态 / 天空色调 */
export interface SceneSeasonalOverride {
  props?: SceneryPropConfig[];
  foreground?: SceneryPropConfig[];
  ambient?: string[];
  ground?: GroundField;
  /** 季节天空微调色，必须在 D-40 内 */
  skyTint?: string;
}

/** 屏幕级取景框：把场景当作窗外景色，例如回家的火车车窗 */
export type SceneryFrameKind = 'train_window';

/** 名场面的条件变体，例如道心破碎期间的灰调版 */
export interface SceneVistaVariant {
  when: Condition;
  override: Partial<SceneArtConfig>;
}

/** 名场面美术配置：复用某个场景的 base，再按字段覆盖 */
export interface SceneVistaConfig {
  /** 复用哪个场景的配置（必须是 scenes.json 里的 id） */
  base: string;
  palette?: string;
  skyline?: ScenerySkylineConfig;
  landmark?: SceneryLandmarkConfig;
  buildings?: SceneryBuildingConfig[];
  props?: SceneryPropConfig[];
  ground?: GroundField;
  foreground?: SceneryPropConfig[];
  ambient?: string[];
  lights?: SceneryLightsConfig;
  time?: SceneryTime;
  weather?: SceneryWeather;
  /** 名场面所属季节（预览 / 截图用；正式流程由 timeline 学期决定） */
  season?: ScenerySeason;
  /** 屏幕级取景框，例如车窗 */
  frame?: SceneryFrameKind;
  /** 地面积水倒影（雨夜霓虹） */
  reflection?: boolean;
  variants?: SceneVistaVariant[];
  /** 场景辨识签名（招牌 / 前置地标覆盖） */
  sceneIdentity?: SceneIdentityConfig;
}

export interface SceneArtConfig {
  id: string;
  palette: string;
  skyline: ScenerySkylineConfig;
  landmark: SceneryLandmarkConfig;
  buildings: SceneryBuildingConfig[];
  props: SceneryPropConfig[];
  /** 允许旧 string 写法，运行时自动映射到 GroundConfig 对象。 */
  ground: GroundField;
  foreground: SceneryPropConfig[];
  ambient: string[];
  lights: SceneryLightsConfig;
  /** 进入场景时的默认时段；缺省由学年 / 学期推导 */
  time?: SceneryTime;
  weather?: SceneryWeather;
  /** 连续衔接用的过渡道具 key */
  transitionProp?: string;
  /** 路人密度、行为与固定场景 NPC；缺省由校验器要求补齐 */
  npc?: import('./characters').NpcConfig;
  /** 四季覆盖；缺省沿用基础配置 + 季节帧规则 */
  seasonal?: Partial<Record<ScenerySeason, SceneSeasonalOverride>>;
  /** 解析后的天空微调色（由 resolveSceneArt 写入） */
  skyTint?: string;
  /** 屏幕级取景框（由名场面覆盖写入） */
  frame?: SceneryFrameKind;
  /** 地面积水倒影（由名场面覆盖写入） */
  reflection?: boolean;
  /** 场景辨识签名（招牌 / 前置地标覆盖） */
  sceneIdentity?: SceneIdentityConfig;
}

export interface SceneArtData {
  version: 1;
  palettes: Record<string, string[]>;
  scenes: Record<string, SceneArtConfig>;
  /** 名场面美术变体，key 为 timeline 里的 vista id */
  vistas?: Record<string, SceneVistaConfig>;
}

/** 图集里的一组动画帧：同一个逻辑 key 的多帧 */
export interface SceneryAnimation {
  frames: string[];
  fps: number;
}

/** 图集 manifest 中一帧的位置与原始尺寸 */
export interface SceneryFrame {
  key: string;
  atlas: string;
  frame: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sourceW?: number;
  sourceH?: number;
  /** 建筑夜光帧；普通道具为空 */
  glow?: string;
  group: 'common' | 'year1' | 'year2' | 'year3' | 'year4';
  seed?: number;
  /** 主图像素内容的稳定 FNV 哈希，用于验证变体不重复；夜光帧可省略 */
  hash?: string;
  template?: BuildingTemplate | 'landmark' | 'prop' | 'season' | 'ground' | 'skyline';
  season?: ScenerySeason;
}

export interface SceneryAtlasPage {
  key: string;
  image: string;
  json: string;
  width: number;
  height: number;
  group: SceneryFrame['group'];
  bytesEstimate: number;
}

export interface SceneryManifest {
  version: 1;
  pageLimit: 2048;
  chunkSize: 640;
  pages: SceneryAtlasPage[];
  frames: Record<string, SceneryFrame>;
  /** 同一逻辑 key 的季节替代帧，例如 tree_ginkgo.autumn */
  seasonal: Record<string, Partial<Record<ScenerySeason, string>>>;
  /** 同一逻辑 key 的动画帧，例如 flag 的 2～4 帧 */
  animations?: Record<string, SceneryAnimation>;
  glow: Record<string, string>;
  ground: Record<string, string>;
  generatedBy: string;
  /** 可选：构建时预算与模板统计 */
  budgets?: {
    maxObjects: 300;
    particleLimits: { rain: 180; snow: 120 };
    estimatedYearMemory: Record<string, number>;
  };
}

export interface LayoutInstance {
  /** 稳定 id：scene:layer:ordinal:asset */
  id: string;
  layer: Exclude<SceneryLayer, 'sky' | 'ground'>;
  /** 物件的落点带（buildSceneLayout 计算）；渲染层按此决定 factor 与深度。 */
  band: SceneryBand;
  /** band→视差系数（F6 buildSceneLayout 写入，渲染层读此）。 */
  factor: number;
  /** 世界坐标（场景局部距离），不是屏幕坐标 */
  x: number;
  y: number;
  asset: string;
  frame: string;
  glowFrame?: string;
  scale: number;
  variant: number;
  season: ScenerySeason;
  chunk: number;
  /** 同层排序用；通常为地面 y 或固定层内序号 */
  depth: number;
  /** 地标 / 建筑 / 道具 / 过渡物，便于调试与预算分类 */
  kind: 'landmark' | 'building' | 'prop' | 'foreground' | 'skyline' | 'transition';
  /** 建筑楼层配置（供后续变体筛选 / 调试） */
  floors?: number;
  /** 配置里写死了位置（at 锚点）的物件，摆放冲突时不移位 */
  anchored?: boolean;
}

export interface GroundBandLayout {
  key: string;
  frame: string;
  y: number;
  height: number;
}

export interface GroundLayout {
  /** 主底纹 key（兼容旧代码读 `.key`）。 */
  key: string;
  frame: string;
  y: number;
  /** 三条带：back / walk / front。 */
  bands: {
    back: GroundBandLayout;
    walk: GroundBandLayout;
    front: GroundBandLayout;
  };
  /** 可选季节覆盖层（雪 / 落叶）。 */
  overlay?: GroundBandLayout;
}

export interface SceneLayout {
  sceneId: string;
  seed: number;
  year: number;
  length: number;
  chunkSize: number;
  chunks: number;
  instances: LayoutInstance[];
  /** 与 chunk 字段对应的实例分组，供可见块 O(可见块数) 查询 */
  groups: Record<number, LayoutInstance[]>;
  ground: GroundLayout;
  skyline: {
    style: ScenerySkylineConfig['style'];
    seed: number;
  };
  time: SceneryTime;
  weather: SceneryWeather;
  season: ScenerySeason;
  lights: Required<SceneryLightsConfig>;
  ambient: string[];
  /** 名场面 id；普通场景为空 */
  vista?: string;
  /** 解析后的天空微调色 */
  skyTint?: string;
}

export interface VisibleChunks {
  min: number;
  max: number;
  instances: LayoutInstance[];
}

export const LAYER_DEPTH: Record<SceneryLayer, number> = {
  sky: -100,
  skyline: -80,
  buildings: -50,
  props: 0,
  ground: -10,
  foreground: 20,
};

export const PARALLAX_FACTORS: Record<SceneryLayer, number> = {
  sky: 0.02,
  skyline: 0.15,
  buildings: 1,
  props: 1,
  ground: 1,
  foreground: 1.25,
};

/** Band 级视差系数（F6 buildSceneLayout 写入每个 instance.factor，渲染层读此）。 */
export const BAND_PARALLAX: Record<SceneryBand, number> = {
  sky: 0.02,
  skyline: 0.15,
  buildings: 1,
  landmark: 1,
  props_back: 1,
  props_walk: 1.0,
  props_front: 1,
  canopy: 1,
  ground_back: 1.0,
  ground_walk: 1.0,
  ground_front: 1.0,
  foreground_old: 1.25,
};

export const VISTA_BAND_PARALLAX: Record<SceneryBand, number> = {
  sky: 0.02,
  skyline: 0.11,
  buildings: 1,
  landmark: 1,
  props_back: 1,
  props_walk: 1,
  props_front: 1.0,
  canopy: 1,
  ground_back: 1.0,
  ground_walk: 1.0,
  ground_front: 1.0,
  foreground_old: 1.12,
};

/**
 * 名场面「拉远」后的各层系数：远景移动更慢、前景略慢。
 * 不使用相机 zoom（整数倍放大下非整数缩放会让像素列宽不均）。
 */
export const VISTA_PULLBACK_FACTORS: Record<SceneryLayer, number> = {
  sky: 0.02,
  skyline: 0.11,
  buildings: 1,
  props: 1,
  ground: 1,
  foreground: 1.12,
};

/** 拉远时远景整体下移的像素数，露出更多天空。 */
export const VISTA_PULLBACK_OFFSET_Y = 6;

/** mix 0→1 在基础系数与拉远系数之间插值；块查询、渲染与预算统计共用这一份。 */
export function parallaxFactorsFor(mix: number): Record<SceneryLayer, number> {
  const t = Math.max(0, Math.min(1, mix));
  const result = {} as Record<SceneryLayer, number>;
  for (const layer of Object.keys(PARALLAX_FACTORS) as SceneryLayer[]) {
    const base = PARALLAX_FACTORS[layer];
    const target = VISTA_PULLBACK_FACTORS[layer];
    result[layer] = base + (target - base) * t;
  }
  return result;
}

/** band 级插值；buildSceneLayout 在拉远模式下按此为每个 instance 写入 factor。 */
export function parallaxBandFactorsFor(mix: number): Record<SceneryBand, number> {
  const t = Math.max(0, Math.min(1, mix));
  const result = {} as Record<SceneryBand, number>;
  for (const band of Object.keys(BAND_PARALLAX) as SceneryBand[]) {
    const base = BAND_PARALLAX[band];
    const target = VISTA_BAND_PARALLAX[band];
    result[band] = base + (target - base) * t;
  }
  return result;
}

/** 地面配置对象化（walk / back / front 三带 + 可选 overlay）。 */
export interface GroundConfig {
  walk: string;
  back: string;
  front: string;
  overlay?: string;
}
/** 地面 bands 写法：直接指定三条带的 frame / y / height，以及可选覆盖层。 */
export interface GroundBandsConfig {
  key: string;
  bands: Record<'back' | 'walk' | 'front', { frame: string; y: number; height: number }>;
  overlay?: { frame: string; y: number; height: number };
}
/** 运行时兼容：SceneArtConfig.ground 接受 string（旧写法，自动映射）、GroundConfig 或 GroundBandsConfig。 */
export type GroundField = string | GroundConfig | GroundBandsConfig;
