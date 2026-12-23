/**
 * 事件调度：每进入一个场景，生成该场景的事件摆位列表。
 * 随机数全部来自传入的 RNG，同一颗种子得到同样的顺序。
 */
import { check } from './conditions';
import type { RNG } from './rng';
import type { GameEvent, GameState } from './types';
import type { TimelineSceneData } from './timeline';

/** 两个事件之间的最小行走距离；阶段 26 场景缩短后由 360px 等比调整为 270px。 */
export const MIN_EVENT_GAP = 270;

/** 调度结果：at 为该事件在全局距离上的坐标 */
export interface ScheduledEvent {
  at: number;
  eventId: string;
}

interface Entry {
  eventId: string;
  localAt: number;
}

/** 感情态度会调整相遇类事件的权重 */
export function romanceMultiplier(event: GameEvent, state: GameState): number {
  const table = event.romanceWeight;
  if (!table || !state.romance) return 1;
  return table[state.romance] ?? 1;
}

function weightedPick(candidates: GameEvent[], rng: RNG, state: GameState): GameEvent | undefined {
  const usable = candidates.filter(
    (event) => (event.weight ?? 1) * romanceMultiplier(event, state) > 0,
  );
  if (usable.length === 0) return undefined;
  return rng.weighted(
    usable.map((event) => ({
      value: event,
      weight: (event.weight ?? 1) * romanceMultiplier(event, state),
    })),
  );
}

/**
 * 连锁剧情优先取权重最高的事件，而不是纯随机：
 * 主线节点不应该因为一次倒霉的随机数被跳过。
 */
function strongestPick(candidates: GameEvent[], rng: RNG, state: GameState): GameEvent | undefined {
  const usable = candidates.filter(
    (event) => (event.weight ?? 1) * romanceMultiplier(event, state) > 0,
  );
  if (usable.length === 0) return undefined;
  const maxWeight = Math.max(
    ...usable.map((event) => (event.weight ?? 1) * romanceMultiplier(event, state)),
  );
  const best = usable.filter(
    (event) => (event.weight ?? 1) * romanceMultiplier(event, state) === maxWeight,
  );
  return best.length === 1 ? best[0] : rng.pick(best);
}

/** 心动线事件：数据字段 line="crush"，或 id 带 crush_ / crushA_ / crushB_ / crushC_ 前缀（老数据可能缺 line）。 */
function isCrushEvent(event: GameEvent): boolean {
  if ((event as unknown as { line?: string }).line === 'crush') return true;
  const id = event.id ?? '';
  return id.startsWith('crush_') || id.startsWith('crushA_') || id.startsWith('crushB_') || id.startsWith('crushC_');
}

/**
 * 为场景生成事件列表。
 * 会修改 state：消费到期伏笔、记录 once 与最近事件分类。
 */
