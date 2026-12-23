/**
 * 角色 / 路人 / 场景 NPC 的确定性配置与生成。
 * 纯逻辑：不依赖 Phaser、DOM 或 Node fs；生成器与运行时共用这里的词表。
 */
import { assetUrl } from './assetUrl';
import { sceneryRng } from './scenery';
import type { RNG } from './rng';
import type { GameState } from './types';
import type { ScenerySeason, SceneryWeather } from './sceneryTypes';

export const BODY_TYPES = ['average', 'slim', 'stocky', 'short', 'elder', 'child'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const OUTFITS = ['short_sleeve', 'shirt', 'sport', 'hoodie', 'jacket', 'down_coat', 'intern_shirt', 'gown'] as const;
export type Outfit = (typeof OUTFITS)[number];

export const HAIR_STYLES = ['short', 'bob', 'messy', 'ponytail', 'crop', 'long', 'bun', 'bald'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

/** 可叠加的手持 / 穿戴配件；全部为原创通用物件。 */
export const ACCESSORIES = [
  'backpack', 'shoulder_bag', 'book', 'phone', 'umbrella', 'luggage',
  'delivery_box', 'briefcase', 'id_badge', 'kite', 'cat_food', 'headphones',
] as const;
export type Accessory = (typeof ACCESSORIES)[number];

export const NPC_BEHAVIORS = [
  'walk_toward', 'walk_along', 'bike', 'run',
  'sit_read', 'sit_phone', 'queue', 'chat_pair', 'drag_luggage',
] as const;
export type NpcBehavior = (typeof NPC_BEHAVIORS)[number];

/** 有固定站位的场景专属 NPC。 */
export const FIXED_NPC_IDS = [
  'canteen_aunt', 'dorm_keeper', 'guard', 'librarian', 'clerk',
  'delivery_rider', 'hr_recruiter', 'exam_proctor', 'train_conductor',
] as const;
export type FixedNpcId = (typeof FIXED_NPC_IDS)[number];

export const PORTRAIT_MOODS = ['calm', 'smile', 'awkward', 'sad'] as const;
export type PortraitMood = (typeof PORTRAIT_MOODS)[number];

export interface CharacterLook {
  body: BodyType;
  skin: number;
  hair: HairStyle;
  hairColor: number;
  top: number;
  bottom: number;
  outfit: Outfit;
  accessory?: Accessory;
  hat?: 'cap' | 'helmet' | 'mortarboard';
  /** 父母白发变体 / 长者；普通路人即使有浅色发色也不变白 */
  grayHair?: boolean;
  /** 雨天叠加雨伞；不占用背包 / 书本等真实配件槽。 */
  umbrella?: boolean;
}

export interface FixedNpcConfig {
  id: FixedNpcId;
  /** 场景长度的相对位置 0～1 */
  at: number;
  behavior: Extract<NpcBehavior, 'sit_read' | 'sit_phone' | 'queue' | 'chat_pair' | 'walk_along' | 'drag_luggage'>;
  /** 专属气泡；不填则只使用路人气泡池 */
  bubble?: string;
}

export interface NpcConfig {
  /** 0～1，决定随机路人数量与间隔 */
  density: number;
  behaviors: NpcBehavior[];
  /** 允许出现的配件；不填使用行为默认配件 */
  extras?: Accessory[];
  fixed?: FixedNpcConfig[];
  /** 季节覆盖：例如冬天减少户外活动、考试周增加 queue */
  seasonal?: Partial<Record<ScenerySeason, NpcSeasonalOverride>>;
}

export interface NpcSeasonalOverride {
  density?: number;
  behaviors?: NpcBehavior[];
  extras?: Accessory[];
}

export interface ResolvedNpcProfile {
  density: number;
  behaviors: NpcBehavior[];
  extras: Accessory[];
  fixed: FixedNpcConfig[];
  /** 天气 / 学期强制覆盖的配件 */
  forcedAccessory?: Accessory;
  outfit: Outfit;
}

/**
 * NPC 三条线：后（远）/ 中（主角）/ 前（近）；深度按 lane 排序。
 * 行走带范围 y ≈ 292～346，三档站位均匀分布：
 *   back  312 — 后排，远处大气感（tint 0xd8d8e0 压暗）
 *   mid   330 — 主角所在线（Player feetY=330）
 *   front 346 — 前排，最靠近镜头
 */
export type NpcLane = 'back' | 'mid' | 'front';

/**
 * 主角位于 lane='mid'（y=330）。NPC 三条线的 y 常量。
 * 同一 lane 上的 NPC 不能与主角相向穿过（由 assignNpcLane 保证）。
 */
export const NPC_LANE_Y: Record<NpcLane, number> = {
  back: 312,    // 后排（视觉上更远）
  mid: 330,     // 主角所在线
  front: 346,   // 前排（视觉上更近，最靠近镜头）
};

/** 后排 NPC 整体浅 tint，模拟远处大气感；主 / 前排不 tint。 */
export const NPC_LANE_TINT: Partial<Record<NpcLane, number>> = {
  back: 0xd8d8e0,
};

export interface NpcSpawn {
  /** 同场景内稳定的实例 id */
  id: string;
  kind: 'random' | 'fixed';
  /** 对应生成器里的外观 id（npc_00～npc_23 / 固定 NPC id） */
  lookId: string;
  look: CharacterLook;
  behavior: NpcBehavior;
  worldX: number;
  /** 0.82～1.04；小孩 / 体型已决定基础高度，这里只做远近变化 */
  scale: number;
  facing: 1 | -1;
  /** queue / chat_pair 的组员共享一个 groupId */
  groupId?: string;
  /** 组内序号，用于排队间距与对话朝向 */
  groupIndex?: number;
  bubble?: string;
  fixedId?: FixedNpcId;
  /** 站位 lane（由纯逻辑决定，保证确定性）。 */
  lane?: NpcLane;
}

export interface BuildNpcOptions {
  sceneId: string;
  seed: number;
  length: number;
  year: number;
  season: ScenerySeason;
  weather: SceneryWeather;
  profile: NpcConfig;
  /** 场景所在学期：autumn / spring / summer / winter，由调用方传入用于毕业季判断 */
  term?: string;
}

export const NPC_RANDOM_LIMIT = 12;
/** 高密度时约 80px 一个，低密度约 120px；保证主要场景同屏约 8 个。 */
const NPC_SPACING_BASE = 150;
const NPC_SPACING_DENSITY = 70;
const FIRST_SPAWN = 240;

const DEFAULT_EXTRAS: Accessory[] = ['backpack', 'shoulder_bag', 'book', 'phone'];

/**
 * 每个服装下固定生成 10 个路人槽位。运行时直接复用这里的外观，
 * 保证 look / lookId / 生成器贴图三者一致；雨伞不烘焙进整人图，
 * 而是由 NpcView 按 look.umbrella 叠加，因此雨天也能保持体型与发型差异。
 */
export const NPC_LOOK_COUNT = 10;
export const NPC_SLOT_ACCESSORIES: Array<Accessory | undefined> = [
  'backpack', 'book', 'phone', 'shoulder_bag', undefined,
  'luggage', 'briefcase', 'headphones', 'delivery_box', 'id_badge',
];

export function npcPresetLook(outfit: Outfit, slot: number): CharacterLook {
  const index = ((slot % NPC_LOOK_COUNT) + NPC_LOOK_COUNT) % NPC_LOOK_COUNT;
  const outfitIndex = OUTFITS.indexOf(outfit);
  return {
    body: BODY_TYPES[index % BODY_TYPES.length] as BodyType,
    skin: index % 2,
    hair: HAIR_STYLES[(index + outfitIndex) % HAIR_STYLES.length] as HairStyle,
    hairColor: index % 3,
    top: (index + outfitIndex) % 6,
    bottom: index % 3,
    outfit,
    accessory: NPC_SLOT_ACCESSORIES[index],
  };
}

export function npcLookId(outfit: Outfit, slot: number): string {
  return `npc_${outfit}_${((slot % NPC_LOOK_COUNT) + NPC_LOOK_COUNT) % NPC_LOOK_COUNT}`;
}

/** 当前行为与场景允许的配件；无配件槽位始终可用，避免候选集为空。 */
function allowedNpcAccessories(behavior: NpcBehavior, extras: Accessory[]): Set<Accessory | undefined> {
  return new Set<Accessory | undefined>([
    undefined,
    ...(BEHAVIOR_ACCESSORY[behavior] ?? []),
    ...extras,
  ]);
}

function pickNpcSlot(
  rng: RNG,
  outfit: Outfit,
  behavior: NpcBehavior,
  extras: Accessory[],
  used: Set<number>,
  unique: boolean,
  bodies?: BodyType[],
): number {
  const allowed = allowedNpcAccessories(behavior, extras);
  const allSlots = Array.from({ length: NPC_LOOK_COUNT }, (_, slot) => slot);
  let candidates = allSlots.filter((slot) => allowed.has(NPC_SLOT_ACCESSORIES[slot]));
  if (bodies && bodies.length > 0) {
    const ageCandidates = candidates.filter((slot) => bodies.includes(npcPresetLook(outfit, slot).body));
    const anyAge = allSlots.filter((slot) => bodies.includes(npcPresetLook(outfit, slot).body));
    if (ageCandidates.length > 0) candidates = ageCandidates;
    else if (anyAge.length > 0) candidates = anyAge;
  }
  if (candidates.length === 0) candidates = allSlots;
  if (unique) {
    const unused = candidates.filter((slot) => !used.has(slot));
    const allUnused = Array.from({ length: NPC_LOOK_COUNT }, (_, slot) => slot)
      .filter((slot) => !used.has(slot));
    // 前 8 个优先保证外观不同；行为配件候选不足时允许其它配件。
    if (unused.length > 0) candidates = unused;
    else if (allUnused.length > 0) candidates = allUnused;
  }
  if (candidates.length === 0) candidates = Array.from({ length: NPC_LOOK_COUNT }, (_, slot) => slot);
  return pick(rng, candidates);
}

const BEHAVIOR_ACCESSORY: Partial<Record<NpcBehavior, Accessory[]>> = {
  walk_toward: ['backpack', 'shoulder_bag', 'phone'],
  walk_along: ['backpack', 'book', 'phone'],
  bike: ['backpack', 'shoulder_bag'],
  run: ['phone'],
  sit_read: ['book'],
  sit_phone: ['phone'],
  queue: ['phone', 'book'],
  chat_pair: ['phone', 'shoulder_bag'],
  drag_luggage: ['luggage'],
};

/** 重要角色 / 专属 NPC 的固定外观；生成器与运行时按 id 取。 */
export interface CharacterDef {
  id: string;
  name: string;
  look: CharacterLook;
  /** 有头像的角色；专属 NPC 为 false */
  portrait: boolean;
  /** 大四换装 / 白发等变体 */
  variants?: Record<string, Partial<CharacterLook>>;
}

const LOOK = (
  body: BodyType,
  hair: HairStyle,
  outfit: Outfit,
  top: number,
  extra: Partial<CharacterLook> = {},
): CharacterLook => ({
  body,
  skin: 0,
  hair,
  hairColor: 0,
  top,
  bottom: 0,
  outfit,
  ...extra,
});

export const CHARACTER_DEFS: Record<string, CharacterDef> = {
  juan: {
    id: 'juan', name: '阿卷', portrait: true,
    look: LOOK('average', 'short', 'sport', 2, { accessory: 'backpack' }),
    variants: { year4: { outfit: 'intern_shirt', accessory: 'id_badge' } },
  },
  chen: {
    id: 'chen', name: '老陈', portrait: true,
    look: LOOK('stocky', 'messy', 'short_sleeve', 3, { accessory: 'headphones' }),
    variants: { year4: { outfit: 'intern_shirt', accessory: 'id_badge' } },
  },
  lin: {
    id: 'lin', name: '小林', portrait: true,
    look: LOOK('slim', 'bob', 'hoodie', 1, { accessory: 'book' }),
    variants: {
      male: { hair: 'short' },
      year4: { outfit: 'intern_shirt', accessory: 'id_badge' },
    },
  },
  senior: {
    id: 'senior', name: '学长', portrait: true,
    look: LOOK('average', 'short', 'jacket', 4, { accessory: 'shoulder_bag' }),
    variants: { female: { hair: 'ponytail' } },
  },
  crush_a: {
    id: 'crush_a', name: '图书馆的 TA', portrait: true,
    look: LOOK('slim', 'long', 'hoodie', 1, { accessory: 'book' }),
    variants: { male: { hair: 'short', body: 'average' } },
  },
  crush_b: {
    id: 'crush_b', name: '社团的 TA', portrait: true,
    look: LOOK('average', 'ponytail', 'sport', 2, { accessory: 'shoulder_bag' }),
    variants: { male: { hair: 'crop' } },
  },
  crush_c: {
    id: 'crush_c', name: '实习认识的 TA', portrait: true,
    look: LOOK('average', 'bun', 'jacket', 5, { accessory: 'briefcase' }),
    variants: { male: { hair: 'short' } },
  },
  father: {
    id: 'father', name: '爸爸', portrait: true,
    look: LOOK('average', 'short', 'jacket', 4, { hairColor: 0 }),
    variants: { gray1: { hairColor: 1, grayHair: true }, gray2: { hairColor: 2, grayHair: true } },
  },
  mother: {
    id: 'mother', name: '妈妈', portrait: true,
    look: LOOK('average', 'bob', 'jacket', 3, { hairColor: 0 }),
    variants: { gray1: { hairColor: 1, grayHair: true }, gray2: { hairColor: 2, grayHair: true } },
  },
  cat: {
    id: 'cat', name: '橘猫', portrait: false,
    look: LOOK('short', 'short', 'short_sleeve', 0),
  },
};

export const FIXED_NPC_DEFS: Record<FixedNpcId, CharacterDef> = {
  canteen_aunt: {
    id: 'canteen_aunt', name: '食堂阿姨', portrait: false,
    look: LOOK('average', 'bun', 'jacket', 1, { hat: 'cap' }),
  },
  dorm_keeper: {
    id: 'dorm_keeper', name: '宿管阿姨', portrait: false,
    look: LOOK('average', 'bun', 'jacket', 3),
  },
  guard: {
    id: 'guard', name: '保安', portrait: false,
    look: LOOK('stocky', 'crop', 'jacket', 5, { hat: 'cap' }),
  },
  librarian: {
    id: 'librarian', name: '图书馆管理员', portrait: false,
    look: LOOK('slim', 'bun', 'shirt', 1, { accessory: 'book' }),
  },
  clerk: {
    id: 'clerk', name: '便利店店员', portrait: false,
    look: LOOK('average', 'short', 'sport', 2, { hat: 'cap' }),
  },
  delivery_rider: {
    id: 'delivery_rider', name: '外卖骑手', portrait: false,
    look: LOOK('average', 'crop', 'jacket', 0, { accessory: 'delivery_box', hat: 'helmet' }),
  },
  hr_recruiter: {
    id: 'hr_recruiter', name: '招聘会 HR', portrait: false,
    look: LOOK('average', 'short', 'intern_shirt', 4, { accessory: 'briefcase' }),
  },
  exam_proctor: {
    id: 'exam_proctor', name: '监考老师', portrait: false,
    look: LOOK('slim', 'bun', 'intern_shirt', 1, { accessory: 'book' }),
  },
  train_conductor: {
    id: 'train_conductor', name: '列车员', portrait: false,
    look: LOOK('average', 'short', 'jacket', 5, { hat: 'cap' }),
  },
};

export function isNpcBehavior(value: unknown): value is NpcBehavior {
  return typeof value === 'string' && (NPC_BEHAVIORS as readonly string[]).includes(value);
}

export function isFixedNpcId(value: unknown): value is FixedNpcId {
  return typeof value === 'string' && (FIXED_NPC_IDS as readonly string[]).includes(value);
}

export function isPortraitMood(value: unknown): value is PortraitMood {
  return typeof value === 'string' && (PORTRAIT_MOODS as readonly string[]).includes(value);
}

/** 按季节 / 天气 / 学年推导基础服装与强制配件。 */
export function resolveNpcProfile(
  profile: NpcConfig,
  options: { year: number; season: ScenerySeason; weather: SceneryWeather; term?: string },
): ResolvedNpcProfile {
  const { year, season, weather, term } = options;
  const seasonal = profile.seasonal?.[season];
  const outfit: Outfit = year === 4 && term === 'summer'
    ? 'gown'
    : season === 'winter'
      ? 'down_coat'
      : season === 'summer' || term === 'summer'
        ? 'short_sleeve'
        : season === 'autumn'
          ? 'jacket'
          : 'hoodie';
  return {
    density: seasonal?.density ?? profile.density,
    behaviors: [...(seasonal?.behaviors ?? profile.behaviors)],
    extras: [...(seasonal?.extras ?? profile.extras ?? DEFAULT_EXTRAS)],
    fixed: [...(profile.fixed ?? [])],
    forcedAccessory: weather === 'rain' ? 'umbrella' : undefined,
    outfit,
  };
}

function pick<T>(rng: RNG, list: readonly T[]): T {
  return list[rng.int(0, list.length - 1)] as T;
}

/** 外观签名用于同屏去重；体型 / 发型 / 上衣色 / 配件都参与。 */
export function lookSignature(look: CharacterLook): string {
  return [look.body, look.hair, look.hairColor, look.top, look.outfit, look.accessory ?? '-'].join('|');
}

function behaviorFor(rng: RNG, behaviors: NpcBehavior[]): NpcBehavior {
  if (behaviors.length === 0) return 'walk_toward';
  // 行走类权重更高，避免满街久坐；其余行为等概率。
  const weighted: NpcBehavior[] = [];
  for (const behavior of behaviors) {
    const weight = behavior === 'walk_toward' || behavior === 'walk_along' ? 3 : 1;
    for (let i = 0; i < weight; i++) weighted.push(behavior);
  }
  return pick(rng, weighted);
}

/**
 * 生成一个场景的 NPC 实例。世界坐标与外观由场景 id + 局种子派生，
 * 同一局反复进入同一场景会得到同一批人；数量受 NPC_RANDOM_LIMIT 限制。
 */
/**
 * NPC 站位 lane 分配：纯逻辑 + RNG（确定性行为）。
 * - 迎面走（facing 反向）→ back / front 各 50%，避免和主角（mid=330）重叠穿过。
 * - 同向走 / 排队 / 聊天 → 默认 back，排队的 groupIndex 为偶数时轮换到 front。
 * - 跑步 → front（更有动感的近景）。
 * - 坐 / 骑车 → back（远处更自然）。
 * - 固定 NPC：`queue` → front；`chat_pair` → back；其余 → back。
 */
function assignNpcLane(
  behavior: NpcBehavior,
  facing: 1 | -1,
  rng: { next(): number },
  groupIndex = 0,
  fixed = false,
): NpcLane {
  if (fixed) {
    if (behavior === 'queue') return 'front';
    if (behavior === 'chat_pair') return 'back';
    return 'back';
  }
  const isOncoming = facing === -1; // 主角 facing 1，所以 facing -1 是迎面
  if (behavior === 'sit_phone' || behavior === 'sit_read') return 'back';
  if (behavior === 'bike') return 'back';
  if (behavior === 'run') return isOncoming ? 'front' : 'front';
  if (behavior === 'queue') {
    return groupIndex % 2 === 0 ? 'front' : 'back';
  }
  if (isOncoming) {
    return rng.next() < 0.5 ? 'back' : 'front';
  }
  return 'back';
}

export function buildNpcSpawns(options: BuildNpcOptions): NpcSpawn[] {
  const { sceneId, seed, length, profile } = options;
  const resolved = resolveNpcProfile(profile, options);
  const rng = sceneryRng(`${sceneId}:npc`, seed, 771);
  const spawns: NpcSpawn[] = [];
  const usedSlots = new Set<number>();

  const spacing = NPC_SPACING_BASE - NPC_SPACING_DENSITY * resolved.density;
  const count = resolved.density <= 0 ? 0 : Math.round(length / spacing);

  let x = FIRST_SPAWN + rng.int(-60, 100);
  let index = 0;
  while (index < count && x < length - 220) {
    const behavior = behaviorFor(rng, resolved.behaviors);
    const isKidOrElder = sceneId === 'train_station' || sceneId === 'hometown';
    const bodies = isKidOrElder && rng.next() < 0.3 ? ['elder', 'child'] as BodyType[] : undefined;

    // 前 8 个随机路人使用不同槽位；之后允许重复。
    const slot = pickNpcSlot(rng, resolved.outfit, behavior, resolved.extras, usedSlots, index < 8, bodies);
    if (index < 8) usedSlots.add(slot);
    const look = npcPresetLook(resolved.outfit, slot);
    if (resolved.forcedAccessory === 'umbrella') look.umbrella = true;

    const groupId = behavior === 'queue' || behavior === 'chat_pair'
      ? `${sceneId}:${index}:group`
      : undefined;
    const groupSize = behavior === 'queue' ? rng.int(3, 5) : behavior === 'chat_pair' ? 2 : 1;

    for (let groupIndex = 0; groupIndex < groupSize; groupIndex++) {
      const memberBodies = groupIndex > 0 && isKidOrElder && rng.next() < 0.25
        ? ['elder', 'child'] as BodyType[]
        : undefined;
      const memberSlot = groupIndex === 0
        ? slot
        : pickNpcSlot(rng, resolved.outfit, behavior, resolved.extras, usedSlots, false, memberBodies);
      const memberLook = groupIndex === 0 ? look : npcPresetLook(resolved.outfit, memberSlot);
      if (resolved.forcedAccessory === 'umbrella') memberLook.umbrella = true;
      const facing: 1 | -1 = behavior === 'chat_pair' ? (groupIndex === 0 ? 1 : -1) : rng.next() < 0.5 ? 1 : -1;
      spawns.push({
        id: `${sceneId}:npc:${index}:${groupIndex}`,
        kind: 'random',
        lookId: npcLookId(resolved.outfit, groupIndex === 0 ? slot : memberSlot),
        look: memberLook,
        behavior,
        worldX: Math.round(x + groupIndex * (behavior === 'queue' ? 34 : 26)),
        scale: 0.9 + rng.int(0, 12) / 100,
        facing,
        groupId,
        groupIndex,
        lane: assignNpcLane(behavior, facing, rng, groupIndex),
      });
    }

    x += spacing + rng.int(-24, 36);
    index += 1;
  }

  for (const fixed of resolved.fixed) {
    const def = FIXED_NPC_DEFS[fixed.id];
    if (!def) continue;
    spawns.push({
      id: `${sceneId}:fixed:${fixed.id}`,
      kind: 'fixed',
      fixedId: fixed.id,
      lookId: fixed.id,
      look: { ...def.look },
      behavior: fixed.behavior,
      worldX: Math.round(fixed.at * length),
      scale: 1,
      facing: 1,
      bubble: fixed.bubble,
      groupId: fixed.behavior === 'chat_pair' ? `${sceneId}:fixed:${fixed.id}:pair` : undefined,
      groupIndex: 0,
      lane: assignNpcLane(fixed.behavior, 1, rng, 0, true),
    });
  }

  return spawns;
}

/**
 * 玩家附近会进入渲染窗口的随机路人。固定 NPC 不在这里裁剪，
 * 由渲染层按屏幕坐标自行显隐；随机路人始终最多 12 个。
 */
export function visibleRandomNpcs(
  spawns: NpcSpawn[],
  distance: number,
  limit = NPC_RANDOM_LIMIT,
): NpcSpawn[] {
  return spawns
    .filter((npc) => npc.kind === 'random' && npc.worldX > distance - 260 && npc.worldX < distance + 700)
    .sort((a, b) => Math.abs(a.worldX - distance) - Math.abs(b.worldX - distance))
    .slice(0, limit);
}

/** 道心破碎时路人整体压灰；普通状态不 tint。 */
export function npcGray(state: Pick<GameState, 'attrs' | 'flags'>): boolean {
  return state.attrs.mood < 20 || state.flags.includes('heartbroken');
}

/** 橘猫出现的场景；其余场景即使已喂熟也不生成。 */
export const CAT_ALLOWED_SCENES = [
  'canteen', 'shopping_street', 'major_building', 'subway', 'rental', 'dorm', 'school_gate',
] as const;

export function catAllowedInScene(sceneId: string): boolean {
  return (CAT_ALLOWED_SCENES as readonly string[]).includes(sceneId);
}

/** 喂猫 ≥5 次或完成「跟一段」节点后，橘猫才会在场景中跟随。 */
export function isCatFriend(feedCount: number, flags: readonly string[]): boolean {
  return feedCount >= 5 || flags.includes('cat_friend');
}

/** 每次进入一个场景段独立判定；同一段读档 / 重进结果一致。 */
export function catShouldAppear(encounterKey: string, seed: number): boolean {
  return sceneryRng(`cat:${encounterKey}`, seed, 911).next() < 0.55;
}

/** 父母白发随学年变化：大二起花白，大四全白。 */
export function parentHairVariant(year: number): string {
  if (year >= 4) return 'gray2';
  if (year >= 2) return 'gray1';
  return '';
}

/** 小林的性别 / 学年变体、学姐与候选人版本；供素材工具与测试使用。 */
export function characterVariant(id: string, gender: string, year: number): string {
  const parts: string[] = [];
  if (id === 'lin' && gender === 'male') parts.push('male');
  if (id === 'senior_f') parts.push('female');
  if (year >= 4 && (id === 'juan' || id === 'chen' || id === 'lin')) parts.push('year4');
  return parts.join('+');
}

/**
 * 剧情说话人 → 角色 id。候选人按已出现的 crushA/B/C 标记确定；
 * 找不到时返回 null，由对话框保留文字头像兜底。
 */
export function speakerToCharacter(name: string | null | undefined, state: GameState | null): string | null {
  if (!name) return null;
  const direct: Record<string, string> = {
    阿卷: 'juan', 老陈: 'chen', 小林: 'lin', 学长: 'senior', 学姐: 'senior_f',
    爸爸: 'father', 妈妈: 'mother', 爸妈: 'father',
  };
  if (direct[name]) return direct[name];
  // 场景称呼本身已经唯一确定候选人，不能因为另一位候选人已相遇而张冠李戴。
  if (name.includes('图书馆')) return 'crush_a';
  if (name.includes('社团')) return 'crush_b';
  if (name.includes('实习')) return 'crush_c';
  if (!state) return null;
  const prefixes: Array<[string, string]> = [
    ['crushC', 'crush_c'], ['crushB', 'crush_b'], ['crushA', 'crush_a'],
  ];
  if (name === 'TA' || name.includes('心动')) {
    for (const [flag, id] of prefixes) {
      if (state.flags.some((value) => value.startsWith(`${flag}_met`) || value.startsWith(`${flag}_together`))) {
        return id;
      }
    }
  }
  return null;
}

/** 玩家在「小美 / 小帅」中的选择；未选择时返回 null，由调用方保留旧默认。 */
export function crushStyleGender(flags: readonly string[] | undefined): 'male' | 'female' | null {
  if (!flags) return null;
  if (flags.includes('crush_male')) return 'male';
  if (flags.includes('crush_female')) return 'female';
  return null;
}

/**
 * 当前心动对象性别：crush_style 选择过的 flag 优先，其次回退到开局心动线设置。
 * 心动线开启时开局就已经确定性别，但 crush_style / 首次相遇事件触发时 flag 还没写入，
 * 不回退会让 {crush} 解析失败（事件打不开 → 游戏卡死）。
 */
export function crushGenderOf(
  state: Pick<GameState, 'flags' | 'crushPref'> | null | undefined,
): 'male' | 'female' | undefined {
  const styled = crushStyleGender(state?.flags);
  if (styled) return styled;
  if (state?.crushPref === 'female' || state?.crushPref === 'male') return state.crushPref;
  return undefined;
}

/** 送别长廊实际入选的候选人，避免用 C > B > A 猜测时选错。 */
export function selectedCrushCharacterId(flags: readonly string[]): 'crush_a' | 'crush_b' | 'crush_c' | null {
  const selected = ['crushC', 'crushB', 'crushA'].find((prefix) =>
    flags.includes(`${prefix}_together`)
    || flags.includes(`${prefix}_friend`)
    || flags.includes(`${prefix}_pursuing`)
    || flags.includes(`${prefix}_lost`));
  if (selected === 'crushC') return 'crush_c';
  if (selected === 'crushB') return 'crush_b';
  if (selected === 'crushA') return 'crush_a';
  return null;
}

/** 行走图 / 头像共用的实际素材 id（含性别、学年、白发变体）。 */
export function characterAssetId(characterId: string, gender: string, year = 1): string {
  if (characterId === 'lin') {
    return `lin_${gender === 'male' ? 'm' : 'f'}${year >= 4 ? '_y4' : ''}`;
  }
  if (characterId === 'senior') return 'senior';
  if (characterId === 'senior_f') return 'senior_f';
  if (characterId.startsWith('crush_')) return gender === 'male' ? `${characterId}_m` : characterId;
  if ((characterId === 'juan' || characterId === 'chen') && year >= 4) return `${characterId}_y4`;
  if (characterId === 'father' || characterId === 'mother') {
    const gray = parentHairVariant(year);
    return gray ? `${characterId}_${gray}` : characterId;
  }
  return characterId;
}

/** 头像文件相对路径；性别 / 学年变体与行走图一致。 */
export function portraitPath(characterId: string, gender: string, mood: PortraitMood, year = 1): string {
  const assetId = characterAssetId(characterId, gender, year);
  return assetUrl(`characters/portraits/${assetId}-${mood}.png`);
}
