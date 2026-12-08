/**
 * 共享事件池与伏笔测试：npm run test:content
 * 覆盖 35 个共享事件、3 个伏笔兑现、防坑标记与随机多样性。
 */
import { readFileSync } from 'node:fs';
import { check } from '../src/core/conditions';
import { apply } from '../src/core/effects';
import { RNG } from '../src/core/rng';
import { scheduleScene } from '../src/core/scheduler';
import { createBaseState } from '../src/core/state';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent, GameState } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const timeline = load<TimelineData>('../src/data/timeline.json');
const requiredEvents = load<{ events: GameEvent[] }>('../src/data/events/required.json').events;
const testEvents = load<{ events: GameEvent[] }>('../src/data/events/test.json').events;
const campusEvents = load<{ events: GameEvent[] }>('../src/data/events/campus.json').events;
const cityEvents = load<{ events: GameEvent[] }>('../src/data/events/city.json').events;
const payoffEvents = load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events;
const crushEvents = load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events;
const extraEvents = load<{ events: GameEvent[] }>('../src/data/chains/extra_chains.json').events;
const seniorEvents = load<{ events: GameEvent[] }>('../src/data/chains/senior.json').events;
const events = [...requiredEvents, ...testEvents, ...campusEvents, ...cityEvents, ...payoffEvents, ...crushEvents];
const byId = new Map([...events, ...extraEvents, ...seniorEvents].map((event) => [event.id, event]));
const cityIds = new Set(cityEvents.map((event) => event.id));
const CATEGORIES = ['学习', '社交', '生活', '搞笑', '防坑', '求职'];

function baseState(seed = 2024): GameState {
  const state = createBaseState('computer', '', 'male', '测试', seed);
  state.path = 'job';
  state.year = 1;
  state.term = 'autumn';
  return state;
}

function choose(state: GameState, eventId: string, optionId: string) {
  const event = byId.get(eventId);
  if (!event) throw new Error(`事件不存在：${eventId}`);
  const option = event.options.find((item) => item.id === optionId);
  if (!option) throw new Error(`选项不存在：${eventId}.${optionId}`);
  return apply(option.effect ?? {}, state);
}

function sceneAt(state: GameState, year: number, term: string, sceneId: string) {
  const resolved = resolveTimeline(timeline, state);
  const segment = resolved.segments.find((item) => item.year === year && item.term === term);
  const scene = segment?.scenes.find((item) => item.scene === sceneId);
  if (!scene) throw new Error(`找不到场景：${year}-${term} ${sceneId}`);
  return scene;
}

console.log('\n=== 事件数量与来源 ===');
{
  assert(campusEvents.length >= 15, `校内事件精简后 ≥15 个（当前 ${campusEvents.length}）`);
  assert(cityEvents.length >= 10, `校外事件精简后 ≥10 个（当前 ${cityEvents.length}）`);

  let missingSource = 0;
  let badCategory = 0;
  for (const event of [...campusEvents, ...cityEvents]) {
    if (!event.source || event.source.trim().length === 0) missingSource += 1;
    if (!CATEGORIES.includes(event.category)) badCategory += 1;
  }
  assert(missingSource === 0, '每个共享事件都有 source 或「原创」');
  assert(badCategory === 0, '共享事件分类都在六类之内');
}

console.log('\n=== 防坑事件 ===');
{
  const scamCases = [
    { id: 'city_fake_parttime', pay: 'pay', refuse: 'refuse', payFlag: 'scam_parttime', spotFlag: 'spot_parttime' },
    { id: 'city_zero_interest', pay: 'click', refuse: 'calculate', payFlag: 'scam_loan', spotFlag: 'spot_loan' },
    { id: 'city_black_agency', pay: 'deposit', refuse: 'check', payFlag: 'scam_rent', spotFlag: 'spot_rent' },
  ];

  for (const item of scamCases) {
    const event = byId.get(item.id);
    assert(Boolean(event), `${item.id} 存在`);
    assert(Boolean(event?.key?.replay), `${item.id} 带有建议卡复盘信息`);

    const scammed = baseState();
    choose(scammed, item.id, item.pay);
    assert(
      scammed.flags.includes('scammed') && scammed.flags.includes(item.payFlag),
      `${item.id} 被骗时写入 scammed / ${item.payFlag}`,
    );

    const spotted = baseState();
    choose(spotted, item.id, item.refuse);
    assert(
      spotted.flags.includes('spot_scam') && spotted.flags.includes(item.spotFlag),
      `${item.id} 识破时写入 spot_scam / ${item.spotFlag}`,
    );
  }
}

