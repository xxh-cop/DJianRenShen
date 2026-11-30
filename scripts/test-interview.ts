/**
 * 秋招面试规则测试：锁定选项、追问、紧张值 / 深呼吸、说错话替换与评级。
 */
import { readFileSync } from 'node:fs';
import {
  answerInterview,
  createInterview,
  gradeFor,
  interviewOutcome,
  simulateInterview,
} from '../src/core/interview';
import type { InterviewConfig, InterviewData, InterviewSession } from '../src/core/interview';
import { RNG } from '../src/core/rng';
import { createBaseState } from '../src/core/state';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { GameState, MajorKey } from '../src/core/types';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const data = load<InterviewData>('../src/data/interview.json');

let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.error(`✗ ${name}`);
  }
}

function makeState(
  attrs: Partial<GameState['attrs']>,
  flags: string[] = [],
  major: MajorKey = 'computer',
): GameState {
  const state = createBaseState(major, '', 'male', '测试', 1);
  Object.assign(state.attrs, attrs);
  state.flags.push(...flags);
  state.path = 'job';
  return state;
}

const low = makeState({ study: 30, skill: 20, exp: 20, social: 20, mood: 50 });
const high = makeState({ study: 80, skill: 80, exp: 80, social: 70, mood: 60 });

function firstOpen(session: InterviewSession): string {
  const option = session.options.find((item) => !item.locked);
  if (!option) throw new Error('没有可选项');
  return option.id;
}

/** 回答到指定轮次前，返回当前轮 */
function advanceTo(session: InterviewSession, state: GameState, target: number): void {
  let guard = 0;
  while (session.roundIndex < target && !session.finished && guard < 10) {
    answerInterview(session, firstOpen(session), 0, state, data);
    guard += 1;
  }
}

// 属性不同：可选项明显不同
const lowSession = createInterview(low, data, new RNG(11));
advanceTo(lowSession, low, 1);
const highSession = createInterview(high, data, new RNG(11));
advanceTo(highSession, high, 1);
const lowLocked = lowSession.options.filter((option) => option.locked).length;
const highLocked = highSession.options.filter((option) => option.locked).length;
check('低经历时经验题有锁定选项', lowLocked > 0);
check('高经历时经验题不再锁定', highLocked < lowLocked);

// 实习标记触发追问
const noIntern = createInterview(makeState({ exp: 60 }), data, new RNG(7));
advanceTo(noIntern, makeState({ exp: 60 }), 1);
const yesInternState = makeState({ exp: 60 }, ['internship_done']);
const yesIntern = createInterview(yesInternState, data, new RNG(7));
advanceTo(yesIntern, yesInternState, 1);
check(
  '有实习标记时追问实习收获',
  yesIntern.ask.includes('实习期间最大的收获') &&
    noIntern.ask !== yesIntern.ask,
);

// 没有项目标记时追问「做过什么吗」
function findProjectSession(state: GameState): InterviewSession {
  for (let seed = 0; seed < 400; seed++) {
    const session = createInterview(state, data, new RNG(seed));
    if (session.questionIds[2] === 'q_project') {
      advanceTo(session, state, 2);
      return session;
    }
  }
  throw new Error('没有抽到 q_project');
}
const noProject = findProjectSession(makeState({ skill: 30 }));
const projectDone = makeState({ skill: 30 }, ['project_done']);
const hasProject = findProjectSession(projectDone);
check(
  '没有项目标记时追问做过什么',
  noProject.ask.includes('做过什么吗'),
);
check(
  '有项目标记时回到原问题',
  hasProject.ask !== noProject.ask,
);

// 深呼吸降低紧张值
const baseState = makeState({ exp: 60 });
const plain = createInterview(baseState, data, new RNG(21));
const breathed = createInterview(baseState, data, new RNG(21));
const badOption = plain.options[2];
answerInterview(plain, badOption.id, 0, baseState, data);
answerInterview(breathed, badOption.id, 3000, baseState, data);
check('按住 D 深呼吸降低紧张值', breathed.tension < plain.tension);

