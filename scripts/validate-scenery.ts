/** sceneArt / 图集 / 时间轴 link 校验，供 validate 与负例测试复用。 */
import { existsSync, readFileSync } from 'node:fs';
import { WALK_SPEED, YEAR_SPEED } from '../src/config';
import { buildSceneLayout, resolveSceneArt, GROUND_COMPANION } from '../src/core/scenery';
import {
  AMBIENT_KINDS,
  ART_PALETTE,
  ART_PALETTE_GROUPS,
  SCENERY_ATLAS_MEMORY_LIMIT,
  SCENERY_ATLAS_PAGE_LIMIT,
  VISTA_COUNT,
  VISTA_MAX_SECONDS,
  VISTA_MIN_SECONDS,
  VISTA_SPEED,
} from '../src/core/sceneryTypes';
import {
  ACCESSORIES,
  FIXED_NPC_IDS,
  NPC_BEHAVIORS,
  isFixedNpcId,
  isNpcBehavior,
} from '../src/core/characters';
import { decodePngFull } from './pixel-art';
import type { SceneArtData, SceneArtConfig, SceneryManifest } from '../src/core/sceneryTypes';

interface TimelineSceneInput {
  scene: string;
  length: number;
  slots: number;
  link?: string;
  transitionLength?: number;
  fixed: unknown[];
  when?: unknown;
  vista?: string;
  vistaKind?: string;
  speed?: number;
  zoom?: number;
  pullback?: number;
  musicCue?: string;
  time?: string;
  weather?: string;
}

export interface ArtValidationInput {
  sceneIds: string[];
  art: SceneArtData;
  manifest: SceneryManifest | null;
  timeline: { segments: Array<{ year: number; term: string; time?: string; scenes: TimelineSceneInput[] }> };
}

const TEMPLATES = ['dorm', 'teaching', 'office', 'shop', 'old_residential', 'hometown'];
const LINKS = ['walk', 'train', 'subway', 'timeskip'];
const TIMES = ['dawn', 'day', 'dusk', 'night'];
const SAMPLES = ['dorm', 'library', 'canteen'];
/** 阶段 23 要求做四季版本的 6 个校园场景。 */
const CAMPUS_SCENES = ['school_gate', 'dorm', 'playground', 'teaching_building', 'library', 'canteen'];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

function isRange(value: unknown): boolean {
  if (typeof value === 'number') return value > 0;
  if (Array.isArray(value) && value.length === 2) {
    return value.every((item) => typeof item === 'number' && item > 0) && value[0] <= value[1];
  }
  return false;
}

