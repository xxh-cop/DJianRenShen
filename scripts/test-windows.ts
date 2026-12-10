/**
 * 机会路牌核心逻辑的确定性测试。
 * 跑法：npx tsx scripts/test-windows.ts
 *
 * 覆盖 6 点：出现条件 / 开放区间边界 / 条件满足 vs 不满足 / 错过时机 / 去重锁 / 存档恢复
 */
import { createState, deserializeState, serializeState } from '../src/core/state';
import { check } from '../src/core/conditions';
import type { GameState, WindowSign } from '../src/core/types';
import {
  DEFAULT_WINDOW_SPAN,
  findRecord,
  missWindow,
  takeWindow,
  windowHasMinGap,
  windowStatus,
  windowsForScene,
} from '../src/core/windows';

let pass = 0;
let fail = 0;
function assert(cond: boolean, msg: string): void {
  if (cond) { pass++; console.log(`  ✅ ${msg}`); }
  else { fail++; console.log(`  ❌ ${msg}`); }
}

function makeBaseState(opts: { year?: number; term?: string; sceneId?: string } = {}): GameState {
  const s = createState('computer', 'diligent', 'male', 'Tester', 42);
  if (opts.year !== undefined) s.year = opts.year;
  if (opts.term) s.term = opts.term as GameState['term'];
  if (opts.sceneId) s.sceneId = opts.sceneId;
  return s;
}

function makeSign(overrides: Partial<WindowSign> = {}): WindowSign {
  return {
    id: 'test_window_001',
    name: 'TODO(测试路牌)',
    year: 1,
    term: 'autumn',
    scene: 'school_gate',
    at: 400,
    span: DEFAULT_WINDOW_SPAN,
    ...overrides,
  };
}

console.log('\n=== Test 1: 出现条件过滤 ===');
{
  const base = makeBaseState({ year: 1, term: 'autumn', sceneId: 'school_gate' });
  const list: WindowSign[] = [
    makeSign({ id: 'w1', year: 1, term: 'autumn', scene: 'school_gate' }),
    makeSign({ id: 'w2', year: 2, term: 'autumn', scene: 'school_gate' }),        // 年份不符
    makeSign({ id: 'w3', year: 1, term: 'spring', scene: 'school_gate' }),       // 学期不符
    makeSign({ id: 'w4', year: 1, term: 'autumn', scene: 'dorm' }),              // 场景不符
    makeSign({ id: 'w5', year: 1, term: 'autumn', scene: 'school_gate', modes: ['full'] }), // 只有 full
    makeSign({ id: 'w6', year: [1, 2], term: 'autumn', scene: 'school_gate' }),  // 年份数组
    makeSign({ id: 'w7', year: 1, term: 'autumn', scene: 'school_gate', modes: ['quick', 'full'] }),
    makeSign({ id: 'w8', year: 1, term: 'autumn', scene: 'school_gate', modes: undefined }), // 缺省 both
  ];
  const quick = windowsForScene(list, base, 'quick');
  const full = windowsForScene(list, base, 'full');
  // quick 应命中 w1, w6, w7, w8 → 4 个
  assert(quick.length === 4, `quick 命中 4 → 实际 ${quick.length} ids=${quick.map(s=>s.id).join(',')}`);
  // full 应命中 w1, w5, w6, w7, w8 → 5 个
  assert(full.length === 5, `full 命中 5 → 实际 ${full.length} ids=${full.map(s=>s.id).join(',')}`);
  // 年份数组：切换到 year=2 仍能匹配
  const y2 = makeBaseState({ year: 2, term: 'autumn', sceneId: 'school_gate' });
  const again = windowsForScene(list, y2, 'quick');
  assert(again.find((s) => s.id === 'w6') !== undefined, 'w6 year=[1,2] 在 year=2 也能出现');
  assert(again.find((s) => s.id === 'w1') === undefined, 'w1 year=1 在 year=2 不出');
}

console.log('\n=== Test 2: 开放区间边界 [at, at+span) ===');
{
  // 每个 sign 用独立 state，避免互相污染
  const s1 = makeBaseState({ sceneId: 'school_gate' });
  const sign = makeSign({ at: 400, span: 400 });
  assert(windowStatus(sign, s1, 399) === 'upcoming',   '399 < at → upcoming');
  assert(windowStatus(sign, s1, 400) === 'open_ready','400 = at → open_ready（进入区间）');
  assert(windowStatus(sign, s1, 799) === 'open_ready','799 < at+span → open_ready');
  assert(windowStatus(sign, s1, 800) === 'missed',    '800 = at+span → missed（走出区间）');
  assert(windowStatus(sign, s1, 801) === 'missed',    '801 > at+span → missed');

  // require 不满足 → open_blocked
  const s2 = makeBaseState({ sceneId: 'school_gate' });
  s2.attrs.study = 30;
  const blockedSign = makeSign({ at: 400, span: 400, require: { attr: 'study', gte: 999 } });
  assert(windowStatus(blockedSign, s2, 500) === 'open_blocked', 'study=30<999 → open_blocked');

  // require 满足 → open_ready
  const s3 = makeBaseState({ sceneId: 'school_gate' });
  s3.attrs.study = 30;
  const readySign = makeSign({ at: 400, span: 400, require: { attr: 'study', gte: 20 } });
  assert(windowStatus(readySign, s3, 500) === 'open_ready', 'study=30≥20 → open_ready');
}

