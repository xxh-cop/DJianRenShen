/**
 * 室友线结局判定测试：npm run test:roommates
 * story-v2：三位室友各有两种结局，由「你有没有真正接住他们」决定。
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

console.log('\n=== 阿卷（有没有被接住）===');
{
  assert(
    outcomeId(makeState(['juan_rested']), 'juan') === 'juan_rested',
    '陪去心理中心 → 推免上岸，学会停下来',
  );
  assert(
    outcomeId(makeState(['juan_care']), 'juan') === 'juan_rested',
    '吃过夜宵 / 递过水 → 推免上岸，学会停下来',
  );
  assert(
    outcomeId(makeState(), 'juan') === 'juan_retry',
    '没有接住 → 兜底：二战上岸',
  );

  // 从真实事件效果走一遍，而不是只构造结局输入。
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
      assert(!phoneState.flags.includes('juan_care'), '阳台电话「假装没听见」不写 juan_care');
    } else {
      assert(phoneState.flags.includes('juan_care'), `阳台电话选择 ${optionId} 写入 juan_care`);
    }
  }

  const subway = makeState();
  subway.energy = 3;
  choose(subway, 'juan_subway_pale', 'hospital');
  assert(subway.flags.includes('juan_rested') && subway.flags.includes('juan_care'), '地铁站陪去心理中心写入 juan_rested / juan_care');
  assert(subway.energy === 2, '陪去心理中心消耗 1 点精力');

  const water = makeState();
  choose(water, 'juan_subway_pale', 'water');
  assert(water.flags.includes('juan_care'), '递水陪坐一站写入 juan_care');

  const ignore = makeState();
  choose(ignore, 'juan_subway_pale', 'ignore');
  assert(!ignore.flags.includes('juan_care') && !ignore.flags.includes('juan_rested'), '只讲面试技巧没有真正接住');

  const route = (phone: 'supper' | 'message' | 'ignore' | 'skip', hospital: 'hospital' | 'water' | 'ignore', graduation = 'photo') => {
    const state = makeState(['met_roommates']);
    choose(state, 'juan_morning_run', 'join');
    choose(state, 'juan_plan', 'copy');
    if (phone !== 'skip') choose(state, 'juan_phone', phone);
    choose(state, 'juan_subway_pale', hospital);
    choose(state, 'juan_graduation', graduation);
    return state;
  };
  assert(outcomeId(route('supper', 'hospital'), 'juan') === 'juan_rested', '真实事件：夜宵 + 心理中心 → 推免上岸');
  assert(outcomeId(route('ignore', 'hospital'), 'juan') === 'juan_rested', '真实事件：电话没接住、地铁站接住了 → 推免上岸');
  assert(outcomeId(route('ignore', 'ignore'), 'juan') === 'juan_retry', '真实事件：两次都没接住 → 二战');
  assert(outcomeId(route('skip', 'water'), 'juan') === 'juan_rested', '真实事件：递水陪坐一站也算接住');

  const unfit = makeState();
  unfit.attrs.mood = 50;
  apply({ attrs: { mood: -4 } }, unfit);
  const fit = makeState();
  fit.attrs.mood = 50;
  fit.counters.exercise = 3;
  apply({ attrs: { mood: -4 } }, fit);
  assert(unfit.attrs.mood === 46 && fit.attrs.mood === 48, 'exercise≥3 时心态下降幅度减半');
}

console.log('\n=== 老陈（去试试）===');
{
  assert(
    outcomeId(makeState(['chen_direction_seed']), 'chen') === 'chen_tried',
    '说过「去试试」→ 把游戏做成了工作',
  );
  assert(
    outcomeId(makeState(['chen_direction']), 'chen') === 'chen_tried',
    '后来鼓励转方向 → 把游戏做成了工作',
  );
  assert(
    outcomeId(makeState(['chen_launched']), 'chen') === 'chen_tried',
    '支持进工作室 → 把游戏做成了工作',
  );
  assert(
    outcomeId(makeState(['chen_game']), 'chen') === 'chen_side',
    '只一起打游戏 → 白天上班，晚上做视频',
  );
  assert(outcomeId(makeState(), 'chen') === 'chen_side', '无任何标记 → 兜底：白天上班，晚上做视频');
}

console.log('\n=== 小林（有没有被看见）===');
{
  assert(outcomeId(makeState(['lin_cared']), 'lin') === 'lin_seen', '带过一杯热饮 → 考上家乡选调');
  assert(outcomeId(makeState(['lin_club']), 'lin') === 'lin_seen', '带去社团活动 → 考上家乡选调');
  assert(outcomeId(makeState(['lin_info']), 'lin') === 'lin_seen', '转发过信息 → 考上家乡选调');
  assert(
    outcomeId(makeState([], {}, { lin: 6 }), 'lin') === 'lin_seen',
    '关系值≥5 → 考上家乡选调',
  );
  assert(
    outcomeId(makeState([], {}, { lin: 3 }), 'lin') === 'lin_quiet',
    '关系值 3 不足 5、且无标记 → 一个人备考两年也上岸了',
  );
  assert(outcomeId(makeState(), 'lin') === 'lin_quiet', '从不帮助 → 兜底：一个人备考两年也上岸了');
}

console.log('\n=== 可复现性 ===');
{
  const a = resolveRoommateOutcomes(makeState(['juan_care']), data);
  const b = resolveRoommateOutcomes(makeState(['juan_care']), data);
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
