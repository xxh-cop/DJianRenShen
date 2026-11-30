/**
 * 小游戏规则测试：纯 core 判定、概率模拟与固定种子一致性。
 */
import { readFileSync } from 'node:fs';
import { apply } from '../src/core/effects';
import {
  COURSE_GRAB,
  HEADWIND,
  courseGrabOutcome,
  courseGrabResult,
  headwindResult,
  headwindWind,
  simulateMinigame,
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
check('考前版本风力使用学业与经历', headwindWind(stateWith({ study: 70, exp: 60 }), 'exam') < headwindWind(stateWith({ study: 40, exp: 20 }), 'exam'));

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
