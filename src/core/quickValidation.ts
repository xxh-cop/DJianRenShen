/**
 * 快速时间轴静态校验：引用、槽位与连锁事件前置可达性。
 * 纯逻辑，validate 脚本与负例测试共用。
 */
import { apply } from './effects';
import { check } from './conditions';
import { resolveAtTrigger } from './eventSwap';
import { createBaseState, cloneState, applyModifier } from './state';
import type { TimelineData, TimelineSceneData } from './timeline';
import type { Condition, Effect, GameEvent, GameState } from './types';
import type { RNG } from './rng';
import opportunitiesData from '../data/opportunities.json';

interface OpportunityLite {
  id: string;
  stage: { year: number | number[]; term: string | string[] };
  scene: string;
  paths?: string[];
  requires?: Condition;
  unlocks?: string[];
  effects?: Effect;
}

const defaultOpportunities = ((opportunitiesData as unknown as { opportunities?: OpportunityLite[] }).opportunities ?? []);

export interface QuickValidationOptions {
  sceneIds: ReadonlySet<string>;
  events: readonly GameEvent[];
  /** 至少应出现的关键固定 / 池事件 */
  requiredEventIds?: readonly string[];
  /** 所有合法专业 / 性格初始加成；省略时只检查基础状态。 */
  initialModifiers?: readonly { attrs?: Partial<GameState['attrs']>; money?: number; flags?: string[] }[];
  /** 快速模式机会（默认读 opportunities.json）；可达性枚举会把「拿 / 不拿」都算进去 */
  opportunities?: readonly OpportunityLite[];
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
/** 每个场景保留的世界上限，避免快速时间轴加长后枚举爆炸（只影响极端分支，不影响正常可达性） */
const MAX_WORLDS = 1200;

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

function matchOpportunityStage(o: OpportunityLite, year: number, term: string): boolean {
  const years = Array.isArray(o.stage.year) ? o.stage.year : [o.stage.year];
  const terms = Array.isArray(o.stage.term) ? o.stage.term : [o.stage.term];
  return years.includes(year) && terms.includes(term);
}

/** 枚举「拿 / 不拿」机会后的世界（只保留目标条件关心的字段，避免状态爆炸） */
function branchOpportunities(
  states: GameState[],
  year: number,
  term: string,
  sceneId: string,
  opportunities: readonly OpportunityLite[],
  keys: RelevantKeys,
): GameState[] {
  const opps = opportunities.filter((o) => {
    if (o.scene !== sceneId || !matchOpportunityStage(o, year, term)) return false;
    // 只枚举会影响目标条件的「拿 / 不拿」，其余机会对可达性没有影响
    if (keys.flags.has(o.id)) return true;
    if ((o.unlocks ?? []).some((flag) => keys.flags.has(flag))) return true;
    const eff = o.effects;
    if (!eff) return false;
    if (eff.path !== undefined && keys.path) return true;
    if (eff.attrs && Object.keys(eff.attrs).some((k) => keys.attrs.has(k))) return true;
    if (eff.rel && Object.keys(eff.rel).some((k) => keys.rels.has(k))) return true;
    if (eff.counter && Object.keys(eff.counter).some((k) => keys.counters.has(k))) return true;
    if (eff.flag && eff.flag.some((f) => keys.flags.has(f))) return true;
    return false;
  });
  if (opps.length === 0) return states;
  let current = states;
  for (const o of opps) {
    const next: GameState[] = [];
    const seen = new Set<string>();
    const add = (state: GameState): void => {
      const key = projection(state, keys);
      if (!seen.has(key)) {
        seen.add(key);
        next.push(state);
      }
    };
    for (const state of current) {
      const pathOk = !o.paths || o.paths.length === 0 || !state.path || o.paths.includes(state.path);
      const reqOk = !o.requires || check(o.requires, state, alwaysPossibleRng);
      // 先放「拿」，保证到达上限时关键机会分支不会被整批裁掉
      if (pathOk && reqOk) {
        const taken = cloneState(state);
        if (o.effects) apply(o.effects, taken);
        for (const flag of [`opt_${o.id}_taken`, `opt_${o.id}_done`, o.id, ...(o.unlocks ?? [])]) {
          if (!taken.flags.includes(flag)) taken.flags.push(flag);
        }
        add(taken);
      }
      // 不拿
      add(cloneState(state));
    }
    current = next;
  }
  return current;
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
  opportunities: readonly OpportunityLite[],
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
        if (nextWorlds.length >= MAX_WORLDS) return;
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
        for (const st of [world]) {
          st.year = segment.year;
          st.term = segment.term;
          st.sceneId = scene.scene;
        }
        let current: GameState[] = branchOpportunities(
          [world], segment.year, segment.term, scene.scene, opportunities, keys,
        );
        for (const fixed of fixedToProcess) {
          const rawEvent = eventById.get(fixed.event);
          if (!rawEvent) continue;
          const branched: GameState[] = [];
          for (const state of current) {
            const event = resolveAtTrigger(rawEvent, state, eventById);
            // 与 scheduler 一致：固定事件也要过 when / require；不满足时事件跳过，世界继续
            const skipped = Boolean(
              (event.when && !scene.allowWhen && !check(event.when, state, alwaysPossibleRng)) ||
              (event.require && !check(event.require, state, alwaysPossibleRng)),
            );
            if (skipped) {
              branched.push(state);
              continue;
            }
            for (const option of event.options) {
              const copy = cloneState(state);
              copy.year = segment.year;
              copy.term = segment.term;
              copy.sceneId = scene.scene;
              if (!copy.seenEvents.includes(event.id)) copy.seenEvents.push(event.id);
              apply(option.effect ?? {}, copy);
              branched.push(copy);
              if (branched.length >= MAX_WORLDS) break;
            }
            if (branched.length >= MAX_WORLDS) break;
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
            const rawEvent = eventById.get(poolId);
            if (!rawEvent) continue;
            const event = resolveAtTrigger(rawEvent, state, eventById);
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
              if (nextWorlds.length >= MAX_WORLDS) break;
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
    const resolvedTarget = targetEvent ? resolveAtTrigger(targetEvent, world, eventById) : undefined;
    if (resolvedTarget?.when && !target.scene.allowWhen && !check(resolvedTarget.when, world, alwaysPossibleRng)) continue;
    if (resolvedTarget?.require && !check(resolvedTarget.require, world, alwaysPossibleRng)) continue;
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
  const opportunities = options.opportunities ?? defaultOpportunities;
  for (const event of options.events) {
    const hasNeeds = event.needs !== undefined;
    const hasElse = typeof event.elseEvent === 'string' && event.elseEvent.length > 0;
    if (hasNeeds !== hasElse) {
      errors.push(`事件 ${event.id} 的 needs 和 elseEvent 必须成对出现`);
    }
    if (hasElse && !eventById.has(event.elseEvent!)) {
      errors.push(`事件 ${event.id} 的 elseEvent 不存在：${event.elseEvent}`);
    }
  }
  // 只收集真正出现在快速时间轴里的事件条件，避免无关事件把投影键撑爆（世界数爆炸）
  const usedEventIds = new Set<string>();
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) {
      for (const fixed of scene.fixed) usedEventIds.add(fixed.event);
      for (const poolEvent of scene.pool ?? []) usedEventIds.add(poolEvent);
    }
  }
  // elseEvent 也是会被真正触发的事件，同样纳入 usedEventIds
  let addedElseEvent = true;
  while (addedElseEvent) {
    addedElseEvent = false;
    for (const id of [...usedEventIds]) {
      const elseEventId = eventById.get(id)?.elseEvent;
      if (elseEventId && !usedEventIds.has(elseEventId)) {
        usedEventIds.add(elseEventId);
        addedElseEvent = true;
      }
    }
  }
  const usedEvents = options.events.filter((event) => usedEventIds.has(event.id));
  const keysCache = new Map<string, RelevantKeys>();
  const keysSize = (k: RelevantKeys): number =>
    k.flags.size + k.events.size + k.attrs.size + k.rels.size + k.counters.size + Number(k.path) + Number(k.romance) + Number(k.idealType);
  const effectTouches = (effect: Effect | undefined, k: RelevantKeys): boolean => {
    if (!effect) return false;
    if (effect.path !== undefined && k.path) return true;
    if (effect.attrs && Object.keys(effect.attrs).some((key) => k.attrs.has(key))) return true;
    if (effect.rel && Object.keys(effect.rel).some((key) => k.rels.has(key))) return true;
    if (effect.counter && Object.keys(effect.counter).some((key) => k.counters.has(key))) return true;
    if (effect.flag && effect.flag.some((flag) => k.flags.has(flag))) return true;
    return false;
  };
  /** 只保留与目标事件有依赖关系的键：目标条件 + 场景路线条件 + 生产者前置的闭包 */
  const keysFor = (eventId: string): RelevantKeys => {
    const cached = keysCache.get(eventId);
    if (cached) return cached;
    const keys: RelevantKeys = {
      flags: new Set(), events: new Set(), attrs: new Set(), rels: new Set(), counters: new Set(),
      path: false, romance: false, idealType: false, money: false, major: false, trait: false, gender: false,
    };
    for (const segment of timeline.segments) {
      for (const scene of segment.scenes) {
        if (scene.when) collectKeys(scene.when, keys);
      }
    }
    const targetEvent = eventById.get(eventId);
    if (targetEvent) {
      collectKeys(targetEvent.require, keys);
      collectKeys(targetEvent.when, keys);
      collectKeys(targetEvent.needs, keys);
    }
    let changed = true;
    while (changed) {
      changed = false;
      const before = keysSize(keys);
      for (const e of usedEvents) {
        if ((e.options ?? []).some((opt) => effectTouches(opt.effect, keys))) {
          collectKeys(e.require, keys);
          collectKeys(e.when, keys);
          collectKeys(e.needs, keys);
        }
      }
      for (const o of opportunities) {
        if ((o.unlocks ?? []).some((flag) => keys.flags.has(flag)) || (o.id && keys.flags.has(o.id))) {
          collectKeys(o.requires, keys);
        }
      }
      if (keysSize(keys) !== before) changed = true;
    }
    keysCache.set(eventId, keys);
    return keys;
  };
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

    const result = reachable(timeline, occurrence, eventById, keysFor(event.id), options.initialModifiers, opportunities);
    if (isRecovery) {
      // 同一回收槽根据玩家愿望五选一；逐条要求可达会错误地要求所有互斥路线同时成立。
      const alternatives = (occurrence.scene.pool ?? [])
        .filter((id) => recoveryPool.has(id))
        .map((id) => {
          const altOccurrence: Occurrence = { ...occurrence, eventId: id };
          return { id, ...reachable(timeline, altOccurrence, eventById, keysFor(id), options.initialModifiers, opportunities) };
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
