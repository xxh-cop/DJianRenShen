/**
 * 时间轴：把全局行走距离映射到「第几学年 / 哪个学期 / 哪个场景」。
 * 纯逻辑，不依赖 Phaser 与 DOM。
 */
import { check } from './conditions';
import type { SceneryTime, SceneryWeather } from './sceneryTypes';
import type { Condition, GameState, Term } from './types';

/** 时间轴里的一个场景 */
export interface TimelineSceneData {
  /** 场景 id，对应 data/scenes.json */
  scene: string;
  /** 场景长度（像素），即这一段要走多远 */
  length: number;
  /** 固定事件：at 是场景内局部距离 */
  fixed: { at: number; event: string }[];
  /** 随机事件空位数 */
  slots: number;
  /** 出现条件：例如只在某个 path 下进入这个场景 */
  when?: Condition;
  /** 从上一场景进入本场景的方式；缺省由同学期 / 跨学期推导 */
  link?: 'walk' | 'train' | 'subway' | 'timeskip';
  /** 连续衔接的过渡距离（300～600px），仅 walk 使用 */
  transitionLength?: number;
  /** 名场面 id；同 id 的多个条目合成一个名场面（如毕业夜的礼堂外 + 站台） */
  vista?: string;
  /** 名场面形态：walk 正常行走，cutscene 自动前进且不显示主角 */
  vistaKind?: 'walk' | 'cutscene';
  /** 场景级行走速度倍率，默认 1；名场面用 0.8 */
  speed?: number;
  /** 保留字段：相机缩放，恒为 1（整数倍放大下非整数 zoom 会让像素列宽不均） */
  zoom?: number;
  /** 0～1：视差拉远强度，由渲染层换算成视差系数变化 */
  pullback?: number;
  /** 音乐提示，预留给阶段 25 */
  musicCue?: string;
  /** 快速模式：本场景随机 / 伏笔事件只允许这些 id；缺省沿用完整事件池。 */
  pool?: string[];
  /** 完整模式：只限制普通 random 事件；连锁 / 伏笔 / 固定事件不受影响。空数组表示不刷普通随机。 */
  randomPool?: string[];
  /** 快速精选：覆盖事件原 when 的学年 / 学期 / 场景条件；require 仍照常检查。 */
  allowWhen?: boolean;
  /** 场景级时段覆盖 */
  time?: SceneryTime;
  /** 场景级天气覆盖 */
  weather?: SceneryWeather;
  /** 场景级季节覆盖（盖过这一学期的季节） */
  season?: string;
  /** 路上风景 id（data/views 的 ROAD_VIEWS.kind） */
  view?: string;
}

/** 名场面里的一个时间轴条目 */
export interface VistaEntry {
  segmentIndex: number;
  sceneIndex: number;
  year: number;
  scene: TimelineSceneData;
}

/** 同一个名场面 id 的所有条目 */
export interface VistaGroup {
  id: string;
  entries: VistaEntry[];
}

/** 一个学期片段 */
export interface TimelineSegmentData {
  year: number;
  term: Term;
  /** 行走速度倍率，预留 */
  speed: number;
  /** 季节标识，映射到春夏秋冬 */
  season: string;
  /** 可选：该学期的场景时段；sceneArt.time 优先级更高 */
  time?: SceneryTime;
  scenes: TimelineSceneData[];
}

export interface TimelineData {
  segments: TimelineSegmentData[];
}

/** 某个距离所处的位置 */
export interface TimelinePosition {
  segmentIndex: number;
  sceneIndex: number;
  scene: TimelineSceneData;
  year: number;
  term: Term;
  /** 场景起始的全局距离 */
  start: number;
  /** 场景结束的全局距离 */
  end: number;
  /** 场景内的局部距离 */
  local: number;
  /** 是否已经走完整条时间轴 */
  finished: boolean;
}

/**
 * 按当前状态过滤分支场景（例如大三按 path 走写字楼或考研自习室）。
 * 过滤后为空的学期片段会被整体去掉。
 */
