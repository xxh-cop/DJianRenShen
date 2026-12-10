/**
 * C6-1 事件 where 字段测试：匹配 / 不匹配 / 伏笔到期。
 * 纯逻辑，跑法：npx tsx scripts/test-where.ts
 */
import { scheduleScene, ScheduledEvent } from '../src/core/scheduler';
import { createBaseState } from '../src/core/state';
import { RNG } from '../src/core/rng';
import type { GameEvent, GameState } from '../src/core/types';

let pass = 0, fail = 0;
function check(label: string, cond: unknown): void {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else      { fail++; console.log(`  ❌ ${label}`); }
}

function makeEvent(partial: Partial<GameEvent> & { id: string; category: string }): GameEvent {
  return {
    type: 'random', category: '', title: '', text: '', options: [{ id: 'o1', text: 'o1' }],
    ...partial,
  } as GameEvent;
}

function fakeScene(sceneId: string, poolIds: string[] = [], slots = 3, fixed: { at: number; event: string }[] = []) {
  return { scene: sceneId, sceneStart: 0, length: 500, pool: poolIds, slots, randomPool: undefined, fixed, when: undefined, allowWhen: false };
}

const rng = new RNG(42);

console.log('\n=== C6-1 where 字段 测试 ===');

// 1. 无 where —— 任何场景都能出现
{
  const state = createBaseState('computer', '', 'male', '', 1);
  const ev = makeEvent({ id: 'e_free', category: '生活' });
  const scheduled = scheduleScene({ scene: fakeScene('canteen', ['e_free'], 1), sceneStart: 0, state, rng: new RNG(1), events: [ev] });
  check('无 where 事件在食堂场景可以出现', scheduled.some((s) => s.eventId === 'e_free'));
}

// 2. where 匹配 —— 可以出现
{
  const state = createBaseState('computer', '', 'male', '', 2);
  const ev = makeEvent({ id: 'e_dorm', category: '生活', where: ['dorm', 'canteen'] });
  const scheduled = scheduleScene({ scene: fakeScene('dorm', ['e_dorm'], 1), sceneStart: 0, state, rng: new RNG(2), events: [ev] });
  check('where 匹配场景可以出现', scheduled.some((s) => s.eventId === 'e_dorm'));
}

// 3. where 不匹配 —— 不出现
{
  const state = createBaseState('computer', '', 'male', '', 3);
  const ev = makeEvent({ id: 'e_dorm_only', category: '生活', where: ['dorm'] });
  const scheduled = scheduleScene({ scene: fakeScene('library', ['e_dorm_only'], 1), sceneStart: 0, state, rng: new RNG(3), events: [ev] });
  check('where 不匹配事件不在 library 出现', !scheduled.some((s) => s.eventId === 'e_dorm_only'));
}

// 4. where 多场景 —— 其中任何一个都能出现
{
  const state = createBaseState('computer', '', 'male', '', 4);
  const ev = makeEvent({ id: 'e_multi', category: '生活', where: ['dorm', 'canteen', 'library'] });
  const s1 = scheduleScene({ scene: fakeScene('canteen', ['e_multi'], 1), sceneStart: 0, state: clone(state), rng: new RNG(4), events: [ev] });
  const s2 = scheduleScene({ scene: fakeScene('library', ['e_multi'], 1), sceneStart: 0, state: clone(state), rng: new RNG(5), events: [ev] });
  check('where 多场景 — canteen 可以', s1.some((s) => s.eventId === 'e_multi'));
  check('where 多场景 — library 可以', s2.some((s) => s.eventId === 'e_multi'));
}

// 5. fixed 事件 + where 不匹配 —— 仍然被调度（fixed 不走 isEligible）
//    但 quickValidation 会报错。这里验证 scheduler 行为不变。
{
  const state = createBaseState('computer', '', 'male', '', 5);
  const ev = makeEvent({ id: 'e_fixed', category: '生活', where: ['dorm'] });
  const scheduled = scheduleScene({ scene: { ...fakeScene('library', [], 0), fixed: [{ at: 200, event: 'e_fixed' }] }, sceneStart: 0, state, rng: new RNG(6), events: [ev] });
  check('fixed 事件 where 不匹配仍被调度（validate 会报错）', scheduled.some((s) => s.eventId === 'e_fixed'));
}

// 6. 伏笔 pending + where 不匹配 —— findIndex 里 where 检查先于 splice，pending 保留
{
  const state = createBaseState('computer', '', 'male', '', 6);
  const ev = makeEvent({ id: 'e_payoff', category: '生活', type: 'payoff', where: ['dorm'] });
  state.year = 1; state.term = 'autumn'; state.sceneId = 'library';
  state.pending.push({ event: 'e_payoff', year: 1, term: 'autumn', scene: 'library' });
  // scheduler findIndex 里先检查 where 再 splice → where 不匹配时 pending 保留
  const scheduled = scheduleScene({ scene: fakeScene('library', undefined as unknown as string[], 1), sceneStart: 0, state, rng: new RNG(7), events: [ev] });
  check('伏笔 pending where 不匹配 —— scheduled 没有 payoff', !scheduled.some((s) => s.eventId === 'e_payoff'));
  check('伏笔 pending where 不匹配 —— pending 保留（where 检查在 splice 之前）', state.pending.length === 1);
}

// 7. 伏笔 pending + where 匹配 —— 正常调度
{
  const ev2 = makeEvent({ id: 'e_payoff2', category: '生活', type: 'payoff', where: ['library'] });
  const state2 = createBaseState('computer', '', 'male', '', 7);
  state2.year = 1; state2.term = 'autumn'; state2.sceneId = 'library';
  state2.pending.push({ event: 'e_payoff2', year: 1, term: 'autumn', scene: 'library' });
  // pending 路径：slots=1 让 while 循环走 1 次；pool=undefined 不限制；where 匹配
  const scheduled2 = scheduleScene({ scene: { ...fakeScene('library', undefined as unknown as string[], 1), pool: undefined as unknown as string[] }, sceneStart: 0, state: state2, rng: new RNG(8), events: [ev2] });
  check('伏笔 pending where 匹配 —— 被调度并消费', scheduled2.some((s) => s.eventId === 'e_payoff2') && state2.pending.length === 0);
}

function clone<T>(obj: T): T { return JSON.parse(JSON.stringify(obj)) as T; }

console.log(`\n=== 结果：${pass} pass / ${fail} fail ===`);
process.exit(fail > 0 ? 1 : 0);
