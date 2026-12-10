/**
 * core 层最小测试。
 * 运行：npm run test:core（用 tsx 在 Node 中直接跑，不经过浏览器 / Phaser）。
 */
import { RNG } from '../src/core/rng';
import { createState, serializeState, deserializeState, cloneState, ATTR_MAX, ATTR_MIN } from '../src/core/state';
import { SAVE_VERSION } from '../src/game/save';
import { check } from '../src/core/conditions';
import { apply } from '../src/core/effects';
import type { Condition, Effect, GameState } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) {
    console.log(`  ✓ ${message}`);
  } else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

function section(title: string): void {
  console.log(`\n=== ${title} ===`);
}

/* -------------------- 1. 随机数可复现 -------------------- */
section('RNG 同种子序列一致');
{
  const a = new RNG(20240101);
  const b = new RNG(20240101);
  let same = true;
  for (let i = 0; i < 20; i++) {
    if (a.next() !== b.next()) {
      same = false;
      break;
    }
  }
  assert(same, 'next() 序列完全相同');
  assert(
    new RNG(7).int(1, 100) === new RNG(7).int(1, 100),
    'int(min,max) 结果一致',
  );
  assert(
    new RNG(7).pick(['a', 'b', 'c']) === new RNG(7).pick(['a', 'b', 'c']),
    'pick 结果一致',
  );
  const w = [
    { value: 'job', weight: 5 },
    { value: 'study', weight: 3 },
    { value: 'civil', weight: 2 },
  ];
  assert(
    new RNG(9).weighted(w) === new RNG(9).weighted(w),
    'weighted 结果一致',
  );
}

/* -------------------- 2. 状态初始化 -------------------- */
section('createState 初始化');
{
  const state = createState('computer', 'diligent', 'male', '小明', 42);
  assert(state.major === 'computer', 'major 正确');
  assert(state.year === 1 && state.term === 'autumn', '初始学年学期正确');
  assert(state.path === '' && state.romance === '', 'path / romance 初始为空');
  assert(state.flags.length > 0, '开局签已写入 flag');
  let allInRange = true;
  for (const v of Object.values(state.attrs)) {
    if (v < ATTR_MIN || v > ATTR_MAX) allInRange = false;
  }
  assert(allInRange, '所有属性在 0～100 之间');
  console.log('初始状态摘要：', JSON.stringify({ attrs: state.attrs, money: state.money, flags: state.flags }));
}

/* -------------------- 3. 属性截断 -------------------- */
section('属性截断到 0～100');
{
  const state = createState('computer', '', '', '', 1);
  state.attrs.social = 99;
  const changes = apply({ attrs: { social: 5 } }, state);
  assert(state.attrs.social === 100, '加到 104 后被截断为 100');
  assert(changes.length === 1 && changes[0].delta === 1, '变化量按截断后实际值计算（+1）');

  state.attrs.mood = 2;
  const changes2 = apply({ attrs: { mood: -10 } }, state);
  assert(state.attrs.mood === 0, '减到 -8 后被截断为 0');
  assert(changes2[0].delta === -2, '变化量按截断后实际值计算（-2）');
}

/* -------------------- 4. 条件判断 -------------------- */
section('conditions');
{
  const state: GameState = createState('computer', 'diligent', '', '', 1);
  state.flags.push('met_senior');
  state.attrs.social = 45;

  const andTrue: Condition = { all: [{ flag: 'met_senior' }, { attr: 'social', gte: 40 }] };
  assert(check(andTrue, state) === true, 'all: 两个条件都满足');

  const andFalse: Condition = { all: [{ flag: 'met_senior' }, { attr: 'study', gte: 999 }] };
  assert(check(andFalse, state) === false, 'all: 一个不满足则 false');

  const anyTrue: Condition = { any: [{ flag: 'nope' }, { attr: 'social', gte: 40 }] };
  assert(check(anyTrue, state) === true, 'any: 任一满足');

  const notCond: Condition = { not: { flag: 'met_senior' } };
  assert(check(notCond, state) === false, 'not: 取反');

  const majorCond: Condition = { major: 'computer' };
  assert(check(majorCond, state) === true, 'major 条件');

  state.sceneId = 'dorm';
  // 同一个对象里写多个条件键时按「且」处理
  assert(check({ year: 1, term: 'autumn' }, state) === true, '多键条件同时满足');
  assert(check({ year: [1, 2], term: 'autumn' }, state) === true, '数组年份条件');
  assert(check({ year: [3] }, state) === false, '数组年份不含当前年则 false');
  assert(check({ scene: ['dorm', 'canteen'] }, state) === true, '数组场景 id 匹配');
  assert(check({ scene: 'canteen' }, state) === false, '场景 id 不匹配返回 false');
  assert(check({ year: 1, scene: 'canteen' }, state) === false, '多键中一个不满足则 false');

  const rng = new RNG(1);
  const chanceOne: Condition = { chance: 1 };
  assert(check(chanceOne, state, rng) === true, 'chance=1 必为 true');
  const chanceZero: Condition = { chance: 0 };
  assert(check(chanceZero, state, rng) === false, 'chance=0 必为 false');
}

