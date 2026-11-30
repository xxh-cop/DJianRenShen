/**
 * 室友线结局判定测试：npm run test:roommates
 * 验证三位室友各自的结局分支可达，且按 priority 正确判定。
 */
import { readFileSync } from 'node:fs';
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

console.log('\n=== 阿卷（卷王）===');
{
  assert(
    outcomeId(makeState([], { juan_rest: 2 }), 'juan') === 'juan_balance',
    '多次提醒休息 → 两者都守住了',
  );
  assert(
    outcomeId(makeState(['juan_grind'], { juan_rest: 0 }), 'juan') === 'juan_burnout',
    '一起卷、没怎么提醒 → 顶尖 offer 但身体垮了',
  );
  assert(
    outcomeId(makeState(['juan_grind'], { juan_rest: 2 }), 'juan') === 'juan_balance',
    '既一起卷又提醒休息 → 平衡结局优先（priority 更高）',
  );
  assert(outcomeId(makeState(), 'juan') === 'juan_stranger', '无任何标记 → 兜底：渐渐少了联系');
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
  const a = resolveRoommateOutcomes(makeState(['juan_grind']), data);
  const b = resolveRoommateOutcomes(makeState(['juan_grind']), data);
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
