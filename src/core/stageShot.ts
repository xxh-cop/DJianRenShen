import { GAME_WIDTH, PLAYER_SCREEN_X } from '../config';

/**
 * F5：站台固定镜头统一规则。
 *
 * === 核心改变 ===
 * 站台段主角屏幕移动范围 = 448 - 192 = 256px（固定）。
 * 主角在站台段的屏幕速度 = 正常行走速度 V（不再被轨道长度稀释）。
 * 轨道长度（timeline.length）按 `256 × 安全系数` 设置（不再几百上千）。
 *
 * === 旧公式 vs 新公式 ===
 * 旧：progress = (distance - start) / sceneLength → playerX = lerp(192, 448, progress)
 *     问题：轨道越长，屏幕速度越慢（大四毕业夜 1871px → 只有 14% 的 V）
 * 新：playerDistance = distance - start → playerX = 192 + min(256, playerDistance)
 *     轨道长度语义改为"主角在站台上能走的 distance 范围"，不再影响速度映射。
 *
 * === 与事件 marker 的关系 ===
 * marker.at 仍按 distance 语义，固定镜头段里 marker 的屏幕坐标：
 *   markerScreenX = PLAYER_SCREEN_X + (marker.at - stationStart)
 * （因为世界不滚动，distance 推进多少主角就向右走多少，marker 跟着主角在同一坐标系）
 */

export const STATION_END_X = Math.round(GAME_WIDTH * 0.7);    // 448
export const STATION_PLAYER_RANGE = STATION_END_X - PLAYER_SCREEN_X; // 256

/** playerReturn 动态时长：让 playerX 返回速度 ≈ distance 推进速度 → 相对地面零位移 */
export function stationReturnDuration(walkSpeedPxPerSec: number): number {
  return Math.max(0.45, Math.min(1.0, STATION_PLAYER_RANGE / Math.max(1, walkSpeedPxPerSec)));
}

export interface StationProgressInput {
  /** 全局 distance 推进量相对于站台起点的偏移 */
  playerDistance: number;
}

/**
 * 站台段直接根据 playerDistance（distance - stationStart）返回主角屏幕 x。
 * playerDistance 超过 STATION_PLAYER_RANGE 后 playerX 锁定在 STATION_END_X。
 */
export function stationPlayerX(playerDistance: number): number {
  const clamped = Math.max(0, Math.min(STATION_PLAYER_RANGE, playerDistance));
  return Math.round(PLAYER_SCREEN_X + clamped);
}

/** 判断 playerDistance 是否"走完"了站台（主角到达或超过 STATION_END_X） */
export function stationArrived(playerDistance: number): boolean {
  return playerDistance >= STATION_PLAYER_RANGE;
}

export type PlayerReturnPhase = 'idle' | 'returning' | 'done';

export interface PlayerReturnState {
  active: boolean;
  elapsed: number;
  duration: number;
  fromX: number;
}

/**
 * B24：创建 playerReturn，duration 动态匹配当前 walkSpeed。
 * 让 playerX 返回速度 ≈ distance 推进速度（相对地面零位移）。
 */
export function createPlayerReturn(fromX: number, walkSpeedPxPerSec?: number): PlayerReturnState {
  const duration = walkSpeedPxPerSec !== undefined
    ? stationReturnDuration(walkSpeedPxPerSec)
    : 0.7;
  return {
    active: true,
    elapsed: 0,
    duration,
    fromX,
  };
}

/** 归位只影响渲染 x；distance 在外部继续以正常速度推进。 */
export function updatePlayerReturn(
  state: PlayerReturnState | null,
  dt: number,
): { state: PlayerReturnState | null; x: number; finished: boolean } {
  if (!state?.active) return { state: null, x: PLAYER_SCREEN_X, finished: false };
  const elapsed = state.elapsed + Math.max(0, dt);
  const t = clamp01(elapsed / state.duration);
  const eased = t * t * (3 - 2 * t);
  const x = Math.round(state.fromX + (PLAYER_SCREEN_X - state.fromX) * eased);
  if (t >= 1) return { state: null, x: PLAYER_SCREEN_X, finished: true };
  return { state: { ...state, elapsed }, x, finished: false };
}

/**
 * B25：固定镜头段中事件 marker 的屏幕坐标。
 * 世界不滚动 → marker 跟主角在同一坐标系：
 *   markerScreenX = PLAYER_SCREEN_X + (marker.at - stationStart)
 */
export function stationMarkerScreenX(markerAt: number, stationStart: number): number {
  return PLAYER_SCREEN_X + (markerAt - stationStart);
}

export interface StationTrackScene {
  scene: string;
  length: number;
}

/**
 * 同一片站内连续的 train_station 段共用一条横向轨道。
 * 每段 length 至少要能让主角走完 STATION_PLAYER_RANGE（256px）+ 事件间隔 padding。
 */
export function stationTrackRange(
  scenes: readonly StationTrackScene[],
  currentIndex: number,
): { firstIndex: number; lastIndex: number; length: number } {
  const current = scenes[currentIndex];
  if (!current || current.scene !== 'train_station') {
    return { firstIndex: currentIndex, lastIndex: currentIndex, length: 0 };
  }
  let firstIndex = currentIndex;
  let lastIndex = currentIndex;
  while (firstIndex > 0 && scenes[firstIndex - 1]?.scene === 'train_station') firstIndex -= 1;
  while (lastIndex + 1 < scenes.length && scenes[lastIndex + 1]?.scene === 'train_station') lastIndex += 1;
  let length = 0;
  for (let i = firstIndex; i <= lastIndex; i++) length += Math.max(0, scenes[i]?.length ?? 0);
  return { firstIndex, lastIndex, length: Math.max(1, length) };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