export function validateScenery(input: ArtValidationInput): string[] {
  const errors: string[] = [];
  const { sceneIds, art, manifest, timeline } = input;
  if (!art?.scenes) return ['sceneArt.json 缺少 scenes 对象'];

  const paletteGroups = Object.keys(ART_PALETTE_GROUPS);
  if (paletteGroups.length !== 7) errors.push(`美术色板必须有 7 个用途分组，当前 ${paletteGroups.length}`);
  if (ART_PALETTE.length > 40) errors.push(`美术总色板不得超过 40 色，当前 ${ART_PALETTE.length}`);
  for (const [name, colors] of Object.entries(art.palettes ?? {})) {
    if (colors.some((color) => !ART_PALETTE.includes(color.toUpperCase()))) {
      errors.push(`场景调色板 ${name} 含 D-40 之外的颜色`);
    }
  }

  const frames = manifest?.frames ?? {};
  const hasFrame = (key: string): boolean => Boolean(frames[key]);
  const hasAnimation = (key: string): boolean => Boolean(manifest?.animations?.[key]?.frames?.length);
  const checkAsset = (sceneId: string, key: string): void => {
    if (!manifest) {
      errors.push(`缺少 scenery manifest，无法验证贴图：${key}`);
    } else if (!hasFrame(key) && !hasAnimation(key) && !(manifest.seasonal?.[key] && Object.keys(manifest.seasonal[key]).length > 0)) {
      errors.push(`场景 ${sceneId} 引用的贴图 key 不存在：${key}`);
    }
  };

  const sceneYears = new Map<string, number>();
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) if (!sceneYears.has(scene.scene)) sceneYears.set(scene.scene, segment.year);
  }

  const animatedKeys = new Set(Object.keys(manifest?.animations ?? {}));
  const landmarkKeys = new Set<string>();
  const ambientKinds = new Set<string>(AMBIENT_KINDS);
  const checkAmbient = (label: string, ambient: unknown): void => {
    if (!Array.isArray(ambient) || ambient.length === 0) {
      errors.push(`${label} 至少需要 1 种环境动态`);
      return;
    }
    for (const kind of ambient) {
      if (typeof kind !== 'string' || !ambientKinds.has(kind)) errors.push(`${label} 的 ambient 非法：${String(kind)}`);
    }
  };
  /** 「连续 10 秒内至少一个会动的东西」：会动实例的最大间隔不得超过 1280px。 */
  const checkMotion = (label: string, config: SceneArtConfig, length: number, year: number): void => {
    if (!manifest) return;
    let layout;
    try {
      layout = buildSceneLayout({ config, length, seed: 20261205, year });
    } catch {
      return;
    }
    const xs = layout.instances
      .filter((instance) => animatedKeys.has(instance.asset))
      .map((instance) => instance.x)
      .sort((a, b) => a - b);
    if (xs.length === 0) {
      errors.push(`${label} 没有任何会动的环境元素`);
      return;
    }
    const points = [0, ...xs, length];
    const maxGap = Math.max(...points.slice(1).map((x, index) => x - points[index]));
    if (maxGap > 1280) errors.push(`${label} 会动元素的最大间隔 ${Math.round(maxGap)}px 超过 1280px`);
  };

  if (manifest) {
    for (const [key, animation] of Object.entries(manifest.animations ?? {})) {
      if (!Array.isArray(animation.frames) || animation.frames.length < 2) {
        errors.push(`动画 ${key} 至少需要 2 帧`);
        continue;
      }
      if (!(animation.fps > 0)) errors.push(`动画 ${key} 的 fps 必须大于 0`);
      const sizes = new Set<string>();
      for (const frameKey of animation.frames) {
        const frame = frames[frameKey];
        if (!frame) {
          errors.push(`动画 ${key} 的帧不存在：${frameKey}`);
          continue;
        }
        sizes.add(`${frame.w}x${frame.h}`);
      }
      if (sizes.size > 1) errors.push(`动画 ${key} 的帧尺寸不一致：${[...sizes].join(' / ')}`);
    }
  }

  for (const id of sceneIds) {
    const config = art.scenes[id];
    if (!config) {
      errors.push(`sceneArt 缺少场景配置：${id}`);
      continue;
    }
    if (!art.palettes[config.palette]) errors.push(`场景 ${id} 的 palette 不存在：${config.palette}`);
    if (!config.landmark?.key) errors.push(`场景 ${id} 缺少地标`);
    else checkAsset(id, config.landmark.key);
    if (!config.ground) errors.push(`场景 ${id} 缺少 ground`);
    else if (typeof config.ground === 'string') {
      // B31：ground 可以是字符串（resolveGroundConfig 自动派生成三带）或对象。
      // checkAsset 只能查 frame key，所以先 resolve 再逐个查 walk/back/front。
      const gc = GROUND_COMPANION[config.ground] ?? { walk: config.ground };
      if (gc.walk) checkAsset(id, gc.walk);
      if (gc.back) checkAsset(id, gc.back);
      if (gc.front) checkAsset(id, gc.front);
    } else if ('bands' in config.ground) {
      if (config.ground.bands.back) checkAsset(id, config.ground.bands.back.frame);
      if (config.ground.bands.walk) checkAsset(id, config.ground.bands.walk.frame);
      if (config.ground.bands.front) checkAsset(id, config.ground.bands.front.frame);
      if (config.ground.overlay) checkAsset(id, config.ground.overlay.frame);
    } else {
      if (config.ground.walk) checkAsset(id, config.ground.walk);
      if (config.ground.back) checkAsset(id, config.ground.back);
      if (config.ground.front) checkAsset(id, config.ground.front);
    }
    if (!Array.isArray(config.buildings) || config.buildings.length === 0) errors.push(`场景 ${id} 缺少建筑配置`);
    if (!Array.isArray(config.props)) errors.push(`场景 ${id} 缺少 props`);
    if (!Array.isArray(config.foreground)) errors.push(`场景 ${id} 缺少 foreground`);

    const propKeys = new Set<string>();
    for (const building of config.buildings ?? []) {
      const styles = Array.isArray(building.style) ? building.style : [building.style];
      for (const style of styles) {
        if (!TEMPLATES.includes(style)) errors.push(`场景 ${id} 使用未知建筑模板：${style}`);
      }
      if (building.every !== undefined && !isRange(building.every)) errors.push(`场景 ${id} 建筑 every 非法`);
    }
    for (const prop of [...(config.props ?? []), ...(config.foreground ?? [])]) {
      if (!prop.key) errors.push(`场景 ${id} 存在空道具 key`);
      else {
        propKeys.add(prop.key);
        checkAsset(id, prop.key);
      }
      if (prop.every !== undefined && !isRange(prop.every)) errors.push(`场景 ${id} 道具 ${prop.key} 的 every 非法`);
      if (prop.at !== undefined) {
        const list = Array.isArray(prop.at) ? prop.at : [prop.at];
        if (list.some((at) => typeof at !== 'number' || at < 0 || at > 1)) errors.push(`场景 ${id} 道具 ${prop.key} 的 at 必须在 0～1`);
      }
    }
    if (propKeys.size < 3) errors.push(`场景 ${id} 至少需要 3 种小物件，当前 ${propKeys.size}`);
    if (propKeys.size < 6) errors.push(`场景 ${id} 至少需要 6 种小物件，当前 ${propKeys.size}`);
    if (config.transitionProp) checkAsset(id, config.transitionProp);
    if (landmarkKeys.has(config.landmark?.key ?? '')) {
      errors.push(`场景 ${id} 的地标 key 与其他场景重复：${config.landmark?.key}`);
    }
    if (config.landmark?.key) landmarkKeys.add(config.landmark.key);

    const year = sceneYears.get(id) ?? 1;
    const sceneLengths = timeline.segments
      .flatMap((segment) => segment.scenes)
      .filter((scene) => scene.scene === id)
      .map((scene) => scene.length);
    const layoutLength = sceneLengths.length > 0 ? Math.max(...sceneLengths) : 1000;
    try {
      const layout = buildSceneLayout({ config: config as SceneArtConfig, length: layoutLength, seed: 20261205, year });
      const usedVariants = new Set<string>();
      for (const instance of layout.instances) {
        if (instance.kind === 'building') usedVariants.add(instance.asset);
      }
      if (usedVariants.size < 2) {
        errors.push(`场景 ${id} 实际布局中至少需要 2 种建筑变体，当前 ${usedVariants.size}`);
      }
    } catch (error) {
      errors.push(`场景 ${id} 布局失败：${String(error)}`);
    }

    checkAmbient(`场景 ${id}`, config.ambient);
    checkMotion(`场景 ${id}`, config as SceneArtConfig, layoutLength, year);

    // NPC：密度 / 行为 / 配件 / 固定站位。
    const npc = config.npc;
    if (!npc) {
      errors.push(`场景 ${id} 缺少 npc 配置`);
    } else {
      if (!(npc.density >= 0 && npc.density <= 1)) errors.push(`场景 ${id} 的 npc.density 必须在 0～1`);
      if (!Array.isArray(npc.behaviors) || npc.behaviors.length === 0) {
        errors.push(`场景 ${id} 至少需要 1 种 npc 行为`);
      } else {
        for (const behavior of npc.behaviors) {
          if (!isNpcBehavior(behavior)) errors.push(`场景 ${id} 的 npc 行为非法：${String(behavior)}`);
        }
      }
      for (const extra of npc.extras ?? []) {
        if (!ACCESSORIES.includes(extra)) errors.push(`场景 ${id} 的 npc 配件非法：${extra}`);
      }
      for (const fixed of npc.fixed ?? []) {
        if (!isFixedNpcId(fixed.id)) errors.push(`场景 ${id} 的固定 NPC 非法：${String(fixed.id)}`);
        if (!(fixed.at >= 0 && fixed.at <= 1)) errors.push(`场景 ${id} 的固定 NPC ${fixed.id} at 必须在 0～1`);
        if (!NPC_BEHAVIORS.includes(fixed.behavior)) errors.push(`场景 ${id} 的固定 NPC ${fixed.id} 行为非法`);
      }
    }

    if (SAMPLES.includes(id)) {
      if (propKeys.size < 8) errors.push(`样板场景 ${id} 至少需要 8 种不同小物件，当前 ${propKeys.size}`);
      const usedVariants = new Set<string>();
      const year = sceneYears.get(id) ?? 1;
      const sceneLength = timeline.segments.flatMap((segment) => segment.scenes).find((scene) => scene.scene === id)?.length ?? 1000;
      const layout = buildSceneLayout({ config: config as SceneArtConfig, length: sceneLength, seed: 20261205, year });
      // === C2 增强：前景 band 不能落在主角 y 282–330 区间 ===
      for (const instance of layout.instances) {
        if (instance.layer !== 'foreground') continue;
        if (instance.band === 'canopy' || instance.band === 'props_front') continue;
        if (instance.y >= 282 && instance.y <= 330) {
          errors.push(`场景 ${id} 前景 ${instance.asset} 落在主角 y=${instance.y}（282–330 禁止区间）`);
        }
      }
      for (const instance of layout.instances) {
        if (instance.kind === 'building') usedVariants.add(instance.asset);
      }
      if (usedVariants.size < 3) errors.push(`样板场景 ${id} 至少需要 3 种当前学年可用的建筑变体，当前 ${usedVariants.size}`);
    }

    try {
      buildSceneLayout({ config: config as SceneArtConfig, length: 700, seed: 20261205, year: sceneYears.get(id) ?? 1 });
    } catch (error) {
      errors.push(`场景 ${id} 布局失败：${String(error)}`);
    }
  }

  // 6 个校园场景必须有四季版本：树 / 地被 / 环境动态 / 天空色调随季节变化。
  for (const id of CAMPUS_SCENES) {
    const config = art.scenes[id];
    if (!config) continue;
    const seasonal = config.seasonal ?? {};
    const lengths = timeline.segments
      .flatMap((segment) => segment.scenes)
      .filter((scene) => scene.scene === id)
      .map((scene) => scene.length);
    const length = lengths.length > 0 ? Math.max(...lengths) : 1000;
    const year = sceneYears.get(id) ?? 1;
    const results = new Set<string>();
    for (const season of SEASONS) {
      const override = seasonal[season];
      if (!override) {
        errors.push(`校园场景 ${id} 缺少 ${season} 季节版本`);
        continue;
      }
      const resolved = resolveSceneArt(config as SceneArtConfig, { season });
      results.add(JSON.stringify(resolved));
      checkAmbient(`场景 ${id}（${season}）`, resolved.ambient);
      checkMotion(`场景 ${id}（${season}）`, resolved as SceneArtConfig, length, year);
      if (resolved.skyTint && !ART_PALETTE.includes(resolved.skyTint.toUpperCase())) {
        errors.push(`场景 ${id}（${season}）的 skyTint 不在 D-40 内：${resolved.skyTint}`);
      }
    }
    if (results.size !== SEASONS.length) errors.push(`校园场景 ${id} 的四季版本结果不是互不相同`);
  }

  for (const segment of timeline.segments) {
    if (segment.time && !TIMES.includes(segment.time)) errors.push(`时间轴 ${segment.year}-${segment.term} 的 time 非法：${segment.time}`);
    for (const [sceneIndex, scene] of segment.scenes.entries()) {
      const label = `${segment.year}-${segment.term} ${scene.scene}`;
      if (scene.link && !LINKS.includes(scene.link)) errors.push(`${label} 的 link 非法：${scene.link}`);
      if (scene.transitionLength !== undefined && (scene.transitionLength < 300 || scene.transitionLength > 600)) {
        errors.push(`${label} 的 transitionLength 必须为 300～600`);
      }
      // 分支场景（带 when）是学期首场景的互斥替代，不参与位置规则。
      if (scene.when) continue;
      // 缺省与 timeline.sceneLink 一致：同学期 walk，学期首场景 timeskip。
      const link = scene.link ?? (sceneIndex > 0 ? 'walk' : 'timeskip');
      if (!LINKS.includes(link)) continue;
      if (sceneIndex === 0) {
        if (link === 'walk') errors.push(`${label} 是学期首场景，不能用 walk 衔接（需要过场）`);
        continue;
      }
      if (link === 'timeskip') errors.push(`${label} 的 timeskip 只能出现在学期首场景`);
      const previous = segment.scenes[sceneIndex - 1];
      const sameCity = art.scenes[previous.scene]?.palette === art.scenes[scene.scene]?.palette;
      if ((link === 'train' || link === 'subway') && sameCity) {
        errors.push(`${label} 与上一场景同属一个城市分组，不应使用 ${link} 过场`);
      }
    }
  }

  // 学期内时段起伏：开学清晨、期末周夜晚、毕业季傍晚。
  const requiredTimes: Record<string, string> = {
    school_gate: 'dawn',
    library: 'night',
    exam_hall: 'night',
    auditorium: 'dusk',
  };
  for (const [id, time] of Object.entries(requiredTimes)) {
    const config = art.scenes[id];
    if (config && config.time !== time) errors.push(`场景 ${id} 的默认时段必须为 ${time}，当前 ${config.time ?? '未标注'}`);
  }
  // 9 类专属 NPC 必须落在对应场景，且各自只出现一次。
  const expectedFixedScene: Record<string, string> = {
    canteen_aunt: 'canteen',
    dorm_keeper: 'dorm',
    guard: 'school_gate',
    librarian: 'library',
    clerk: 'convenience_store',
    delivery_rider: 'shopping_street',
    hr_recruiter: 'job_fair',
    exam_proctor: 'exam_hall',
    train_conductor: 'train_station',
  };
  const fixedCounts = new Map<string, number>();
  for (const [sceneId, config] of Object.entries(art.scenes)) {
    for (const fixed of config.npc?.fixed ?? []) {
      fixedCounts.set(fixed.id, (fixedCounts.get(fixed.id) ?? 0) + 1);
      if (expectedFixedScene[fixed.id] && expectedFixedScene[fixed.id] !== sceneId) {
        errors.push(`专属 NPC ${fixed.id} 应位于 ${expectedFixedScene[fixed.id]}，当前在 ${sceneId}`);
      }
    }
  }
  for (const id of FIXED_NPC_IDS) {
    if ((fixedCounts.get(id) ?? 0) === 0) errors.push(`缺少场景专属 NPC：${id}`);
    if ((fixedCounts.get(id) ?? 0) > 1) errors.push(`场景专属 NPC ${id} 重复落位`);
  }

  // 关键行为必须出现在与其语义匹配的场景，而不是只在汇总样本里出现。
  const requiredBehaviors: Record<string, string[]> = {
    playground: ['run'],
    library: ['sit_read'],
    study_room: ['sit_read'],
    canteen: ['queue'],
    job_fair: ['queue'],
    school_gate: ['chat_pair'],
    club_center: ['chat_pair'],
    train_station: ['drag_luggage'],
    hometown: ['drag_luggage'],
    shopping_street: ['bike'],
    teaching_building: ['walk_along'],
  };
  for (const [sceneId, behaviors] of Object.entries(requiredBehaviors)) {
    const configured = art.scenes[sceneId]?.npc?.behaviors ?? [];
    for (const behavior of behaviors) {
      if (!configured.includes(behavior as never)) errors.push(`场景 ${sceneId} 缺少标志性 NPC 行为：${behavior}`);
    }
  }

  const firstYear = timeline.segments.find((segment) => segment.year === 1 && segment.term === 'autumn');
  if (firstYear) {
    const dormIndex = firstYear.scenes.findIndex((scene) => scene.scene === 'dorm');
    const canteenIndex = firstYear.scenes.findIndex((scene) => scene.scene === 'canteen');
    if (dormIndex < 0 || canteenIndex !== dormIndex + 1 || firstYear.scenes[canteenIndex]?.link !== 'walk') {
      errors.push('大一上宿舍后必须紧邻食堂且 link=walk');
    }
  }

  // 名场面：条目本身不能带事件，配置必须存在，时长按基础速度落在 8～15 秒。
  const vistas = art.vistas ?? {};
  const vistaSeconds = new Map<string, number>();
  const vistaScenes = new Map<string, string[]>();
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) {
      if (!scene.vista) continue;
      const label = `名场面 ${scene.vista}（${segment.year}-${segment.term} ${scene.scene}）`;
      if (scene.fixed.length > 0) errors.push(`${label} 不能有固定事件`);
      if ((scene.slots ?? 0) > 0) errors.push(`${label} 不能有随机事件空位`);
      if (scene.speed !== VISTA_SPEED) errors.push(`${label} 的 speed 必须为 ${VISTA_SPEED}`);
      if (scene.zoom !== undefined && scene.zoom !== 1) errors.push(`${label} 的 zoom 必须为 1（拉远由 pullback 视差实现）`);
      if (scene.pullback !== undefined && (scene.pullback < 0 || scene.pullback > 1)) {
        errors.push(`${label} 的 pullback 必须在 0～1`);
      }
      if (!scene.musicCue) errors.push(`${label} 缺少 musicCue`);
      if (scene.vistaKind && scene.vistaKind !== 'walk' && scene.vistaKind !== 'cutscene') {
        errors.push(`${label} 的 vistaKind 非法：${scene.vistaKind}`);
      }
      if (scene.time && !TIMES.includes(scene.time)) errors.push(`${label} 的 time 非法：${scene.time}`);
      const vistaConfig = vistas[scene.vista];
      if (!vistaConfig) {
        errors.push(`${label} 在 sceneArt.vistas 中缺少配置`);
        continue;
      }
      if (!sceneIds.includes(scene.scene)) errors.push(`${label} 引用了不存在的场景 id：${scene.scene}`);
      const baseConfig = art.scenes[scene.scene];
      if (!baseConfig) continue;
      const resolved = resolveSceneArt(baseConfig as SceneArtConfig, { vista: scene.vista, vistas });
      if (!art.palettes[resolved.palette]) errors.push(`${label} 的 palette 不存在：${resolved.palette}`);
      checkAsset(scene.scene, resolved.landmark.key);
      // B31：resolveSceneArt 已经把 ground resolve 成 GroundConfig 对象。
      const rcG = (resolved.ground as any) ?? {};
      if (typeof rcG === 'string') {
        const g2 = GROUND_COMPANION[rcG] ?? { walk: rcG };
        if (g2.walk) checkAsset(scene.scene, g2.walk);
        if (g2.back) checkAsset(scene.scene, g2.back);
        if (g2.front) checkAsset(scene.scene, g2.front);
      } else {
        if (rcG.walk) checkAsset(scene.scene, rcG.walk);
        if (rcG.back) checkAsset(scene.scene, rcG.back);
        if (rcG.front) checkAsset(scene.scene, rcG.front);
      }
      for (const prop of [...resolved.props, ...resolved.foreground]) checkAsset(scene.scene, prop.key);
      checkAmbient(label, resolved.ambient);
      checkMotion(label, resolved as SceneArtConfig, scene.length, segment.year);
      if (resolved.frame !== undefined && resolved.frame !== 'train_window') {
        errors.push(`${label} 的 frame 非法：${String(resolved.frame)}`);
      }
      if (resolved.reflection !== undefined && typeof resolved.reflection !== 'boolean') {
        errors.push(`${label} 的 reflection 必须是布尔值`);
      }
      try {
        buildSceneLayout({ config: resolved, length: scene.length, seed: 20261205, year: segment.year, vista: scene.vista });
      } catch (error) {
        errors.push(`${label} 布局失败：${String(error)}`);
      }
      const speed = WALK_SPEED * (YEAR_SPEED[segment.year] ?? 1) * (scene.speed ?? 1);
      vistaSeconds.set(scene.vista, (vistaSeconds.get(scene.vista) ?? 0) + scene.length / Math.max(1, speed));
      vistaScenes.set(scene.vista, [...(vistaScenes.get(scene.vista) ?? []), scene.scene]);
    }
  }
  if (vistaSeconds.size !== VISTA_COUNT) {
    errors.push(`名场面数量必须为 ${VISTA_COUNT} 个，当前 ${vistaSeconds.size}`);
  }
  for (const [id, seconds] of vistaSeconds) {
    if (seconds < VISTA_MIN_SECONDS - 0.01 || seconds > VISTA_MAX_SECONDS + 0.01) {
      errors.push(`名场面 ${id} 时长 ${seconds.toFixed(1)} 秒，必须在 ${VISTA_MIN_SECONDS}～${VISTA_MAX_SECONDS} 秒`);
    }
    const base = vistas[id]?.base;
    if (base && !(vistaScenes.get(id) ?? []).includes(base)) {
      errors.push(`名场面 ${id} 的 base ${base} 没有对应的时间轴条目`);
    }
  }
  for (const id of Object.keys(vistas)) {
    if (!vistaSeconds.has(id)) errors.push(`sceneArt.vistas 中的 ${id} 没有被时间轴引用`);
  }

  if (manifest) {
    // 先解码所有 page 的 pixels，后续帧像素扫描复用（含"行走带 ≥12px 连续横线"检查）。
    const pagePixels = new Map<string, { w: number; h: number; data: Uint8Array }>();
    for (const page of manifest.pages) {
      if (page.width > SCENERY_ATLAS_PAGE_LIMIT || page.height > SCENERY_ATLAS_PAGE_LIMIT) {
        errors.push(`图集 ${page.key} 超过 2048×2048`);
      }
      const imagePath = new URL(`../public/assets/scenery/${page.image}`, import.meta.url);
      if (!existsSync(imagePath)) {
        errors.push(`图集图片不存在：${page.image}`);
      } else {
        try {
          const png = decodePngFull(readFileSync(imagePath));
          if (png.width !== page.width || png.height !== page.height) {
            errors.push(`图集 ${page.image} 尺寸与 manifest 不一致：${png.width}×${png.height}`);
          }
          if (png.nonTransparent < 100) errors.push(`图集 ${page.image} 几乎全透明，打包可能失败`);
          pagePixels.set(page.key, { w: png.width, h: png.height, data: png.data });
        } catch (error) {
          errors.push(`图集 ${page.image} 无法解码：${String(error)}`);
        }
      }
    }
    for (const [key, frame] of Object.entries(manifest.frames)) {
      if (frame.w <= 0 || frame.h <= 0 || frame.x < 0 || frame.y < 0) errors.push(`帧 ${key} 坐标 / 尺寸非法`);
      const page = manifest.pages.find((item) => item.key === frame.atlas);
      const source = manifest.frames[key];
      if (!page) errors.push(`帧 ${key} 指向不存在的图集 ${frame.atlas}`);
      else if (frame.x + source.w > page.width || frame.y + source.h > page.height) errors.push(`帧 ${key} 超出图集范围`);
      if (key.startsWith('building_') && !key.endsWith('_glow')) {
        const year = Number(frame.group.replace('year', ''));
        const variant = Number(key.match(/_(\d+)$/)?.[1] ?? -1);
        if (frame.group.startsWith('year') && year !== Math.floor(variant / 2) + 1) {
          errors.push(`建筑帧 ${key} 被分到错误的学年组 ${frame.group}`);
        }
        if (!manifest.glow[key]) errors.push(`建筑 ${key} 缺少夜光帧`);
      }
    }
    for (const template of TEMPLATES) {
      const variants = Object.entries(frames).filter(([key, frame]) => key.startsWith(`building_${template}_`) && !key.endsWith('_glow') && frame.hash);
      if (variants.length < 6 || variants.length > 10) errors.push(`模板 ${template} 应有 6～10 个变体，当前 ${variants.length}`);
      const hashes = new Set(variants.map(([, frame]) => frame.hash));
      if (hashes.size !== variants.length) errors.push(`模板 ${template} 存在图像完全相同的变体（哈希重复）`);
    }

    // === C2 增强：行走带贴图 ≥12px 连续横线检查 ===
    // 扫描帧区域内每一行，找"连续同色像素 ≥12 且该颜色在行内占比 < 40%"的情况。
    // 砖块本身（31px 宽 walkBase）是大面积填充，不算"车道线状的短线"；
    // 砖缝 / 分道线（宽度窄、颜色占比低）才会触发。
    const GROUND_WALK_PATTERN = /^ground_walk_|^ground_campus|^ground_city|^ground_old|^ground_station|^ground_grass|^ground_snow|^ground_leaves$/;
    const WALK_MIN_LINE = 12;
    for (const [key, frame] of Object.entries(frames)) {
      if (!GROUND_WALK_PATTERN.test(key)) continue;
      const page = manifest.pages.find((p) => p.key === frame.atlas);
      if (!page) continue;
      const pixels = pagePixels.get(page.key);
      if (!pixels) continue;
      const sx = frame.x;
      const sy = frame.y;
      const sw = frame.w;
      const sh = frame.h;
      let found = false;
      for (let row = 0; row < sh && !found; row++) {
        // 先统计行内各色占比，识别主填充色（占比 ≥40% 的跳过）。
        const rowColorCount = new Map<number, number>();
        for (let col = 0; col < sw; col++) {
          const idx = ((sy + row) * pixels.w + (sx + col)) * 4;
          const a = pixels.data[idx + 3];
          if (a === 0) continue;
          const rgbKey = (pixels.data[idx] << 16) | (pixels.data[idx + 1] << 8) | pixels.data[idx + 2];
          rowColorCount.set(rgbKey, (rowColorCount.get(rgbKey) ?? 0) + 1);
        }
        const dominantColors = new Set<number>();
        for (const [color, count] of rowColorCount) {
          if (count / sw >= 0.4) dominantColors.add(color);
        }
        for (let col = 0; col < sw; ) {
          const idx = ((sy + row) * pixels.w + (sx + col)) * 4;
          const a = pixels.data[idx + 3];
          if (a === 0) { col++; continue; }
          const r = pixels.data[idx]; const g = pixels.data[idx + 1]; const b = pixels.data[idx + 2];
          const rgbKey = (r << 16) | (g << 8) | b;
          if (dominantColors.has(rgbKey)) { col++; continue; } // 主填充色（砖块本身）跳过
          let run = 1;
          while (col + run < sw) {
            const idx2 = ((sy + row) * pixels.w + (sx + col + run)) * 4;
            if (pixels.data[idx2] === r && pixels.data[idx2 + 1] === g && pixels.data[idx2 + 2] === b && pixels.data[idx2 + 3] === a) run++;
            else break;
          }
          if (run >= WALK_MIN_LINE) {
            errors.push(`行走带帧 ${key} 含 ${run}px 连续横向短线（第 ${row + 1} 行，起点 ${col + 1}px），必须 ≤${WALK_MIN_LINE - 1}px`);
            found = true;
            break;
          }
          col += run;
        }
      }
    }
    const logicalPropCount = Object.values(frames).filter((frame) => frame.template === 'prop' && !frame.key.endsWith('_glow')).length;
    if (logicalPropCount < 30) errors.push(`小物件至少 30 个，当前 ${logicalPropCount}`);
    for (const key of [
      'lamp_campus', 'lamp_city', 'lamp_old', 'bench', 'bike', 'bike_shed', 'shared_bike',
      'trash_can', 'fire_hydrant', 'notice_board', 'parcel_locker', 'food_locker',
      'vending_machine', 'power_pole', 'traffic_light', 'bus_sign', 'flowerbed', 'railing',
    ]) {
      if (!frames[key]) errors.push(`缺少首批必需道具：${key}`);
    }
    for (const tree of ['tree_ginkgo', 'tree_plane', 'tree_camphor', 'tree_cherry', 'tree_bare']) {
      if (!manifest.seasonal?.[tree]) errors.push(`缺少树木四季资源：${tree}`);
    }

    // === C3 规则：快速模式场景辨识签名 ===
    const QUICK_SCENE_IDS = new Set([
      'train_station', 'school_gate', 'dorm', 'playground', 'library',
      'hometown', 'teaching_building', 'major_building', 'canteen',
      'office', 'study_room', 'job_fair', 'exam_hall', 'interview_building',
      'auditorium',
    ]);
    for (const id of QUICK_SCENE_IDS) {
      const scene = art.scenes[id];
      if (!scene) continue;
      const lmAt = scene.sceneIdentity?.firstScreenLandmarkAt ?? scene.landmark.at ?? 0.48;
      if (lmAt > 0.15) errors.push(`快速模式场景 ${id} 地标必须前置（at≤0.15），当前 at=${lmAt.toFixed(2)}。加 sceneIdentity.firstScreenLandmarkAt 或 landmark.leadExtend=true`);
      if (!scene.sceneIdentity?.signboard) errors.push(`快速模式场景 ${id} 缺少 sceneIdentity.signboard（招牌文字，TODO(content) 可占位）`);
    }
    for (const key of Object.values(art.scenes).map((config) => config.landmark?.key).filter(Boolean) as string[]) {
      if (!frames[key]) errors.push(`缺少地标 key：${key}`);
    }
    for (const [base, seasons] of Object.entries(manifest.seasonal)) {
      for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
        const key = seasons[season];
        if (!key || !manifest.frames[key]) errors.push(`季节资源 ${base}.${season} 不存在`);
      }
    }
    for (const lamp of ['lamp_campus', 'lamp_city', 'lamp_old']) {
      if (!manifest.glow[lamp]) errors.push(`路灯 ${lamp} 缺少夜间光晕`);
    }
    const common = manifest.pages.filter((page) => page.group === 'common').reduce((sum, page) => sum + page.bytesEstimate, 0);
    for (let year = 1; year <= 4; year++) {
      const total = common + manifest.pages.filter((page) => page.group === `year${year}`).reduce((sum, page) => sum + page.bytesEstimate, 0);
      if (total > SCENERY_ATLAS_MEMORY_LIMIT) errors.push(`year${year} 图集估算内存超过 30MB：${total}`);
    }
  }
  return errors;
}

export function loadArtValidationData(): ArtValidationInput {
  const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
  const sceneIds = read<{ scenes: Array<{ id: string }> }>('../src/data/scenes.json').scenes.map((scene) => scene.id);
  const art = read<SceneArtData>('../src/data/sceneArt.json');
  const manifestPath = new URL('../public/assets/scenery/manifest.json', import.meta.url);
  const manifest = existsSync(manifestPath) ? read<SceneryManifest>('../public/assets/scenery/manifest.json') : null;
  const timeline = read<ArtValidationInput['timeline']>('../src/data/timeline.json');
  return { sceneIds, art, manifest, timeline };
}
