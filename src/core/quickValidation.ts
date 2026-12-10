/**
 * 快速时间轴静态校验：引用、槽位与连锁事件前置可达性。
 * 纯逻辑，validate 脚本与负例测试共用。
 */
import { apply } from './effects';
import { check } from './conditions';
import { createBaseState, cloneState, applyModifier } from './state';
import type { TimelineData, TimelineSceneData } from './timeline';
import type { Condition, GameEvent, GameState } from './types';
import type { RNG } from './rng';

export interface QuickValidationOptions {
  sceneIds: ReadonlySet<string>;
  events: readonly GameEvent[];
  /** 至少应出现的关键固定 / 池事件 */
  requiredEventIds?: readonly string[];
  /** 所有合法专业 / 性格初始加成；省略时只检查基础状态。 */
  initialModifiers?: readonly { attrs?: Partial<GameState['attrs']>; money?: number; flags?: string[] }[];
}

interface Occurrence {
  segmentIndex: number;
  sceneIndex: number;
  scene: TimelineSceneData;
  year: number;
  term: string;
  eventId: string;
  fromPool: boolean;
}

const alwaysPossibleRng = { next: () => 0 } as RNG;

interface RelevantKeys {
  flags: Set<string>;
  events: Set<string>;
  attrs: Set<string>;
  rels: Set<string>;
  counters: Set<string>;
  path: boolean;
  romance: boolean;
  idealType: boolean;
  money: boolean;
  major: boolean;
  trait: boolean;
  gender: boolean;
}

function collectKeys(condition: Condition | undefined, keys: RelevantKeys): void {
  if (!condition || typeof condition !== 'object') return;
  const record = condition as Record<string, unknown>;
  if (typeof record.flag === 'string') keys.flags.add(record.flag);
  if (typeof record.event === 'string') keys.events.add(record.event);
  if (typeof record.attr === 'string') keys.attrs.add(record.attr);
  if (typeof record.rel === 'string') keys.rels.add(record.rel);
  if (typeof record.counter === 'string') keys.counters.add(record.counter);
  for (const scalar of ['path', 'romance', 'idealType', 'money', 'major', 'trait', 'gender'] as const) {
    if (scalar in record) keys[scalar] = true;
  }
  if (Array.isArray(record.all)) for (const child of record.all) collectKeys(child as Condition, keys);
  if (Array.isArray(record.any)) for (const child of record.any) collectKeys(child as Condition, keys);
  if (record.not) collectKeys(record.not as Condition, keys);
}

/**
 * 只保留快速时间轴实际会判定的条件：场景分支、精选池事件、时间轴上事件的 when/require。
 * 完整事件池里与本局无关的数值不进入投影，避免组合爆炸。
 */
function collectRelevantKeys(events: readonly GameEvent[], timeline: TimelineData): RelevantKeys {
  const keys: RelevantKeys = {
    flags: new Set(), events: new Set(), attrs: new Set(), rels: new Set(), counters: new Set(),
    path: false, romance: false, idealType: false, money: false,
    major: false, trait: false, gender: false,
  };
  const eventById = new Map(events.map((event) => [event.id, event]));
  const usedEventIds = new Set<string>();
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) {
      collectKeys(scene.when, keys);
      for (const fixed of scene.fixed) usedEventIds.add(fixed.event);
      for (const id of scene.pool ?? []) usedEventIds.add(id);
    }
  }
  for (const id of usedEventIds) {
    const event = eventById.get(id);
    if (!event) continue;
    collectKeys(event.when, keys);
    collectKeys(event.require, keys);
    if (event.trigger) collectKeys(event.trigger, keys);
  }
  return keys;
}

function projection(state: GameState, keys: RelevantKeys): string {
  return JSON.stringify({
    path: keys.path ? state.path : undefined,
    romance: keys.romance ? state.romance : undefined,
    idealType: keys.idealType ? state.idealType : undefined,
    money: keys.money ? state.money : undefined,
    major: keys.major ? state.major : undefined,
    trait: keys.trait ? state.trait : undefined,
    gender: keys.gender ? state.gender : undefined,
    flags: [...state.flags].filter((flag) => keys.flags.has(flag)).sort(),
    seen: [...state.seenEvents].filter((id) => keys.events.has(id)).sort(),
    attrs: Object.fromEntries([...keys.attrs].sort().map((key) => [key, state.attrs[key as keyof typeof state.attrs] ?? 0])),
    rel: Object.fromEntries([...keys.rels].sort().map((key) => [key, state.rel[key] ?? 0])),
    counters: Object.fromEntries([...keys.counters].sort().map((key) => [key, state.counters[key] ?? 0])),
  });
}