export function scheduleScene(params: {
  scene: TimelineSceneData;
  /** 场景起始的全局距离 */
  sceneStart: number;
  state: GameState;
  rng: RNG;
  events: GameEvent[];
}): ScheduledEvent[] {
  const { scene, sceneStart, state, rng, events } = params;
  const byId = new Map(events.map((event) => [event.id, event]));
  const used = new Set<string>();
  const fixedEntries: Entry[] = [];

  for (const fixed of scene.fixed) {
    const event = byId.get(fixed.event);
    if (!event) continue;
    // C6-4：fixed 事件也要过 require/when 条件（如 crushPref !== 'off'）
    if (event.when && !scene.allowWhen && !check(event.when, state, rng)) continue;
    if (event.require && !check(event.require, state, rng)) continue;
    // F10 B43：过滤依据从 id 前缀 crush_ 改成数据字段 line，避免漏网（例如将来加非 crush_ 前缀但 line="crush" 的事件）。
    // 同时保留 id 前缀判断：老数据里的心动事件可能没有 line 字段，只看 line 会漏排，
    // 心动线关闭时就会弹出带 {crush} 占位符的事件（无法解析 → 对话框打不开 → 卡死）。
    if (state.crushPref === 'off' && isCrushEvent(event)) continue;
    fixedEntries.push({ eventId: event.id, localAt: fixed.at });
    used.add(event.id);
    if (event.once && !state.seenEvents.includes(event.id)) {
      state.seenEvents.push(event.id);
    }
  }

  const allowedPool = scene.pool ? new Set(scene.pool) : null;
  const allowedRandomPool = scene.randomPool ? new Set(scene.randomPool) : null;
  const isPoolAllowed = (event: GameEvent): boolean => !allowedPool || allowedPool.has(event.id);
  const isRandomAllowed = (event: GameEvent): boolean =>
    !allowedRandomPool || event.type !== 'random' || allowedRandomPool.has(event.id);

  const isEligible = (event: GameEvent, respectCategory: boolean): boolean => {
    if (!isPoolAllowed(event)) return false;
    if (!isRandomAllowed(event)) return false;
    if (used.has(event.id)) return false;
    if (event.once && state.seenEvents.includes(event.id)) return false;
    // C6-4：心动线设置为 off 时跳过所有 crush 事件（crushA_* / crush_* 前缀或 line="crush"）
    if (state.crushPref === 'off' && isCrushEvent(event)) return false;
    // C6-1：场景锁定事件只在匹配场景出现
    if (event.where && !event.where.includes(scene.scene)) return false;
    if (event.when && !scene.allowWhen && !check(event.when, state, rng)) return false;
    if (event.require && !check(event.require, state, rng)) return false;
    if (respectCategory && event.category === state.lastEventCategory) return false;
    return true;
  };

  const chosen: GameEvent[] = [];
  const slots = Math.max(0, scene.slots);

  while (chosen.length < slots) {
    let picked: GameEvent | undefined;

    // 1. 到期的伏笔
    const dueIndex = state.pending.findIndex((pending) => {
      if (pending.year !== state.year || pending.term !== state.term || pending.scene !== scene.scene) return false;
      const event = byId.get(pending.event);
      if (!event || !isPoolAllowed(event)) return false;
      // C6-1：如果事件标了 where 但 pending 场景不匹配，跳过
      if (event.where && !event.where.includes(pending.scene)) return false;
      return true;
    });
    if (dueIndex >= 0) {
      const [due] = state.pending.splice(dueIndex, 1);
      const event = byId.get(due.event);
      if (event && isEligible(event, false)) {
        picked = event;
      }
    }

    // 2. 状态事件（例如心态过低）：trigger 条件必须真的满足
    if (!picked) {
      picked = weightedPick(
        events.filter(
          (event) => event.trigger && check(event.trigger, state, rng) && isEligible(event, true),
        ),
        rng,
        state,
      );
    }

    // 3. 可推进的连锁事件
    if (!picked && state.lastEventId) {
      // 连锁事件允许与上一个事件同类，否则「日常 → 夜宵」这类连招会被过滤掉。
      picked = weightedPick(
        events.filter(
          (event) => event.chainFrom && event.chainFrom === state.lastEventId && isEligible(event, false),
        ),
        rng,
        state,
      );
    }

    // 4. 剧情连锁：前置事件写好标记后进入候选，优先于普通随机池
    if (!picked) {
      picked = strongestPick(
        events.filter(
          (event) => event.type === 'chain' && !event.trigger && !event.chainFrom && isEligible(event, false),
        ),
        rng,
        state,
      );
    }

    // 5. 普通随机池
    if (!picked) {
      picked = weightedPick(
        events.filter(
          (event) =>
            event.type === 'random' && !event.trigger && !event.chainFrom && isEligible(event, true),
        ),
        rng,
        state,
      );
    }

    if (!picked) break;

    chosen.push(picked);
    used.add(picked.id);
    state.lastEventId = picked.id;
    state.lastEventCategory = picked.category;
    if (picked.once && !state.seenEvents.includes(picked.id)) {
      state.seenEvents.push(picked.id);
    }
  }

  // 随机事件先按均分摆放，再做最小间隔修正。
  const randomEntries: Entry[] = chosen.map((event, index) => ({
    eventId: event.id,
    localAt: Math.round((scene.length * (index + 1)) / (chosen.length + 1)),
  }));

  const entries = [...fixedEntries, ...randomEntries].sort(
    (a, b) => a.localAt - b.localAt || a.eventId.localeCompare(b.eventId),
  );

  const maxAt = Math.max(0, scene.length - 1);

  // 从前往后拉开间隔
  for (let i = 1; i < entries.length; i++) {
    const minAt = entries[i - 1].localAt + MIN_EVENT_GAP;
    if (entries[i].localAt < minAt) {
      entries[i].localAt = minAt;
    }
  }

  // 超出场景末尾时，从后往前回收
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].localAt > maxAt) {
      entries[i].localAt = maxAt;
    }
    if (i > 0 && entries[i].localAt - entries[i - 1].localAt < MIN_EVENT_GAP) {
      entries[i - 1].localAt = Math.max(0, entries[i].localAt - MIN_EVENT_GAP);
    }
  }

  return entries.map((entry) => ({
    at: sceneStart + entry.localAt,
    eventId: entry.eventId,
  }));
}
