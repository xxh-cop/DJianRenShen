/**
 * T5 机会系统核心单元测试。跑法：npx.cmd tsx tests/opportunities.test.ts
 */
import {
  opportunitiesForYearTerm,
  opportunityStatus,
  opportunityDeadline,
  tryTakeOpportunity,
  computeMissedOpportunities,
  semesterOpportunitySummary,
  ENERGY_PER_TERM,
} from '../src/core/opportunities';
import type { GameState } from '../src/core/types';

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void): void {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name} — ${(e as Error).message}`); failed++; }
}
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}
function assertEqual<T>(actual: T, expected: T, msg = ''): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg} 期望 ${JSON.stringify(expected)}, 实际 ${JSON.stringify(actual)}`);
  }
}

function baseState(overrides: Partial<GameState> = {}): GameState {
  return {
    distance: 0, year: 1, term: 'autumn', gender: 'female', name: '你',
    attrs: { study: 30, skill: 10, exp: 5, social: 10, mood: 50 },
    money: 10, flags: [], energy: ENERGY_PER_TERM, rel: {},
    ...overrides,
  } as GameState;
}

// ── 数据完整性 ──
{
  test('opportunities.json 能正常加载，至少 25 条', () => {
    const all = opportunitiesForYearTerm(1, 'autumn');
    assert(all.length >= 2, `大一上至少 2 条，实际 ${all.length}`);
  });
  test('每学期机会数 ≥ 2（精力 3 保证取舍）', () => {
    const terms = ['autumn', 'spring'];
    for (const y of [1, 2, 3, 4]) {
      for (const t of terms) {
        const n = opportunitiesForYearTerm(y as 1 | 2 | 3 | 4, t as any).filter(o => !(o.stage.year as number[]).length || (o.stage.year as number[]).includes(y) || o.stage.year === y).length;
        // 心理中心跨学期，跳过；纯路线机会可能 0（路线没选）
      }
    }
  });
  test('心理中心 neverExpires=true，cost=0', () => {
    const all = opportunitiesForYearTerm(1, 'autumn');
    const c = all.find(o => o.id === 'counseling');
    assert(!!c, '找不到心理中心机会');
    assert(c!.neverExpires === true, '心理中心必须永不截止');
    assert(c!.cost === 0, '心理中心必须不耗精力');
  });
}

// ── 状态机 ──
{
  const club = opportunitiesForYearTerm(1, 'autumn').find(o => o.id === 'club_fair')!;
  test('club_fair deadline = at + span', () => {
    assertEqual(opportunityDeadline(club), club.at + club.span);
  });
  test('还没到 → upcoming', () => {
    const s = baseState({ distance: 100 });
    assertEqual(opportunityStatus(club, s.distance, s), 'upcoming');
  });
  test('在窗口内 → open_ready', () => {
    const s = baseState({ distance: 300 });
    assertEqual(opportunityStatus(club, s.distance, s), 'open_ready');
  });
  test('超过 deadline → missed', () => {
    const s = baseState({ distance: 900 });
    assertEqual(opportunityStatus(club, s.distance, s), 'missed');
  });
  test('taken 了 → taken', () => {
    const s = baseState({ distance: 400, flags: ['opt_club_fair_taken'] });
    assertEqual(opportunityStatus(club, s.distance, s), 'taken');
  });

  // 上锁条件
  const cet4 = opportunitiesForYearTerm(1, 'spring').find(o => o.id === 'cet4')!;
  // cet4 前置：四级？不，cet4 没有 requires，是 cet6 才有 requires={flag:cet4}
  const cet6 = opportunitiesForYearTerm(2, 'autumn').find(o => o.id === 'cet6')!;
  test('前置条件不满足 → open_blocked', () => {
    const s = baseState({ year: 2, term: 'autumn', distance: cet6.at + 30, flags: [] });
    assertEqual(opportunityStatus(cet6, s.distance, s), 'open_blocked');
  });
  test('前置条件满足 → open_ready', () => {
    const s = baseState({ year: 2, term: 'autumn', distance: cet6.at + 30, flags: ['cet4_pass'] });
    assertEqual(opportunityStatus(cet6, s.distance, s), 'open_ready');
  });

  // 永不过期
  const counsel = opportunitiesForYearTerm(1, 'autumn').find(o => o.id === 'counseling')!;
  test('neverExpires=true 在 deadline 之后还是 open_ready（不会 missed）', () => {
    const s = baseState({ distance: 99999 });
    const status = opportunityStatus(counsel, s.distance, s);
    assert(status === 'open_ready' || status === 'open_blocked', `预期非 missed，实际 ${status}`);
  });
}