/* -------------------- 5. 效果执行 -------------------- */
section('effects 执行与变化列表');
{
  const state = createState('computer', '', '', '', 1);
  const before = cloneState(state);

  const effect: Effect = {
    attrs: { social: 5, study: -2 },
    money: -1,
    rel: { lin: 10 },
    flag: ['met_senior'],
    counter: { stayUp: 1 },
    schedule: { event: 'senior_referral', year: 3, term: 'spring', scene: 'office' },
  };

  const changes = apply(effect, state);
  console.log('变化列表：', JSON.stringify(changes, null, 2));

  assert(state.attrs.social === before.attrs.social + 5, 'social +5');
  assert(state.attrs.study === before.attrs.study - 2, 'study -2');
  assert(state.money === before.money - 1, 'money -1');
  assert(state.rel.lin === 10, 'lin 关系 +10');
  assert(state.flags.includes('met_senior'), 'flag met_senior 已设置');
  assert(state.counters.stayUp === 1, 'counter stayUp = 1');
  assert(
    state.pending.some((p) => p.event === 'senior_referral' && p.year === 3),
    'schedule 写入 pending 队列',
  );

  // 变化列表里包含 social +5 / study -2
  const socialDelta = changes.find((c) => c.key === 'social')?.delta;
  assert(socialDelta === 5, '变化列表返回 social +5');

  // path / romance / title
  apply({ path: 'job', romance: 'active', title: '卷王' }, state);
  assert(state.path === 'job' && state.romance === 'active', 'path / romance 已设置');
  assert(state.titles.includes('卷王'), 'title 已记录');

  // clearFlag
  apply({ clearFlag: ['met_senior'] }, state);
  assert(!state.flags.includes('met_senior'), 'clearFlag 已清除');
}

/* -------------------- 6. 序列化往返 -------------------- */
section('序列化 / 反序列化');
{
  const state = createState('medicine', 'lucky', 'female', '小红', 88);
  state.distance = 1234;
  state.path = 'study';
  const json = serializeState(state);
  const restored = deserializeState(json);
  assert(serializeState(restored) === json, '反序列化后内容一致');
  assert(restored.distance === 1234, 'distance 保留');
  assert(restored.path === 'study', 'path 保留');
  assert(SAVE_VERSION === 8, '场景内容阶段插入名场面条目 + 机会路牌后存档版本为 8（旧场景索引作废）');
  const migrated = deserializeState(json);
  assert(typeof migrated.counters.exercise === 'number' && typeof migrated.counters.talk === 'number', '反序列化会补齐 exercise / talk 等新计数');

  // 模拟缺少阶段 20 新字段的 v5 存档：不提升版本，也不因 undefined 崩溃。
  const legacy = JSON.parse(json) as Record<string, unknown>;
  delete legacy.newGamePlus;
  delete legacy.titles;
  legacy.counters = { stayUp: 2 };
  legacy.flags = ['juan_care'];
  const restoredLegacy = deserializeState(JSON.stringify(legacy));
  assert(restoredLegacy.counters.exercise === 0 && restoredLegacy.counters.talk === 0, '旧 v5 存档缺失的计数补为 0');
  assert(restoredLegacy.counters.stayUp === 2, '旧存档已有计数保留');
  assert(Array.isArray(restoredLegacy.titles) && restoredLegacy.newGamePlus === false, '旧存档缺失的数组 / 布尔字段有默认值');
  assert(restoredLegacy.flags.includes('juan_care'), '旧室友标记继续保留');

  // v6 的 sceneIndex 基于插入名场面之前的顺序，不能当作 v7 继续。
  const storage = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } as Storage;
  const { loadGame, SAVE_KEY } = await import('../src/game/save');
  storage.set(SAVE_KEY, JSON.stringify({ version: 6, state: restored, segmentIndex: 0, sceneIndex: 7, elapsed: 100 }));
  assert(loadGame() === null && !storage.has(SAVE_KEY), 'v6 场景索引存档被作废并清除');
}

/* -------------------- 汇总 -------------------- */
if (failures === 0) {
  console.log('\n🎉 core 全部测试通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
