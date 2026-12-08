/**
 * 室友线结局判定测试：npm run test:roommates
 * 验证三位室友各自的结局分支可达，且按 priority 正确判定。
 */
import { readFileSync } from 'node:fs';
import { apply } from '../src/core/effects';
import { resolveRoommateOutcomes } from '../src/core/roommates';
import { createBaseState } from '../src/core/state';
import type { GameState, RoommateData } from '../src/core/types';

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

const data = load<RoommateData>('../src/data/chains/roommates.json');

function makeState(
  flags: string[] = [],
  counters: Record<string, number> = {},
  rel: Record<string, number> = {},
): GameState {
  const state = createBaseState('computer', '', 'male', '测试', 1);
  state.flags.push(...flags);
  Object.assign(state.counters, counters);
  Object.assign(state.rel, rel);
  return state;
}

function outcomeId(state: GameState, roommateId: string): string {
  return (
    resolveRoommateOutcomes(state, data).find((r) => r.id === roommateId)?.outcome.id ?? ''
  );
}

console.log('\n=== 室友线结构 ===');
{
  assert(data.roommates.length === 3, `共 3 位室友（当前 ${data.roommates.length}）`);
  assert(data.events.length >= 9, `室友事件至少 9 个（当前 ${data.events.length}）`);
  for (const rm of data.roommates) {
    assert(rm.outcomes.some((o) => o.always), `室友 ${rm.name} 有 always 兜底结局`);
    const ids = rm.outcomes.map((o) => o.id);
    assert(new Set(ids).size === ids.length, `室友 ${rm.name} 结局 id 不重复`);
  }
}

console.log('\n=== 阿卷（节奏与透支）===');
{
  assert(
    outcomeId(makeState([], { juan_run: 2 }), 'juan') === 'juan_balance',
    '晨跑≥2 且没有透支 → 两样都守住了',
  );
  assert(
    outcomeId(makeState(['juan_overdraft', 'juan_care'], { juan_run: 2 }), 'juan') === 'juan_recovered',
    '透支后有人关心 → 调整回来（优先级 20）',
  );
  assert(
    outcomeId(makeState(['juan_overdraft'], { juan_run: 2 }), 'juan') === 'juan_burnout',
    '透支且没有关心 → 拿到 offer 但身体先垮',
  );
  assert(
    outcomeId(makeState(['juan_overdraft', 'juan_care']), 'juan') === 'juan_recovered',
    '没有两次晨跑时，透支恢复仍走 recovered',
  );
  assert(
    outcomeId(makeState([], { juan_run: 1 }), 'juan') === 'juan_stranger',
    '晨跑不足两次、也没有透支 → 兜底',
  );
  assert(outcomeId(makeState(), 'juan') === 'juan_stranger', '无任何标记 → 兜底：渐渐少了联系');

  // 从真实事件效果走一遍四条路线，而不是只构造结局输入。
  const events = data.events;
  const choose = (state: GameState, eventId: string, optionId: string) => {
    const event = events.find((item) => item.id === eventId);
    const option = event?.options.find((item) => item.id === optionId);
    if (!event || !option) throw new Error(`缺少 ${eventId}.${optionId}`);
    return apply(option.effect ?? {}, state);
  };
  for (const optionId of ['supper', 'message', 'ignore'] as const) {
    const phoneState = makeState();
    choose(phoneState, 'juan_phone', optionId);
    if (optionId === 'ignore') {
      assert(phoneState.flags.includes('juan_overdraft'), '阳台电话「当没听见」写入 juan_overdraft');
      assert(!phoneState.flags.includes('juan_care'), '没接住电话时不写 juan_care');
    } else {
      assert(!phoneState.flags.includes('juan_overdraft'), `阳台电话选择 ${optionId} 及时关心，不写入透支`);
      assert(phoneState.flags.includes('juan_care'), `阳台电话选择 ${optionId} 写入 juan_care`);
    }
  }

  const route = (phone: 'supper' | 'message' | 'ignore' | 'skip', hospital: 'hospital' | 'water' | 'ignore', graduation = 'photo') => {
    const state = makeState(['met_roommates']);
    choose(state, 'juan_morning_run', 'join');
    choose(state, 'juan_plan', 'copy');
    if (phone !== 'skip') choose(state, 'juan_phone', phone);
    choose(state, 'juan_subway_pale', hospital);
    choose(state, 'juan_graduation', graduation);
    return state;
  };
  assert(outcomeId(route('supper', 'hospital'), 'juan') === 'juan_balance', '真实事件：当晚关心避免透支，且晨跑≥2 → 两样都守住');
  assert(outcomeId(route('message', 'water'), 'juan') === 'juan_balance', '真实事件：发消息关心也能避免透支并走最好结局');
  assert(outcomeId(route('ignore', 'hospital'), 'juan') === 'juan_recovered', '真实事件：电话没接住、地铁站陪同就医 → 恢复');
  assert(outcomeId(route('ignore', 'ignore'), 'juan') === 'juan_burnout', '真实事件：两次都没接住 → 身体先垮');
  assert(outcomeId(route('skip', 'hospital', 'leave'), 'juan') === 'juan_balance', '未进入电话透支且晨跑≥2 → 两样都守住');

  const unfit = makeState();
  unfit.attrs.mood = 50;
  apply({ attrs: { mood: -4 } }, unfit);
  const fit = makeState();
  fit.attrs.mood = 50;
  fit.counters.exercise = 3;
  apply({ attrs: { mood: -4 } }, fit);
  assert(unfit.attrs.mood === 46 && fit.attrs.mood === 48, 'exercise≥3 时心态下降幅度减半');
}

console.log('\n=== 老陈（游戏高手）===');
{
  assert(
    outcomeId(makeState(['chen_direction']), 'chen') === 'chen_designer',
    '鼓励把爱好变方向 → 成为策划 / 解说',
  );
  assert(
    outcomeId(makeState(['chen_game']), 'chen') === 'chen_delay',
    '只一起打游戏、没转方向 → 延毕',
  );
  assert(
    outcomeId(makeState(['chen_direction', 'chen_game']), 'chen') === 'chen_designer',
    '转方向优先于延毕（priority 更高）',
  );
  assert(outcomeId(makeState(), 'chen') === 'chen_stranger', '无任何标记 → 兜底：头像不再亮起');
}

console.log('\n=== 小林（内向困难）===');
{
  assert(outcomeId(makeState(['lin_info']), 'lin') === 'lin_found', '分享实习信息 → 找到自己的路');
  assert(outcomeId(makeState(['lin_club']), 'lin') === 'lin_found', '带去社团 → 找到自己的路');
  assert(
    outcomeId(makeState([], {}, { lin: 6 }), 'lin') === 'lin_found',
    '关系值≥5 → 找到自己的路',
  );
  assert(
    outcomeId(makeState([], {}, { lin: 3 }), 'lin') === 'lin_dropout',
    '关系值 3 不足 5、且无信息 / 社团 → 休学打工',
  );
  assert(outcomeId(makeState(), 'lin') === 'lin_dropout', '从不帮助 → 兜底：休学去打工');
}

console.log('\n=== 可复现性 ===');
{
  const a = resolveRoommateOutcomes(makeState(['juan_overdraft']), data);
  const b = resolveRoommateOutcomes(makeState(['juan_overdraft']), data);
  assert(
    a.every((r, i) => r.outcome.id === b[i].outcome.id),
    '同样输入 → 同样结局（确定性）',
  );
}

if (failures === 0) {
  console.log('\n🎉 室友线测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