export function resolveTimeline(timeline: TimelineData, state: GameState): TimelineData {
  const segments: TimelineSegmentData[] = [];
  for (const segment of timeline.segments) {
    const scenes = segment.scenes.filter((scene) => !scene.when || check(scene.when, state));
    if (scenes.length > 0) {
      segments.push({ ...segment, scenes });
    }
  }
  return { segments };
}

/** 整条时间轴的总长度 */
export function totalDistance(timeline: TimelineData): number {
  let total = 0;
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) {
      total += scene.length;
    }
  }
  return total;
}

/** 某个场景的全局起始距离 */
export function sceneStart(
  timeline: TimelineData,
  segmentIndex: number,
  sceneIndex: number,
): number {
  let start = 0;
  for (let s = 0; s < timeline.segments.length; s++) {
    const segment = timeline.segments[s];
    for (let i = 0; i < segment.scenes.length; i++) {
      if (s === segmentIndex && i === sceneIndex) return start;
      start += segment.scenes[i].length;
    }
  }
  return start;
}

/** 根据距离定位当前场景；超出总长度时返回最后一个场景并标记 finished */
export function locate(timeline: TimelineData, distance: number): TimelinePosition {
  const total = totalDistance(timeline);
  let cursor = 0;
  let last: TimelinePosition | null = null;

  for (let s = 0; s < timeline.segments.length; s++) {
    const segment = timeline.segments[s];
    for (let i = 0; i < segment.scenes.length; i++) {
      const scene = segment.scenes[i];
      const end = cursor + scene.length;
      const position: TimelinePosition = {
        segmentIndex: s,
        sceneIndex: i,
        scene,
        year: segment.year,
        term: segment.term,
        start: cursor,
        end,
        local: Math.max(0, Math.min(distance - cursor, scene.length)),
        finished: distance >= total,
      };
      last = position;
      if (distance < end) return position;
      cursor = end;
    }
  }

  if (!last) {
    throw new Error('时间轴为空');
  }
  return last;
}

/** 进入目标场景的衔接方式；旧时间轴缺省为同学期步行、跨学期时间跳跃。 */
export function sceneLink(
  timeline: TimelineData,
  segmentIndex: number,
  sceneIndex: number,
): 'walk' | 'train' | 'subway' | 'timeskip' {
  const target = timeline.segments[segmentIndex]?.scenes[sceneIndex];
  if (target?.link) return target.link;
  if (sceneIndex > 0) return 'walk';
  return 'timeskip';
}

export function nextSceneRef(
  timeline: TimelineData,
  segmentIndex: number,
  sceneIndex: number,
): { segmentIndex: number; sceneIndex: number } | null {
  const segment = timeline.segments[segmentIndex];
  if (!segment) return null;
  if (sceneIndex + 1 < segment.scenes.length) {
    return { segmentIndex, sceneIndex: sceneIndex + 1 };
  }
  if (segmentIndex + 1 < timeline.segments.length) {
    return { segmentIndex: segmentIndex + 1, sceneIndex: 0 };
  }
  return null;
}

/** 按名场面 id 汇总条目；同 id 的多个条目按时间轴顺序排列。 */
export function vistaGroups(timeline: TimelineData): VistaGroup[] {
  const groups = new Map<string, VistaGroup>();
  for (const [segmentIndex, segment] of timeline.segments.entries()) {
    for (const [sceneIndex, scene] of segment.scenes.entries()) {
      if (!scene.vista) continue;
      const group = groups.get(scene.vista) ?? { id: scene.vista, entries: [] };
      group.entries.push({ segmentIndex, sceneIndex, year: segment.year, scene });
      groups.set(scene.vista, group);
    }
  }
  return [...groups.values()];
}

/**
 * 按场景 id 查找时间轴条目时优先取非名场面条目：
 * 名场面条目没有事件与空位，伏笔 / 校验不能落到它身上。
 */
export function findSceneEntry(
  timeline: TimelineData,
  segmentIndex: number,
  sceneId: string,
): TimelineSceneData | undefined {
  const scenes = timeline.segments[segmentIndex]?.scenes ?? [];
  return scenes.find((scene) => scene.scene === sceneId && !scene.vista)
    ?? scenes.find((scene) => scene.scene === sceneId);
}