// 高紧张值时「说错话」替换，同种子结果一致
function tensionRun(seed: number): InterviewSession {
  const state = makeState({ exp: 60 });
  const session = createInterview(state, data, new RNG(seed));
  session.tension = 100;
  answerInterview(session, firstOpen(session), 0, state, data);
  return session;
}
let slipSeed = -1;
for (let seed = 0; seed < 100; seed++) {
  if (tensionRun(seed).slip) {
    slipSeed = seed;
    break;
  }
}
const slipA = tensionRun(slipSeed);
const slipB = tensionRun(slipSeed);
check('紧张值高时会出现说错话选项', slipSeed >= 0 && slipA.slip);
check('说错话选项分数为 0', slipA.options.some((option) => option.id === 'slip' && option.score === 0));
check('同种子说错话替换可复现', JSON.stringify(slipA.options) === JSON.stringify(slipB.options));

// 评级阈值与标记
const fake = (score: number): InterviewSession => ({ score } as InterviewSession);
check('9 分及以上为 A', gradeFor(fake(9), data) === 'A');
check('5～8 分为 B', gradeFor(fake(5), data) === 'B' && gradeFor(fake(8), data) === 'B');
check('低于 5 分为 C', gradeFor(fake(4), data) === 'C');

const highOutcome = simulateInterview(high, data, new RNG(31));
check('高属性模拟拿到 A 并设置 interview_A', highOutcome.grade === 'A' && highOutcome.flag === 'interview_A');
const lowOutcome = simulateInterview(low, data, new RNG(31));
check('低属性模拟拿到 B 并设置 interview_B', lowOutcome.grade === 'B' && lowOutcome.flag === 'interview_B');

// 全选 0 分选项应掉到 C
const worstState = makeState({ study: 80, skill: 80, exp: 80, social: 70 });
const worst = createInterview(worstState, data, new RNG(41));
let guard = 0;
while (!worst.finished && guard < 10) {
  const option = worst.options.filter((item) => !item.locked).reduce((a, b) => (b.score < a.score ? b : a));
  answerInterview(worst, option.id, 0, worstState, data);
  guard += 1;
}
const worstOutcome = interviewOutcome(worst, data);
check('连续答差会掉到 C', worstOutcome.grade === 'C' && worstOutcome.flag === 'interview_C');
check('评级效果写入 flag', worstOutcome.effect.flag?.includes('interview_C') === true);

// 同种子模拟一致
const simA = simulateInterview(high, data, new RNG(99));
const simB = simulateInterview(high, data, new RNG(99));
check('同种子面试结果完全一致', JSON.stringify(simA) === JSON.stringify(simB));

// 配置本身可用
const config: InterviewConfig = data.config;
check('面试 3～5 轮', config.rounds >= 3 && config.rounds <= 5);
check('题库覆盖四个专业', ['computer', 'finance', 'medicine', 'art'].every((major) =>
  data.questions.some((question) => question.major === major),
));

// 时间轴：通过 HR 才进面试间，否则走「没有回音」
const timeline = load<TimelineData>('../src/data/timeline.json');
function y4AutumnEvent(flags: string[]): string {
  const state = makeState({}, flags);
  const resolved = resolveTimeline(timeline, state);
  const segment = resolved.segments.find((item) => item.year === 4 && item.term === 'autumn');
  const scene = segment?.scenes.find((item) => item.scene === 'interview_building');
  return scene?.fixed[0]?.event ?? '';
}
check('通过 HR 筛选后进入秋招面试', y4AutumnEvent(['hr_interview']) === 'autumn_interview');
check('没过 HR 筛选时面试没有回音', y4AutumnEvent([]) === 'interview_missed');

if (failed > 0) {
  console.error(`\n${failed} 项面试测试失败`);
  process.exit(1);
}
console.log('\n秋招面试规则测试全部通过');