function initialStates(modifiers: QuickValidationOptions['initialModifiers']): GameState[] {
  const majors: GameState['major'][] = ['computer', 'finance', 'medicine', 'art'];
  return majors.flatMap((major) => {
    const variants = modifiers && modifiers.length > 0 ? modifiers : [{}];
    return variants.map((modifier) => {
      const state = createBaseState(major, '', 'male', '快速校验', 20261129);
      state.mode = 'quick';
      applyModifier(state, { attrs: modifier.attrs, money: modifier.money });
      for (const flag of modifier.flags ?? []) {
        if (!state.flags.includes(flag)) state.flags.push(flag);
      }
      return state;
    });
  });
}

/**
 * 对目标事件之前的选择做保守枚举：
 * - 固定事件的每个选项都可能发生；
 * - 池事件允许不出现，也枚举它的每个选项；
 * - 只保留目标条件关心的字段，避免状态爆炸。
 * 返回至少一个可满足场景 / when / require 的状态。
 */
function reachable(
  timeline: TimelineData,
  target: Occurrence,
  eventById: Map<string, GameEvent>,
  keys: RelevantKeys,
  modifiers: QuickValidationOptions['initialModifiers'],
): { sceneReachable: boolean; eventReachable: boolean } {
  const targetEvent = eventById.get(target.eventId);
  let worlds: GameState[] = initialStates(modifiers);

  for (let segmentIndex = 0; segmentIndex <= target.segmentIndex; segmentIndex++) {
    const segment = timeline.segments[segmentIndex];
    for (let sceneIndex = 0; sceneIndex < segment.scenes.length; sceneIndex++) {
      if (segmentIndex === target.segmentIndex && sceneIndex > target.sceneIndex) break;
      const scene = segment.scenes[sceneIndex];
      const isTargetScene = segmentIndex === target.segmentIndex && sceneIndex === target.sceneIndex;

      const nextWorlds: GameState[] = [];
      const seen = new Set<string>();
      const add = (state: GameState): void => {
        state.year = segment.year;
        state.term = segment.term;
        state.sceneId = scene.scene;
        const key = projection(state, keys);
        if (!seen.has(key)) {
          seen.add(key);
          nextWorlds.push(state);
        }
      };

      for (const world of worlds) {
        if (scene.when && !check(scene.when, world, alwaysPossibleRng)) {
          // 分支场景对当前路线不存在：保留这个世界，继续检查同段的另一个分支。
          if (!(isTargetScene && target.scene === scene)) add(world);
          continue;
        }

        // 固定事件必然触发；按时间轴顺序把每个选项继续分支。
        const targetFixedIndex = isTargetScene && !target.fromPool
          ? scene.fixed.findIndex((fixed) => fixed.event === target.eventId)
          : -1;
        const fixedToProcess = targetFixedIndex >= 0
          ? scene.fixed.slice(0, targetFixedIndex)
          : scene.fixed;
        let current: GameState[] = [world];
        for (const fixed of fixedToProcess) {
          const event = eventById.get(fixed.event);
          if (!event) continue;
          const branched: GameState[] = [];
          for (const state of current) {
            for (const option of event.options) {
              const copy = cloneState(state);
              if (!copy.seenEvents.includes(event.id)) copy.seenEvents.push(event.id);
              apply(option.effect ?? {}, copy);
              branched.push(copy);
            }
          }
          current = branched;
        }

        if (isTargetScene) {
          // 目标是池事件时，同场景固定事件均已结算；目标本身尚未选择。
          for (const state of current) add(state);
          continue;
        }

        for (const state of current) {
          state.year = segment.year;
          state.term = segment.term;
          state.sceneId = scene.scene;
          // 池事件可以不出现：保留不触发的世界。
          add(state);
          if ((scene.slots ?? 0) === 0) continue;
          for (const poolId of scene.pool ?? []) {
            const event = eventById.get(poolId);
            if (!event) continue;
            if (event.when && !scene.allowWhen && !check(event.when, state, alwaysPossibleRng)) continue;
            if (event.require && !check(event.require, state, alwaysPossibleRng)) continue;
            for (const option of event.options) {
              const copy = cloneState(state);
              copy.year = segment.year;
              copy.term = segment.term;
              copy.sceneId = scene.scene;
              if (!copy.seenEvents.includes(event.id)) copy.seenEvents.push(event.id);
              apply(option.effect ?? {}, copy);
              add(copy);
            }
          }
        }
      }
      worlds = nextWorlds;
      if (worlds.length === 0) return { sceneReachable: false, eventReachable: false };
    }
  }

  let sceneReachable = false;
  let eventReachable = false;
  for (const world of worlds) {
    world.year = target.year;
    world.term = target.term as GameState['term'];
    world.sceneId = target.scene.scene;
    if (target.scene.when && !check(target.scene.when, world, alwaysPossibleRng)) continue;
    sceneReachable = true;
    if (targetEvent?.when && !target.scene.allowWhen && !check(targetEvent.when, world, alwaysPossibleRng)) continue;
    if (targetEvent?.require && !check(targetEvent.require, world, alwaysPossibleRng)) continue;
    eventReachable = true;
    break;
  }
  return { sceneReachable, eventReachable };
}

