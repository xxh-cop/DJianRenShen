/**
 * C5 岔路口纯逻辑确定性测试。
 * 跑法：npx tsx scripts/test-forks.ts
 */
import { createState, deserializeState, serializeState } from '../src/core/state';
import type { ForkBranch, ForkSign } from '../src/core/types';
import {
  branchReady,
  chooseBranch,
  findForkResult,
  forkStatus,
  forksForScene,
} from '../src/core/forks';

let pass = 0;
let fail = 0;
function assert(cond: boolean, msg: string): void {
  if (cond) { pass++; console.log(`  ✅ ${msg}`); }
  else { fail++; console.log(`  ❌ ${msg}`); }
}

function makeState(opts: { year?: number; term?: string; sceneId?: string } = {}) {
  const s = createState('computer', 'diligent', 'male', 'Tester', 42);
  if (opts.year !== undefined) s.year = opts.year;
  if (opts.term) s.term = opts.term as GameState['term'];
  if (opts.sceneId) s.sceneId = opts.sceneId;
  return s;
}

function makeFork(overrides: Partial<ForkSign> = {}): ForkSign {
  const branches: ForkBranch[] = [
    { id: 'kaoyan', label: 'TODO(考研)', require: { attr: 'study', gte: 60 }, effect: { flag: ['branch_kaoyan'], attrs: { study: 6, mood: -2 } }, flag: 'branch_kaoyan', laneHint: 'up', hint: 'TODO(成绩要够)' },
    { id: 'job', label: 'TODO(实习就业)', effect: { flag: ['branch_job'], attrs: { skill: 6, exp: 4 } }, flag: 'branch_job', laneHint: 'mid' },
    { id: 'baoyan', label: 'TODO(保研/考公)', require: { attr: 'study', gte: 75 }, effect: { flag: ['branch_baoyan'], attrs: { study: 4, mood: 2 } }, flag: 'branch_baoyan', laneHint: 'down', hint: 'TODO(得进前 20%)' },
  ];
  return {
    id: 'fork_001',
    year: 3,
    term: 'spring',
    scene: 'library',
    at: 600,
    branches,
    ...overrides,
  };
}

console.log('\n=== F1: 出现条件过滤 ===');
{
  const base = makeState({ year: 3, term: 'spring', sceneId: 'library' });
  const list: ForkSign[] = [
    makeFork({ id: 'f1', year: 3, term: 'spring', scene: 'library', modes: ['quick'] }),
    makeFork({ id: 'f2', year: 2, term: 'spring', scene: 'library' }),
    makeFork({ id: 'f3', year: 3, term: 'autumn', scene: 'library' }),
    makeFork({ id: 'f4', year: 3, term: 'spring', scene: 'dorm' }),
    makeFork({ id: 'f5', year: [3, 4], term: 'spring', scene: 'library' }),
  ];
  const quick = forksForScene(list, base, 'quick');
  const full = forksForScene(list, base, 'full');
  // f1 modes=['quick'] 只 quick 出现；f2/f3/f4 场景/学期不符 不出现；f5 year=[3,4] 缺省 modes 两者都出现
  assert(quick.length === 2, `quick 命中 f1 + f5 → 实际 ${quick.length}`);
  assert(full.length === 1, `full 只命中 f5（缺省 both）→ 实际 ${full.length}`);
  // 年份数组
  const y4 = makeState({ year: 4, term: 'spring', sceneId: 'library' });
  const again = forksForScene(list, y4, 'quick');
  assert(again.find((f) => f.id === 'f5') !== undefined, 'f5 year=[3,4] 在 year=4 出现');
}

console.log('\n=== F2: forkStatus 状态机 ===');
{
  const fork = makeFork();
  const s = makeState({ year: 3, term: 'spring', sceneId: 'library' });
  assert(forkStatus(fork, s, 300) === 'inactive',     '300 远距 inactive');
  assert(forkStatus(fork, s, 340) === 'approaching',   '340 approaching');
  assert(forkStatus(fork, s, 479) === 'approaching',  '479 approaching（< at-120=480）');
  assert(forkStatus(fork, s, 480) === 'active',       '480 = at-120 → active');
  assert(forkStatus(fork, s, 600) === 'active',       'at=600 active');
  assert(forkStatus(fork, s, 1000) === 'active',      '1000 还在 active（岔路口没有 span，一直到选了为止）');
  // 选过之后
  chooseBranch(fork, fork.branches[1], s); // job 无条件
  assert(forkStatus(fork, s, 481) === 'chosen', '选过 → chosen（不再 active）');
}