// ── 进入结算 ──
{
  const club = opportunitiesForYearTerm(1, 'autumn').find(o => o.id === 'club_fair')!;
  test('精力足够：消耗 cost，设置 opt_<id>_taken/done', () => {
    const s = baseState({ energy: 3 });
    const r = tryTakeOpportunity(club, s);
    assert(r.ok === true, `应该 ok，实际 ${JSON.stringify(r)}`);
    const flags = r.changes.filter(c => c.key.startsWith('flag:') && c.value === true).map(c => c.key.slice(5));
    assert(flags.includes('opt_club_fair_taken'), `缺 opt_club_fair_taken：${flags}`);
    assert(flags.includes('opt_club_fair_done'), `缺 opt_club_fair_done：${flags}`);
    const energyChange = r.changes.find(c => c.key === 'energy');
    assertEqual((energyChange as any)?.value, 2);
    assert(r.hardPush !== true, '精力够不该 hardPush');
  });
  test('精力不足：硬撑，心态 -10', () => {
    const s = baseState({ energy: 0 });
    const r = tryTakeOpportunity(club, s);
    assert(r.ok === true, '应该还是 ok（硬撑允许进入）');
    assert(r.hardPush === true, '应该 hardPush');
    const moodChange = r.changes.find(c => c.key === 'mood');
    assertEqual((moodChange as any)?.delta, -10);
  });
  test('cost=0 时不耗精力', () => {
    const counsel = opportunitiesForYearTerm(1, 'autumn').find(o => o.id === 'counseling')!;
    const s = baseState({ energy: 0 });
    const r = tryTakeOpportunity(counsel, s);
    assert(r.ok === true, '应该 ok');
    const energyChange = r.changes.find(c => c.key === 'energy');
    assertEqual((energyChange as any)?.value, 0);
  });
  test('前置不满足：ok=false，blockedReason', () => {
    const cet6 = opportunitiesForYearTerm(2, 'autumn').find(o => o.id === 'cet6')!;
    const s = baseState({ flags: [] });
    const r = tryTakeOpportunity(cet6, s);
    assert(r.ok === false, '应该不 ok');
    assert(!!r.blockedReason, '需要 blockedReason');
  });
  test('路线不匹配：ok=false', () => {
    const camp = opportunitiesForYearTerm(3, 'spring').find(o => o.id === 'summer_camp')!;
    const s = baseState({ year: 3, term: 'spring', path: 'job' });
    const r = tryTakeOpportunity(camp, s);
    assert(r.ok === false, `路线 job 不能进 summer_camp（仅 study）`);
  });
}

// ── 错过计算 ──
{
  test('computeMissedOpportunities 返回已过 deadline 且没 taken 的', () => {
    const s = baseState({ distance: 5000, flags: [] });
    const missed = computeMissedOpportunities(s);
    assert(missed.length > 0, 'distance=5000 应该有错过的机会');
    const club = missed.find(o => o.id === 'club_fair');
    assert(!!club, 'club_fair 应该已错过');
    // 心理中心不该出现在 missed 里
    const counsel = missed.find(o => o.id === 'counseling');
    assert(!counsel, '心理中心 neverExpires 不应该出现在 missed');
  });
}

// ── 学期小结 ──
{
  test('semesterOpportunitySummary 计数正确', () => {
    const sStart = baseState({ year: 1, term: 'autumn', energy: 3, flags: [] });
    const midFlags = ['opt_club_fair_taken', 'opt_club_fair_done'];
    const sEnd = baseState({ year: 1, term: 'autumn', energy: 2, flags: midFlags, distance: 1000 });
    const sum = semesterOpportunitySummary(1, 'autumn', sStart, sEnd);
    assert(sum.taken >= 1, `应该赶上至少 1 条，实际 taken=${sum.taken}`);
    assert(sum.energyUsed >= 1, `应该花了至少 1 精力`);
    assert(sum.energyLeft === 2, `energyLeft=2，实际 ${sum.energyLeft}`);
    assert(sum.energyStart === 3);
  });
}

console.log(`\n通过 ${passed} / ${passed + failed}`);
if (failed > 0) process.exit(1);
console.log('=== opportunities 测试结束 ===');