console.log('\n=== 学长内推奖励 ===');
{
  const state = baseState();
  state.money = 20;
  const expBefore = state.attrs.exp;
  choose(state, 'senior_internal_refer', 'apply');
  assert(state.money === 20, '马上投只推进内推，不凭空发放 1000 元');
  assert(state.flags.includes('senior_referral'), '马上投仍写入 senior_referral');
  assert(state.attrs.exp === expBefore + 3, '马上投仍保留经历 +3');
}

console.log('\n=== 三个伏笔在之后兑现 ===');
{
  const checkPayoff = (params: {
    sourceId: string;
    optionId: string;
    payoffId: string;
    year: number;
    term: string;
    scene: string;
    payoffOption: string;
    expectFlag: string;
  }) => {
    const state = baseState();
    choose(state, params.sourceId, params.optionId);
    const pending = state.pending.find((item) => item.event === params.payoffId);
    assert(Boolean(pending), `${params.sourceId} 写入伏笔 ${params.payoffId}`);
    assert(
      pending?.year === params.year && pending?.term === params.term && pending?.scene === params.scene,
      `伏笔目标为 ${params.year}-${params.term} ${params.scene}`,
    );

    state.year = params.year;
    state.term = params.term as GameState['term'];
    state.sceneId = params.scene;
    const scene = sceneAt(state, params.year, params.term, params.scene);
    const scheduled = scheduleScene({
      scene,
      sceneStart: 0,
      state,
      rng: new RNG(77),
      events,
    });
    assert(
      scheduled.some((item) => item.eventId === params.payoffId),
      `${params.payoffId} 在目标场景被优先插入`,
    );

    choose(state, params.payoffId, params.payoffOption);
    assert(state.flags.includes(params.expectFlag), `兑现后写入 ${params.expectFlag}`);
  };

  checkPayoff({
    sourceId: 'campus_early_class',
    optionId: 'ask',
    payoffId: 'payoff_rollcall_caught',
    year: 1,
    term: 'spring',
    scene: 'teaching_building',
    payoffOption: 'keep',
    expectFlag: 'rollcall_caught',
  });

  checkPayoff({
    sourceId: 'campus_lend_roommate',
    optionId: 'lend',
    payoffId: 'payoff_loan_followup',
    year: 2,
    term: 'autumn',
    scene: 'convenience_store',
    payoffOption: 'ask',
    expectFlag: 'loan_repaid',
  });

  checkPayoff({
    sourceId: 'campus_help_freshman',
    optionId: 'help',
    payoffId: 'payoff_freshman_referral',
    year: 4,
    term: 'autumn',
    scene: 'dorm',
    payoffOption: 'send',
    expectFlag: 'referred',
  });
}

console.log('\n=== 每个共享事件都有可出现的场景 ===');
{
  const scenes: { year: number; term: string; scene: string; slots: number }[] = [];
  for (const segment of timeline.segments) {
    for (const scene of segment.scenes) {
      scenes.push({
        year: segment.year,
        term: segment.term,
        scene: scene.scene,
        slots: scene.slots ?? 0,
      });
    }
  }

  let unreachable = 0;
  for (const event of [...campusEvents, ...cityEvents]) {
    const state = baseState();
    const reachable = scenes.some((item) => {
      if (item.slots < 1) return false;
      state.year = item.year;
      state.term = item.term as GameState['term'];
      state.sceneId = item.scene;
      return (!event.when || check(event.when, state)) && (!event.require || check(event.require, state));
    });
    if (!reachable) {
      console.error(`    ${event.id} 没有带空位的匹配场景`);
      unreachable += 1;
    }
  }
  assert(unreachable === 0, `${campusEvents.length + cityEvents.length} 个共享事件都能在带空位的时间轴场景中出现`);
}

console.log('\n=== 随机三局：事件不同、每年都有校外事件 ===');
{
  const run = (seed: number) => {
    const state = baseState(seed);
    const resolved = resolveTimeline(timeline, state);
    const rng = new RNG(seed);
    const randomIds = new Set<string>();
    const cityByYear = new Map<number, number>();
    const scheduledIds = new Set<string>();

    for (const segment of resolved.segments) {
      for (const scene of segment.scenes) {
        state.year = segment.year;
        state.term = segment.term;
        state.sceneId = scene.scene;
        const scheduled = scheduleScene({ scene, sceneStart: 0, state, rng, events });
        for (const item of scheduled) {
          const event = byId.get(item.eventId);
          if (!event) continue;
          scheduledIds.add(event.id);

          if (event.type === 'random' || event.type === 'chain') {
            randomIds.add(event.id);
            if (cityIds.has(event.id)) {
              cityByYear.set(segment.year, (cityByYear.get(segment.year) ?? 0) + 1);
            }
          }

          // 跳过卧谈，避免心动线占用随机空位；其余事件走第一个选项推进
          if (event.id === 'crush_talk') continue;
          const option = event.options[0];
          apply(option.effect ?? {}, state);
        }
      }
    }

    return { randomIds, cityByYear, scheduledIds, state };
  };

  const runs = [run(101), run(202), run(303)];
  const signatures = new Set(runs.map((item) => [...item.randomIds].sort().join('|')));
  assert(signatures.size > 1, '三局遇到的随机事件不完全相同');

  for (let index = 0; index < runs.length; index++) {
    for (let year = 1; year <= 4; year++) {
      assert(
        (runs[index].cityByYear.get(year) ?? 0) > 0,
        `第 ${index + 1} 局第 ${year} 学年至少遇到 1 个校外事件`,
      );
    }
  }

  const allRandom = new Set(runs.flatMap((item) => [...item.randomIds]));
  assert(allRandom.size >= 20, `精简后三局合计遇到 ${allRandom.size} 个不同随机事件`);
}

