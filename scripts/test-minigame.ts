/**
 * 小游戏规则测试：纯 core 判定、概率模拟与固定种子一致性。
 */
import { readFileSync } from 'node:fs';
import { apply } from '../src/core/effects';
import {
  COURSE_GRAB,
  HEADWIND,
  advanceHeadwind,
  courseGrabOutcome,
  courseGrabResult,
  createHeadwindRun,
  createHeadwindSpec,
  headwindResult,
  headwindTargetTapsPerSecond,
  headwindWind,
  isHeadwindSleepyAt,
  simulateMinigame,
  tapHeadwind,
} from '../src/core/minigames';
import { RNG } from '../src/core/rng';
import { createBaseState } from '../src/core/state';
import { simulateRun } from '../src/core/simulation';
import type { AppearanceData } from '../src/core/appearance';
import type { EndingDef } from '../src/core/endings';
import type { InterviewData } from '../src/core/interview';
import type { MajorDef, TraitDef } from '../src/core/setup';
import type { ResumeData } from '../src/core/resume';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent } from '../src/core/types';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.error(`✗ ${name}`);
  }
}

function stateWith(attrs: Partial<ReturnType<typeof createBaseState>['attrs']>, stayUp = 0) {
  const state = createBaseState('computer', '', 'male', '测试', 1);
  Object.assign(state.attrs, attrs);
  state.counters.stayUp = stayUp;
  return state;
}

// 抢课判定
check('按键 0 次 → 什么都没抢到', courseGrabOutcome(0) === 'none');
check('按键 12 次 → 水课', courseGrabOutcome(COURSE_GRAB.easyTaps) === 'easy');
check('按键 26 次 → 好课', courseGrabOutcome(COURSE_GRAB.goodTaps) === 'good');

const good = courseGrabResult('good');
const easy = courseGrabResult('easy');
const none = courseGrabResult('none');
check('好课提升学业', (good.effect.attrs?.study ?? 0) > 0);
check('水课心态上升、学业下降', (easy.effect.attrs?.mood ?? 0) > 0 && (easy.effect.attrs?.study ?? 0) < 0);
check('没抢到心态下降', (none.effect.attrs?.mood ?? 0) < 0);

// 风力：学业越高风越小，熬夜越多风越大
const lowStudy = headwindWind(stateWith({ study: 30 }), 'final');
const highStudy = headwindWind(stateWith({ study: 80 }), 'final');
const stayedUp = headwindWind(stateWith({ study: 60 }, 5), 'final');
const rested = headwindWind(stateWith({ study: 60 }, 0), 'final');
check('学业越高风力越小', highStudy < lowStudy);
check('熬夜越多风力越大', stayedUp > rested);
const prepared = stateWith({ study: 50 }, 2);
prepared.counters.examPrep = 3;
const unprepared = stateWith({ study: 50 }, 2);
check('考场版使用学业、熬夜与备考计数', headwindWind(prepared, 'exam') < headwindWind(unprepared, 'exam'));

// 连点规则：按住不产生点击，只有新的有效 keydown / pointerdown 才调用 tap。
{
  const state = stateWith({ study: 70 }, 0);
  const spec = createHeadwindSpec(state, 'final', new RNG(42));
  const run = createHeadwindRun();
  const before = run.progress;
  advanceHeadwind(run, spec, 1000);
  check('按住不点击时风会把人吹退', run.progress < before);
  const clicked = tapHeadwind(run, spec, 1000);
  check('一次新点击提供一次前冲', clicked && run.validTaps === 1);
  const afterClick = run.progress;
  advanceHeadwind(run, spec, 16);
  check('帧推进使用 delta，不要求固定帧率', run.progress < afterClick);
  const frame60 = createHeadwindRun();
  const frame20 = createHeadwindRun();
  for (let i = 0; i < 10; i++) advanceHeadwind(frame60, spec, 16);
  advanceHeadwind(frame20, spec, 160);
  check('16ms 多帧与 160ms 单帧的风阻位移一致', Math.abs(frame60.progress - frame20.progress) < 0.001);
  const zero = createHeadwindRun();
  zero.progress = 0.1;
  advanceHeadwind(zero, spec, 100);
  check('进度回到 0 立即挂科', zero.status === 'fail');
  const timeout = createHeadwindRun();
  timeout.progress = 50;
  advanceHeadwind(timeout, spec, spec.durationMs + 1);
  check('10 秒超时未到终点判挂科', timeout.status === 'fail');
  const win = createHeadwindRun();
  for (let i = 0; i < 40 && win.status === 'running'; i++) tapHeadwind(win, spec, i * 100);
  check('进度到 100 立即通过', win.status === 'pass');
}

