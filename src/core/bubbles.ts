/**
 * 路人气泡 / 主角内心 OS 的选词逻辑。
 * 纯函数，可在 Node 中运行；选词用 core/rng 保证同种子可复现。
 * seen 集合用于「一局里尽量不重复」：用尽后清空，允许再次出现。
 */
import type { BubbleData, GameState } from './types';
import type { RNG } from './rng';

/** 心态分档：低 < 35，中 35~64，高 >= 65 */
export function moodTier(mood: number): 'low' | 'mid' | 'high' {
  if (mood < 35) return 'low';
  if (mood < 65) return 'mid';
  return 'high';
}

/** 道心破碎：心态极低（<20）或心碎标记 → 气泡切换 emo 版 */
export function isEmo(state: GameState): boolean {
  return state.attrs.mood < 20 || state.flags.includes('heartbroken');
}

function groupMatchesSceneYear(
  group: { scenes?: string[]; years?: number[] },
  state: GameState,
): boolean {
  if (group.scenes && !group.scenes.includes(state.sceneId)) return false;
  if (group.years && !group.years.includes(state.year)) return false;
  return true;
}

function pickFrom(
  lines: string[],
  rng: RNG,
  seen: Set<string>,
): string | null {
  let candidates = lines.filter((l) => !seen.has(l));
  if (candidates.length === 0) {
    // 本局该类气泡已用完：清空去重，允许再次出现
    seen.clear();
    candidates = lines;
  }
  if (candidates.length === 0) return null;
  const line = candidates[rng.int(0, candidates.length - 1)];
  seen.add(line);
  return line;
}

/** 选一句路人气泡：按当前场景 / 学年 / emo 状态过滤 */
export function pickPasserby(
  state: GameState,
  rng: RNG,
  data: BubbleData,
  seen: Set<string>,
): string | null {
  const emo = isEmo(state);
  // 1) 精确匹配：场景 + 学年 + emo
  let pool = data.passersby
    .filter((g) => !!g.emo === emo && groupMatchesSceneYear(g, state))
    .flatMap((g) => g.lines);

  // 2) emo 但当前场景没有 emo 分组：退而求其次，用任意 emo 分组
  if (pool.length === 0 && emo) {
    pool = data.passersby.filter((g) => g.emo).flatMap((g) => g.lines);
  }

  // 3) 仍无：退回当前场景的普通分组
  if (pool.length === 0) {
    pool = data.passersby
      .filter((g) => !g.emo && groupMatchesSceneYear(g, state))
      .flatMap((g) => g.lines);
  }

  // 4) 最后兜底：全部普通气泡
  if (pool.length === 0) {
    pool = data.passersby.filter((g) => !g.emo).flatMap((g) => g.lines);
  }

  return pickFrom(pool, rng, seen);
}

/** 选一句主角内心 OS：按当前心态分档 */
export function pickInner(
  state: GameState,
  rng: RNG,
  data: BubbleData,
  seen: Set<string>,
): string | null {
  const tier = moodTier(state.attrs.mood);
  const group = data.inner.find((g) => g.tier === tier);
  if (!group) return null;
  return pickFrom(group.lines, rng, seen);
}
