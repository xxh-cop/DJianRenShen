/**
 * F4：行走速度与动画匹配 —— 纯函数集中所有速度计算。
 *
 * 所有 RoadScene / simulation / walkGap / FarewellScene 都必须走这里，
 * 不能再复制粘贴公式，否则改一处漏一处。
 *
 * === T1 侧视帧 v1 参数（2026-12-13）===
 *   WALK_SPEED = 100（正常步行，6.4s 走完一屏 640px）
 *   WALK_MATCH_SPEED = 100（侧视帧 8×12fps，循环位移 66.7px / 0.667s = 100 px/s）
 *   YEAR_SPEED: 1:1.00, 2:1.08, 3:1.12, 4:1.15（封顶 1.15）
 *   quick mul = 1（删除压缩时长倍率，T7 重排时间轴）
 *
 * === 比值区间 ===
 *   大一 full: 100/100 = 1.0（完美匹配）
 *   大四 full: 115/100 = 1.15
 *   大四 medical: 138/100 = 1.38（timeScale 封顶 1.5）
 */

import { WALK_SPEED, YEAR_SPEED, WALK_MATCH_SPEED } from '../config';
import type { GameMode } from './mode';
import { MODE_CONFIG } from './mode';

/**
 * 角色外观可能给的速度乘数（默认 1）。
 * Player.ts appearance 里有 speedMul 字段，传给 RoadScene → 这里消费。
 */
export interface AppearanceSpeed {
  speedMul?: number;
}

/**
 * 计算当前帧/场景的基础行走速度（px/s）。
 * 纯函数 —— 只吃输入、吐数字，不碰 DOM/Phaser。
 *
 * @param year      1~4
 * @param major     专业 id，medicine 特判 ×1.2
 * @param mode      full / quick
 * @param appearance 外观（可能含 speedMul）
 * @param sceneSpeed 场景级放慢/加速（默认 1）
 *
 * @returns 实际速度（px/s）
 */
export function walkSpeedFor(params: {
  year: number;
  major?: string;
  mode: GameMode;
  appearance?: AppearanceSpeed | null;
  sceneSpeed?: number;
}): number {
  const yearMul = YEAR_SPEED[params.year] ?? 1;
  const majorMul = params.major === 'medicine' ? 1.2 : 1;
  const appearanceMul = params.appearance?.speedMul ?? 1;
  const sceneSpeed = params.sceneSpeed ?? 1;
  const modeMul = MODE_CONFIG[params.mode].walkSpeedMul;
  return WALK_SPEED * yearMul * majorMul * appearanceMul * sceneSpeed * modeMul;
}

/**
 * 把实际速度转成 Player 动画 timeScale。
 * timeScale = actual / V_match（默认 320 px/s）
 *
 * 业务含义：
 *   - timeScale = 1.0  → 动画 0.6s/循环 = 地面 192px/0.6s = V_match 完全同步
 *   - timeScale > 1.0  → 动画加速，追上更快的地面（大四）
 *   - timeScale < 1.0  → 动画减速，跟上慢地面（大一起步）
 *
 * 封顶 1.5：超过的直接卡 1.5，避免动画插值扭曲。
 * （医学+大四 quick = 497/320 ≈ 1.55，卡到 1.5）
 */
export function walkTimeScale(actualSpeed: number): number {
  const raw = actualSpeed / WALK_MATCH_SPEED;
  return Math.min(1.5, Math.max(0.5, raw));
}

/**
 * 模拟给定参数组合的实际速度和动画比值。
 * 用于迁移脚本和单元测试 —— 快速把所有场景的新速度/比值算一遍。
 */
export function simulateWalkMatrix(): Array<{
  year: number;
  major: string;
  mode: GameMode;
  speed: number;
  ratio: number;
  timeScale: number;
}> {
  const majors = ['cs', 'medicine'];
  const modes: GameMode[] = ['full', 'quick'];
  const rows: Array<{ year: number; major: string; mode: GameMode; speed: number; ratio: number; timeScale: number }> = [];
  for (const year of [1, 2, 3, 4]) {
    for (const major of majors) {
      for (const mode of modes) {
        const speed = walkSpeedFor({ year, major, mode });
        rows.push({
          year,
          major,
          mode,
          speed,
          ratio: speed / WALK_MATCH_SPEED,
          timeScale: walkTimeScale(speed),
        });
      }
    }
  }
  return rows;
}