// 难度曲线与犯困复现
{
  const hard = stateWith({ study: 30 }, 3);
  const easy = stateWith({ study: 70 }, 0);
  const hardRate = headwindTargetTapsPerSecond(hard);
  const easyRate = headwindTargetTapsPerSecond(easy);
  check('低学业 + 熬夜约需 7 次/秒', hardRate >= 6.7 && hardRate <= 8.2);
  check('高学业 + 不熬夜约需 4.5 次/秒', easyRate >= 4 && easyRate <= 5.2);
  check('任何状态需求不超过 9 次/秒', hardRate <= 9 && easyRate <= 9);
  check('期末 10 秒、考场 12 秒', createHeadwindSpec(easy, 'final', new RNG(1)).durationMs === 10000 && createHeadwindSpec(easy, 'exam', new RNG(1)).durationMs === 12000);

  const sleepyState = stateWith({ study: 40 }, 3);
  const a = createHeadwindSpec(sleepyState, 'final', new RNG(2026));
  const b = createHeadwindSpec(sleepyState, 'final', new RNG(2026));
  check('熬夜≥3 生成犯困窗口', a.sleepyWindows.length > 0);
  check('同一 seed 的犯困窗口完全一致', JSON.stringify(a.sleepyWindows) === JSON.stringify(b.sleepyWindows));
  check('不同 seed 的犯困窗口位置不同', JSON.stringify(a.sleepyWindows) !== JSON.stringify(createHeadwindSpec(sleepyState, 'final', new RNG(2027)).sleepyWindows));
  const window = a.sleepyWindows[0];
  check('犯困窗口为 0.6 秒', window.endMs - window.startMs === 600);
  check('窗口内判定为犯困', isHeadwindSleepyAt(a, window.startMs + 10));
  check('窗口结束后恢复', !isHeadwindSleepyAt(a, window.endMs));
  const run = createHeadwindRun();
  const progress = run.progress;
  const accepted = tapHeadwind(run, a, window.startMs + 10);
  check('犯困时点击无效且不计前冲', !accepted && run.progress === progress && run.rejectedSleepyTaps === 1);

  const fitState = stateWith({ study: 40 }, 3);
  fitState.counters.exercise = 3;
  const fit = createHeadwindSpec(fitState, 'final', new RNG(2026));
  check('规律运动缩短犯困窗口', fit.sleepyWindows.every((w) => w.endMs - w.startMs === 300));
}

// 结算
const pass = headwindResult(true, 'final', HEADWIND.distance);
const fail = headwindResult(false, 'final', 0);
check('通过提升学业与心态', (pass.effect.attrs?.study ?? 0) > 0 && (pass.effect.attrs?.mood ?? 0) > 0);
check('挂科设置 failed_course 并扣心态', fail.effect.flag?.includes('failed_course') === true && (fail.effect.attrs?.mood ?? 0) < 0);

// 概率模拟：高学业通过率应高于低学业
function passRate(study: number, runs = 500): number {
  const state = stateWith({ study });
  const rng = new RNG(1234);
  let passed = 0;
  for (let index = 0; index < runs; index++) {
    const result = simulateMinigame('headwind', state, rng);
    if (result.outcome === 'pass') passed += 1;
  }
  return passed / runs;
}
check('高学业期末通过率更高', passRate(80) > passRate(30));

// 模拟脚本仍能跑完，并包含小游戏时长
const events = [
  ...load<{ events: GameEvent[] }>('../src/data/events/required.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/test.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/campus.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/city.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events,
];
const base = {
  timeline: load<TimelineData>('../src/data/timeline.json'),
  events,
  endings: load<{ endings: EndingDef[] }>('../src/data/endings.json').endings,
  majors: load<{ majors: MajorDef[] }>('../src/data/majors.json').majors,
  traits: load<{ traits: TraitDef[] }>('../src/data/traits.json').traits,
  appearance: load<AppearanceData>('../src/data/appearance.json'),
  resumes: load<ResumeData>('../src/data/resumes.json'),
  interview: load<InterviewData>('../src/data/interview.json'),
  bot: 'random' as const,
  seed: 9001,
};
const runA = simulateRun({ ...base, collectSequence: true });
const runB = simulateRun({ ...base, collectSequence: true });
check('同种子小游戏模拟完全一致', JSON.stringify(runA) === JSON.stringify(runB));
check('一局至少包含两次小游戏', runA.minigameCount >= 2);
check('小游戏时长已计入总时长', runA.duration.minigameSeconds > 0);
check('小游戏结果已写回属性', runA.eventCount > 0 && runA.duration.totalSeconds > 0);

// 小游戏效果确实写入 state
const state = stateWith({ study: 50 });
const before = state.attrs.study;
apply(good.effect, state);
check('小游戏效果写回 core', state.attrs.study !== before && state.flags.includes('course_good'));

if (failed > 0) {
  console.error(`\n${failed} 项小游戏测试失败`);
  process.exit(1);
}
console.log('\n小游戏规则测试全部通过');
