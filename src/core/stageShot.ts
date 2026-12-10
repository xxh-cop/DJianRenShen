import { GAME_WIDTH, PLAYER_SCREEN_X } from '../config';

export const STATION_END_X = Math.round(GAME_WIDTH * 0.7);
export const STATION_RETURN_DURATION = 0.22;

export interface StationProgressInput {
  distance: number;
  sceneStart: number;
  sceneLength: number;
}

/** 站台段进度只由距离决定，与帧率、按键和对话框无关。 */
export function stationProgress({ distance, sceneStart, sceneLength }: StationProgressInput): number {
  if (!Number.isFinite(sceneLength) || sceneLength <= 0) return 1;
  return clamp01((distance - sceneStart) / sceneLength);
}

/** 固定镜头中主角从画面 30% 走到 70%；distance 与事件坐标仍保持原语义。 */
export function stationPlayerX(progress: number): number {
  const t = clamp01(progress);
  return Math.round(PLAYER_SCREEN_X + (STATION_END_X - PLAYER_SCREEN_X) * t);
}

export type PlayerReturnPhase = 'idle' | 'returning' | 'done';

export interface PlayerReturnState {
  active: boolean;
  elapsed: number;
  duration: number;
  fromX: number;
}

export function createPlayerReturn(fromX: number, duration = STATION_RETURN_DURATION): PlayerReturnState {
  return {
    active: true,
    elapsed: 0,
    duration: Math.max(0.001, duration),
    fromX,
  };
}

/** 归位只影响渲染 x；完成时精确落在 PLAYER_SCREEN_X，不修改 distance。 */
export function updatePlayerReturn(
  state: PlayerReturnState | null,
  dt: number,
): { state: PlayerReturnState | null; x: number; finished: boolean } {
  if (!state?.active) return { state: null, x: PLAYER_SCREEN_X, finished: false };
  const elapsed = state.elapsed + Math.max(0, dt);
  const t = clamp01(elapsed / state.duration);
  // smoothstep：起止速度为 0，避免切场景时横向位置突变。
  const eased = t * t * (3 - 2 * t);
  const x = Math.round(state.fromX + (PLAYER_SCREEN_X - state.fromX) * eased);
  if (t >= 1) return { state: null, x: PLAYER_SCREEN_X, finished: true };
  return { state: { ...state, elapsed }, x, finished: false };
}

export interface StationTrackScene {
  scene: string;
  length: number;
}

/**
 * 同一片站内连续的 train_station 段共用一条横向轨道。
 * 进入第一段时就向后算好总长度，避免进入下一段后主角 x 回跳。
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