console.log('\n=== 猫线 / 爸妈线：计数门槛与场景可达性 ===');
{
  const allStoryEvents = [...events, ...extraEvents];
  // 只保留目标链，避免其他随机事件占用空位或改变计数器，隔离验证门槛。
  const isolatedEvents = allStoryEvents.filter((event) =>
    event.id.startsWith('cat_') || event.id.startsWith('parents_'),
  );

  // 逐段走完时间轴；遇到目标事件时选择指定选项，验证真实调度而非直接改计数器。
  const walkTo = (targetIds: Set<string>, choiceByEvent: Record<string, string>) => {
    const state = baseState();
    state.path = 'job';
    const seen: string[] = [];
    const resolved = resolveTimeline(timeline, state);

    for (const segment of resolved.segments) {
      for (const scene of segment.scenes) {
        state.year = segment.year;
        state.term = segment.term as GameState['term'];
        state.sceneId = scene.scene;
        const scheduled = scheduleScene({ scene, sceneStart: 0, state, rng: new RNG(77), events: isolatedEvents });
        for (const item of scheduled) {
          const event = byId.get(item.eventId);
          if (!event || !targetIds.has(event.id)) continue;
          seen.push(event.id);
          const optionId = choiceByEvent[event.id] ?? event.options[0].id;
          choose(state, event.id, optionId);
        }
      }
    }
    return { state, seen };
  };

  const catTargets = new Set([
    'cat_feed_first', 'cat_feed_2', 'cat_feed_3', 'cat_feed_4', 'cat_feed_5',
    'cat_follow', 'cat_cry', 'cat_snack',
  ]);
  const catChoices: Record<string, string> = {
    cat_feed_first: 'feed', cat_feed_2: 'feed', cat_feed_3: 'feed', cat_feed_4: 'feed', cat_feed_5: 'feed',
    cat_follow: 'walk', cat_cry: 'wait', cat_snack: 'buy',
  };
  const fed = walkTo(catTargets, catChoices);
  assert(fed.state.counters.feedCat >= 5, `持续喂食可累计至少 5 次（当前 ${fed.state.counters.feedCat}）`);
  assert(fed.seen.includes('cat_follow'), '喂满 5 次后橘猫跟随事件可真实触发');
  assert(fed.state.flags.includes('cat_friend'), '跟随之后写入 cat_friend');
  assert(fed.seen.includes('cat_snack'), '橘猫后续可达毕业前最后一根事件');

  const ignored = walkTo(new Set(['cat_feed_first', 'cat_follow']), { cat_feed_first: 'ignore' });
  assert(!ignored.seen.includes('cat_follow'), '第一次忽略喂猫不会解锁跟随事件');

  const parentTargets = new Set([
    'parents_call_first', 'parents_call_2', 'parents_call_3',
    'parents_conflict_open', 'parents_conflict_default',
  ]);
  const answered = walkTo(parentTargets, {
    parents_call_first: 'answer',
    parents_call_2: 'answer',
    parents_call_3: 'answer',
    parents_conflict_open: 'communicate',
  });
  assert(answered.state.counters.parentsCall === 3, `三次认真通话累计 3 次（当前 ${answered.state.counters.parentsCall}）`);
  assert(answered.seen.includes('parents_conflict_open'), '通话 3 次后解锁开放版分歧');
  assert(answered.state.flags.includes('parents_understood'), '好好沟通写入 parents_understood');

  const hungUp = walkTo(parentTargets, {
    parents_call_first: 'hangup',
    parents_call_2: 'perfunctory',
    parents_call_3: 'hangup',
    parents_conflict_default: 'communicate',
  });
  assert(hungUp.state.counters.parentsCall === 0, '挂断 / 敷衍不增加有效沟通次数');
  assert(hungUp.seen.includes('parents_conflict_default'), '通话不足时进入普通版分歧');
  assert(!hungUp.seen.includes('parents_conflict_open'), '通话不足不会解锁开放版分歧');
}

if (failures === 0) {
  console.log('\n🎉 共享事件池测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