console.log('\n=== Test 3: 条件满足 vs 不满足（check 直接验证） ===');
{
  const s1 = makeBaseState();
  s1.attrs.study = 80;
  s1.flags.push('got_rec');
  assert(check({ attr: 'study', gte: 60 }, s1), 'study=80 ≥ 60 满足');
  assert(!check({ attr: 'study', gte: 90 }, s1), 'study=80 < 90 不满足');

  const s2 = makeBaseState();
  s2.flags.push('got_rec');
  assert(check({ flag: 'got_rec' }, s2), 'flag 存在满足');
  assert(!check({ flag: 'never' }, s2), 'flag 不存在不满足');

  const s3 = makeBaseState();
  s3.attrs.study = 80;
  s3.flags.push('got_rec');
  assert(check({ any: [ { flag: 'xxx' }, { attr: 'study', gte: 50 } ] }, s3), 'any 任一命中');
  assert(!check({ all: [ { flag: 'a' }, { flag: 'b' } ] }, s3), 'all 需同时命中');
}

console.log('\n=== Test 4: 错过时机判定 ===');
{
  const sign = makeSign({ id: 'wmiss', at: 400, span: 300 });
  const state = makeBaseState({ sceneId: 'school_gate' });
  assert(windowStatus(sign, state, 699) === 'open_ready', 'at+span-1=699 还在区间');
  assert(windowStatus(sign, state, 700) === 'missed',     'at+span=700 正好走出区间');
  assert(windowStatus(sign, state, 1200) === 'missed',    '远远走过');
}

console.log('\n=== Test 5: 同一路牌去重锁 ===');
{
  const sign = makeSign({ id: 'wdedup', at: 400, span: 400, onTake: { flag: ['took_window'] } });
  const s1 = makeBaseState({ sceneId: 'school_gate' });
  const r1 = takeWindow(sign, s1, 500);
  assert(r1.result === 'taken' && r1.at === 500, '第一次 take → taken @500');
  assert(s1.flags.includes('took_window'), 'onTake flag 已应用');
  const r2 = takeWindow(sign, s1, 550);
  assert(r2.at === 500 && s1.flags.filter((f) => f === 'took_window').length === 1,
    '第二次 take 不去重应用效果');
  assert(s1.windows!.length === 1, 'state.windows 仅 1 条');

  const s2 = makeBaseState({ sceneId: 'school_gate' });
  const m1 = missWindow(sign, s2, 900, 'passed');
  assert(m1.result === 'missed' && m1.reason === 'passed', '第一次 miss → missed');
  const m2 = missWindow(sign, s2, 999, 'blocked');
  assert(m2.at === 900 && m2.reason === 'passed', '第二次 miss 返回已存在的（不改 reason）');
}

console.log('\n=== Test 6: 存档恢复后状态一致 ===');
{
  const sign = makeSign({ id: 'wpersist', at: 400, span: 400 });
  const state = makeBaseState({ sceneId: 'school_gate' });
  takeWindow(sign, state, 500);
  const json = serializeState(state);
  const restored = deserializeState(json);
  assert(restored.windows?.length === 1, '反序列化后 windows 有 1 条');
  const record = findRecord(restored, 'wpersist');
  assert(record?.result === 'taken' && record.at === 500, '反序列化后字段一致');
  // 缺省 windows 初始化为空数组（兼容旧存档）
  const oldJson = JSON.stringify({ ...state, windows: undefined });
  const fresh = deserializeState(oldJson);
  assert(Array.isArray(fresh.windows) && fresh.windows.length === 0, '旧存档缺 windows → 空数组');
}

console.log('\n=== Test 7: 路牌与事件标记最小间隔 (minGap=160) ===');
{
  // fixed at=400 路牌 at=400 → 差 0 < 160 冲突
  let r = windowHasMinGap(400, 2000, [{ at: 400, event: 'e1' }], 3);
  assert(!r.ok && r.conflict?.kind === 'fixed' && r.conflict.at === 400, 'fixed at=400 差 0 冲突');
  // fixed at=480 差 80 < 160
  r = windowHasMinGap(400, 2000, [{ at: 480, event: 'e1' }], 3);
  assert(!r.ok, 'fixed at=480 差 80 冲突');
  // fixed at=600 差 200 ≥ 160 → OK（randomSlots=0 避免随机均分干扰）
  r = windowHasMinGap(400, 2000, [{ at: 600, event: 'e1' }], 0);
  assert(r.ok, 'fixed at=600 差 200 ≥ 160 OK');
  // 随机 slots=3 均分位置 = 500/1000/1500；路牌 at=450 距 500 差 50 → 冲突
  r = windowHasMinGap(450, 2000, [], 3);
  assert(!r.ok && r.conflict?.kind === 'random', '距 random 500 差 50 冲突');
  // 路牌 at=300 距 500 差 200 ≥ 160 → OK
  r = windowHasMinGap(300, 2000, [], 3);
  assert(r.ok, '距 random 500 差 200 ≥ 160 OK');
}

console.log(`\n=== 结果：${pass} pass / ${fail} fail ===`);
process.exit(fail > 0 ? 1 : 0);