console.log('\n=== F3: 分支条件满足 vs 不满足 ===');
{
  const fork = makeFork();
  // study=30 → 考研和保研都不满足，只有 job 满足
  const s1 = makeState();
  s1.attrs.study = 30;
  assert(!branchReady(fork.branches[0], s1), 'study=30 考研不满足');
  assert(branchReady(fork.branches[1], s1), 'job 无条件 → ready');
  assert(!branchReady(fork.branches[2], s1), 'study=30 保研不满足');
  // study=65 → 考研满足，保研不满足
  const s2 = makeState();
  s2.attrs.study = 65;
  assert(branchReady(fork.branches[0], s2), 'study=65 考研 ready');
  assert(!branchReady(fork.branches[2], s2), 'study=65 保研 still not ready');
  // study=90 → 两个都满足
  const s3 = makeState();
  s3.attrs.study = 90;
  assert(branchReady(fork.branches[0], s3), 'study=90 考研 ready');
  assert(branchReady(fork.branches[2], s3), 'study=90 保研 ready');
}

console.log('\n=== F4: 选择分支应用效果 ===');
{
  const fork = makeFork();
  const s = makeState();
  s.attrs.study = 80;
  // 选 job（无条件）
  const r = chooseBranch(fork, fork.branches[1], s);
  assert(r !== null && r.branchId === 'job', '选 job 返回 result');
  assert(s.flags.includes('branch_job'), 'flag 已写入');
  assert((s.forks?.length ?? 0) === 1, 'state.forks 有 1 条');

  // 选考研（条件满足）
  const kaoyanBranch = fork.branches[0];
  const fork2 = makeFork({ id: 'fork_002' });
  const s2 = makeState();
  s2.attrs.study = 80;
  const r2 = chooseBranch(fork2, kaoyanBranch, s2);
  assert(r2 !== null && r2.branchId === 'kaoyan', '考研选中');
  assert(s2.flags.includes('branch_kaoyan'), 'kaoyan flag 写入');

  // 选条件不满足的分支 → null
  const fork3 = makeFork({ id: 'fork_003' });
  const s3 = makeState();
  s3.attrs.study = 30;
  const r3 = chooseBranch(fork3, fork3.branches[2], s3); // 保研要求 study≥75
  assert(r3 === null, '条件不满足返回 null');
  assert(!s3.flags.includes('branch_baoyan'), '不满足时不写 flag');
}

console.log('\n=== F5: 同岔路口只能选一次（去重锁） ===');
{
  const fork = makeFork();
  const s = makeState();
  s.attrs.study = 90;
  const r1 = chooseBranch(fork, fork.branches[1], s);
  assert(r1 !== null, '第一次选 job 成功');
  // 再选考研（不同分支但同一岔路口）→ 应返回 null
  const r2 = chooseBranch(fork, fork.branches[0], s);
  assert(r2 === null, '同一岔路口第二次选返回 null');
  assert((s.forks?.length ?? 0) === 1, 'state.forks 仅 1 条');
}

console.log('\n=== F6: 存档恢复 ===');
{
  const fork = makeFork();
  const s = makeState();
  s.attrs.study = 90;
  chooseBranch(fork, fork.branches[0], s);
  const json = serializeState(s);
  const restored = deserializeState(json);
  assert(findForkResult(restored, 'fork_001')?.branchId === 'kaoyan', '反序列化后分支选择一致');
  // 缺省 forks 字段 → 空数组
  const oldJson = JSON.stringify({ ...s, forks: undefined });
  const fresh = deserializeState(oldJson);
  assert(Array.isArray(fresh.forks) && fresh.forks.length === 0, '旧存档缺 forks → 空数组');
}

console.log('\n=== F7: findForkResult 查询 ===');
{
  const fork = makeFork({ id: 'f7' });
  const s = makeState();
  assert(findForkResult(s, 'f7') === undefined, '未选过 → undefined');
  chooseBranch(fork, fork.branches[1], s);
  assert(findForkResult(s, 'f7')?.branchId === 'job', '选过 → 能查到');
}

console.log(`\n=== 结果：${pass} pass / ${fail} fail ===`);
process.exit(fail > 0 ? 1 : 0);
