/**
 * C8-2：快速模式节奏分析 —— 纯函数
 * 统计时间轴上每两个相邻"需要阅读的文字"之间的纯行走秒数。
 * 用于找出快速模式路线上"两次阅读间隔 < 4 秒"的位置。
 *
 * 输入 timeline 只含 fixed events（剧情里有明确事件 id 的）；
 * 随机 slots 因为事件内容不确定，不计入统计。
 */
import { WALK_SPEED, YEAR_SPEED } from '../config';
import type { GameMode } from './mode';
import { MODE_CONFIG } from './mode';
import type { TimelineData } from './timeline';

export interface WalkGap {
  /** 场景 id（gap 所在 scene） */
  scene: string;
  /** gap 起点在场景内的局部距离（px） */
  startLocal: number;
  /** gap 终点在场景内的局部距离（px） */
  endLocal: number;
  /** gap 像素距离 */
  gapPixels: number;
  /** gap 秒数（已折算速度） */
  gapSeconds: number;
  year: number;
  term: string;
}

export interface WalkGapAnalysis {
  gaps: WalkGap[];
  /** min / max / avg（秒） */
  minGap: number;
  maxGap: number;
  avgGap: number;
  medianGap: number;
  /** 事件总数（含场景起点和终点） */
  eventPoints: number;
  /** 低于阈值 4s 的 gap */
  belowThreshold: WalkGap[];
  thresholdSeconds: number;
}

/**
 * 从 timeline 算所有相邻"阅读点"之间的纯行走秒数。
 * reading points = 场景起点 + 每个 fixed event at + 场景终点（= length）
 */
export function computeWalkGaps(
  timeline: TimelineData,
  gameMode: GameMode = 'quick',
  options: {
    /** 阈值秒数，低于此值算"节奏太密" */
    thresholdSeconds?: number;
    /** 医学专业走路慢一些（+20% 时长） */
    isMedicine?: boolean;
  } = {},
): WalkGapAnalysis {
  const threshold = options.thresholdSeconds ?? 4;
  const modeConfig = MODE_CONFIG[gameMode];
  const majorMul = options.isMedicine ? 1.2 : 1;

  const gaps: WalkGap[] = [];

  for (const segment of timeline.segments) {
    const year = segment.year;
    const term = segment.term;
    const yearSpeed = YEAR_SPEED[year] ?? 1;

    for (const scene of segment.scenes) {
      // 收集阅读点局部距离：0（scene 起点）+ 每个 fixed event at + scene.length（scene 终点）
      const points = new Set<number>([0, scene.length]);
      if (scene.fixed) {
        for (const fix of scene.fixed) {
          if (typeof fix.at === 'number' && fix.at >= 0 && fix.at <= scene.length) {
            points.add(fix.at);
          }
        }
      }
      const sorted = [...points].sort((a, b) => a - b);

      // 速度（和 simulate.ts / RoadScene 保持一致的链路）
      const speed = WALK_SPEED * yearSpeed * majorMul * (scene.speed ?? 1) * modeConfig.walkSpeedMul;

      for (let i = 0; i < sorted.length - 1; i++) {
        const startLocal = sorted[i];
        const endLocal = sorted[i + 1];
        const gapPixels = endLocal - startLocal;
        const gapSeconds = gapPixels / Math.max(1, speed);
        if (gapSeconds <= 0) continue;
        gaps.push({
          scene: scene.scene,
          startLocal,
          endLocal,
          gapPixels,
          gapSeconds,
          year,
          term,
        });
      }
    }
  }

  // 场景之间的 gap：上一场景的终点 → 下一场景的起点
  // 场景间 transition 秒数是 RoadScene 里的 transitionSeconds，不是纯行走 —— 这里忽略
  // 需求是"纯行走秒数"，只统计场景内的

  const secondsSorted = gaps.map((g) => g.gapSeconds).sort((a, b) => a - b);
  const sum = secondsSorted.reduce((a, b) => a + b, 0);
  const belowThreshold = gaps.filter((g) => g.gapSeconds < threshold);

  return {
    gaps,
    minGap: secondsSorted[0] ?? 0,
    maxGap: secondsSorted[secondsSorted.length - 1] ?? 0,
    avgGap: secondsSorted.length > 0 ? sum / secondsSorted.length : 0,
    medianGap: secondsSorted.length > 0
      ? secondsSorted[Math.floor(secondsSorted.length / 2)]
      : 0,
    eventPoints: gaps.length + 1,
    belowThreshold,
    thresholdSeconds: threshold,
  };
}