export function validateQuickTimeline(
  timeline: TimelineData,
  options: QuickValidationOptions,
): string[] {
  const errors: string[] = [];
  const eventById = new Map(options.events.map((event) => [event.id, event]));
  const relevantKeys = collectRelevantKeys(options.events, timeline);
  const fixedIds = new Set<string>();
  const poolIds = new Set<string>();
  const occurrences: Occurrence[] = [];

  for (const [segmentIndex, segment] of timeline.segments.entries()) {
    for (const [sceneIndex, scene] of segment.scenes.entries()) {
      const label = `快速 ${segment.year}-${segment.term} #${sceneIndex + 1} ${scene.scene}`;
      if (!options.sceneIds.has(scene.scene)) errors.push(`${label} 引用了不存在的场景`);
      for (const fixed of scene.fixed) {
        fixedIds.add(fixed.event);
        if (!eventById.has(fixed.event)) errors.push(`${label} 的固定事件不存在：${fixed.event}`);
        if (fixed.at < 0 || fixed.at >= scene.length) errors.push(`${label} 的固定事件 ${fixed.event} 超出场景长度`);
        const fixedEv = eventById.get(fixed.event);
        // C6-1：固定事件 where 必须与场景匹配
        if (fixedEv?.where && !fixedEv.where.includes(scene.scene)) {
          errors.push(`${label} 的固定事件 ${fixed.event} 标 where=[${fixedEv.where.join(',')}] 与场景不匹配`);
        }
        occurrences.push({ segmentIndex, sceneIndex, scene, year: segment.year, term: segment.term, eventId: fixed.event, fromPool: false });
      }
      for (const id of scene.pool ?? []) {
        poolIds.add(id);
        if (!eventById.has(id)) errors.push(`${label} 的精选池事件不存在：${id}`);
        const poolEv = eventById.get(id);
        // C6-1：精选池事件 where 必须与场景匹配
        if (poolEv?.where && !poolEv.where.includes(scene.scene)) {
          errors.push(`${label} 的精选池事件 ${id} 标 where=[${poolEv.where.join(',')}] 与场景不匹配`);
        }
        occurrences.push({ segmentIndex, sceneIndex, scene, year: segment.year, term: segment.term, eventId: id, fromPool: true });
      }
      if ((scene.slots ?? 0) > 0 && (scene.pool?.length ?? 0) === 0) {
        errors.push(`${label} 有随机空位但没有显式 pool，可能插入完整事件池`);
      }
      if (segmentIndex > 0 && !scene.link) errors.push(`${label} 缺少显式 link`);
    }
  }

  for (const id of options.requiredEventIds ?? []) {
    if (!fixedIds.has(id) && !poolIds.has(id)) errors.push(`快速模式缺少关键事件：${id}`);
  }

  // 只检查连锁事件；固定事件在调度器中不会被 when / require 过滤，
  // 但仍检查其 require，避免精选编排把剧情放在错误前置之前。
  const recoveryPool = new Set([
    'sticky_recover_swim', 'sticky_recover_music', 'sticky_recover_scholarship',
    'sticky_recover_none', 'sticky_recover_missed',
  ]);
  const checkedRecoveryScenes = new Set<string>();
  for (const occurrence of occurrences) {
    const event = eventById.get(occurrence.eventId);
    if (!event || event.type !== 'chain') continue;
    const isRecovery = recoveryPool.has(event.id);
    const recoveryKey = `${occurrence.segmentIndex}:${occurrence.sceneIndex}`;
    if (isRecovery && checkedRecoveryScenes.has(recoveryKey)) continue;

    const result = reachable(timeline, occurrence, eventById, relevantKeys, options.initialModifiers);
    if (isRecovery) {
      // 同一回收槽根据玩家愿望五选一；逐条要求可达会错误地要求所有互斥路线同时成立。
      const alternatives = (occurrence.scene.pool ?? [])
        .filter((id) => recoveryPool.has(id))
        .map((id) => {
          const altOccurrence: Occurrence = { ...occurrence, eventId: id };
          return { id, ...reachable(timeline, altOccurrence, eventById, relevantKeys, options.initialModifiers) };
        });
      checkedRecoveryScenes.add(recoveryKey);
      if (!alternatives.some((item) => item.sceneReachable && item.eventReachable)) {
        errors.push(`快速便利贴回收槽没有任何可达分支：${occurrence.year}-${occurrence.term} ${occurrence.scene.scene}`);
      }
      continue;
    }

    if (!result.sceneReachable) {
      errors.push(`快速连锁事件 ${event.id} 所在场景条件没有可行路线：${occurrence.year}-${occurrence.term} ${occurrence.scene.scene}`);
    } else if (!result.eventReachable) {
      errors.push(`快速连锁事件 ${event.id} 的 when/require 无法由此前精选选择满足（${occurrence.year}-${occurrence.term} ${occurrence.scene.scene}）`);
    }
  }

  return errors;
}
