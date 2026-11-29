/**
 * 时间轴：把全局行走距离映射到「第几学年 / 哪个学期 / 哪个场景」。
 * 纯逻辑，不依赖 Phaser 与 DOM。
 */
import { check } from './conditions';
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
}

/** 一个学期片段 */
export interface TimelineSegmentData {
  year: number;
  term: Term;
  /** 行走速度倍率，预留 */
  speed: number;
  /** 季节标识，留给背景层 */
  season: string;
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

/** 下一个场景的位置；已经是最后一个时返回 null */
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
