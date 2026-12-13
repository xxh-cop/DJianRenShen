/**
 * 有效游戏计时与双存档测试：npm run test:duration
 * 假时钟验证暂停 / hidden / 跨场景摘要 / 报告补记；localStorage mock 验证模式隔离。
 */
import { DurationTracker, emptyDurationSummary } from '../src/core/duration';
import type { DurationSummary } from '../src/core/duration';
import { MODE_CONFIG, normalizeGameMode } from '../src/core/mode';
import { percentile, distribution } from '../src/core/stats';
import { createBaseState } from '../src/core/state';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}`);
  }
}
function section(title: string): void {
  console.log(`\n=== ${title} ===`);
}

let now = 0;
const clock = () => now;

section('模式配置');
{
  check('完整模式速度 1、打字 24ms、完整报告', MODE_CONFIG.full.walkSpeedMul === 1 && MODE_CONFIG.full.typeIntervalMs === 24 && MODE_CONFIG.full.report === 'full');
  check('快速模式速度 1（T1 删除 quick mul）、打字 12ms、精简报告', MODE_CONFIG.quick.walkSpeedMul === 1 && MODE_CONFIG.quick.typeIntervalMs === 12 && MODE_CONFIG.quick.report === 'quick');
  check('两种模式使用不同存档 key', MODE_CONFIG.full.saveKey !== MODE_CONFIG.quick.saveKey);
  check('未知 / 缺省模式回退 full', normalizeGameMode(undefined) === 'full' && normalizeGameMode('bad') === 'full' && normalizeGameMode('quick') === 'quick');
}

section('暂停、hidden 与分段');
{
  now = 0;
  const timing = new DurationTracker('full', clock);
  timing.start();
  timing.setSpan({ category: 'walk', year: 1, sceneId: 'gate', vista: 'ginkgo' });
  now = 10_000;
  timing.setSpan({ category: 'dialog', year: 1, sceneId: 'gate' });
  now = 16_000;
  timing.setSpan({ category: 'minigame', year: 1, sceneId: 'library', minigameId: 'headwind' });
  now = 26_000;
  timing.pause('inactive');
  check('三段有效时间合计 26 秒', timing.totalSeconds === 26);
  check('行走 / 对话 / 小游戏分类正确', timing.snapshot().byCategory.walk === 10 && timing.snapshot().byCategory.dialog === 6 && timing.snapshot().byCategory.minigame === 10);
  check('学年 / 场景 / 名场面 / 小游戏分别记录', timing.snapshot().byYear['1'] === 26 && timing.snapshot().scenes.gate === 16 && timing.snapshot().scenes.library === 10 && timing.snapshot().vistas.ginkgo === 10 && timing.snapshot().minigames.headwind === 10);

  now = 100_000;
  timing.resume();
  timing.setSpan({ category: 'walk', year: 2, sceneId: 'canteen' });
  now = 105_000;
  timing.setActive(false, 'hidden');
  check('后台 74 秒不计入总时长', timing.totalSeconds === 31);
  now = 200_000;
  timing.setActive(true, 'hidden');
  now = 203_000;
  const snapshot = timing.snapshot();
  check('恢复后新增 3 秒，总时长 34 秒', snapshot.totalSeconds === 34);
  check('hidden 排除时长单独记录约 95 秒', snapshot.excludedSeconds === 95);
  const categoryTotal = Object.values(snapshot.byCategory).reduce((sum, value) => sum + value, 0);
  check(`分类之和等于总时长（${categoryTotal} / ${snapshot.totalSeconds}）`, Math.abs(categoryTotal - snapshot.totalSeconds) < 0.01);
  const yearTotal = Object.values(snapshot.byYear).reduce((sum, value) => sum + value, 0);
  check(`学年之和等于总时长（${yearTotal} / ${snapshot.totalSeconds}）`, Math.abs(yearTotal - snapshot.totalSeconds) < 0.01);
}

section('跨场景摘要与报告补记');
{
  now = 0;
  const road = new DurationTracker('quick', clock);
  road.start();
  road.setSpan({ category: 'walk', year: 4, sceneId: 'station', vista: 'graduation_night' });
  now = 8_000;
  const roadSummary = road.snapshot();
  road.pause('inactive');

  const farewell = DurationTracker.fromSummary(roadSummary, clock);
  farewell.start();
  farewell.setSpan({ category: 'farewell' });
  now = 12_000;
  const farewellSummary = farewell.snapshot();
  check('送别继承前 8 秒并新增 4 秒', farewellSummary.totalSeconds === 12 && farewellSummary.byCategory.farewell === 4);
  check('继承后仍保留站台与名场面分段', farewellSummary.scenes.station === 8 && farewellSummary.vistas.graduation_night === 8);
  farewell.pause('inactive');

  const report = DurationTracker.fromSummary(farewellSummary, clock);
  report.startReport();
  now = 20_000;
  check('报告打开 8 秒计入总时长与 report 分类', report.totalSeconds === 20 && report.snapshot().byCategory.report === 8);
  check('beforeReportSeconds 不含报告', report.beforeReportSeconds === 12);
  report.finishReport();
  report.finishReport();
  now = 50_000;
  const final = report.snapshot();
  check('重复 finish / 关闭后等待不重复累计', final.totalSeconds === 20 && final.byCategory.report === 8);
}

section('旧存档摘要兼容');
{
  const summary = emptyDurationSummary('full', 123);
  const restored = DurationTracker.fromSummary(summary, () => 0);
  restored.start();
  check('旧 elapsed 秒数作为 other 分类恢复', restored.totalSeconds === 123 && restored.snapshot().byCategory.other === 123);
}

section('统计百分位');
{
  check('P50 与 P90 线性插值', percentile([1, 2, 3, 4], 0.5) === 2.5 && percentile([1, 2, 3, 4], 0.9) === 3.7);
  const d = distribution([10, 20, 30]);
  check('均值 / min / max 正确', d.mean === 20 && d.min === 10 && d.max === 30 && d.p90 === 28);
  check('空数组不产生 NaN', percentile([], 0.9) === 0 && distribution([]).mean === 0);
}

section('双存档隔离与旧存档回退');
{
  const storage = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } as Storage;
  const { saveGame, loadGame, clearSave, SAVE_VERSION } = await import('../src/game/save');
  const state = createBaseState('computer', '', 'male', '测试', 1);
  const base = { state, segmentIndex: 2, sceneIndex: 3, elapsed: 42 };

  saveGame({ ...base, mode: 'full' });
  saveGame({ ...base, mode: 'quick', segmentIndex: 7, sceneIndex: 8, elapsed: 99 });
  check('两种模式写入各自 key', storage.has(MODE_CONFIG.full.saveKey) && storage.has(MODE_CONFIG.quick.saveKey));
  check('完整读档不串到快速', loadGame('full')?.segmentIndex === 2 && loadGame('full')?.elapsed === 42);
  check('快速读档不串到完整', loadGame('quick')?.segmentIndex === 7 && loadGame('quick')?.elapsed === 99);
  clearSave('quick');
  check('清除快速不影响完整', loadGame('quick') === null && loadGame('full')?.elapsed === 42);

  const raw = JSON.parse(storage.get(MODE_CONFIG.full.saveKey) ?? '{}');
  delete raw.mode;
  delete raw.state.mode;
  storage.set(MODE_CONFIG.full.saveKey, JSON.stringify(raw));
  check('无 mode 字段的 v7 旧存档按 full 读取', loadGame()?.mode === 'full' && loadGame('full')?.state.mode === 'full');

  const wrongMode = { ...raw, mode: 'quick', state: { ...raw.state, mode: 'quick' } };
  storage.set(MODE_CONFIG.full.saveKey, JSON.stringify(wrongMode));
  check('完整 key 中混入 quick 数据时拒绝误读', loadGame('full') === null);

  saveGame({ ...base, mode: 'full' });
  saveGame({ ...base, mode: 'quick', segmentIndex: 7, sceneIndex: 8, elapsed: 99 });
  clearSave('full');
  check('只重开 / 清除完整模式时保留快速存档', loadGame('full') === null && loadGame('quick')?.elapsed === 99);
  clearSave('quick');
  saveGame({ ...base, mode: 'full' });
  saveGame({ ...base, mode: 'quick' });
  clearSave('quick');
  check('只重开 / 清除快速模式时保留完整存档', loadGame('quick') === null && loadGame('full')?.elapsed === 42);

  storage.set(MODE_CONFIG.full.saveKey, JSON.stringify({ ...raw, version: SAVE_VERSION - 1 }));
  check('旧版本存档仍按既有规则作废', loadGame('full') === null && !storage.has(MODE_CONFIG.full.saveKey));
}

if (failures > 0) {
  console.error(`\n${failures} 项计时 / 存档测试失败`);
  process.exit(1);
}
console.log('\n🎉 计时、统计与存档测试全部通过');
