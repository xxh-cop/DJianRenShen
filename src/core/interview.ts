/**
 * 秋招面试对话战：题库、紧张值、追问、说错话替换与评级都在 core。
 * 画面层只负责把题目和选项画出来、收集点击与点按深呼吸。
 */
import { check } from './conditions';
import type { RNG } from './rng';
import type { Condition, Effect, GameState } from './types';

export type InterviewGrade = 'A' | 'B' | 'C';
export type InterviewKind = 'intro' | 'experience' | 'major' | 'generic';

export interface InterviewOptionDef {
  id: string;
  label: string;
  score: number;
  tension?: number;
  require?: Condition;
  lockedHint?: string;
  /** 这道题在现实面试里的建议 */
  tip: string;
}

export interface InterviewFollowUp {
  if: Condition;
  ask: string;
}

export interface InterviewQuestionDef {
  id: string;
  kind: InterviewKind;
  paths: string[];
  major: string;
  ask: string;
  followUp?: InterviewFollowUp;
  options: InterviewOptionDef[];
}

export interface InterviewGradeDef {
  minScore: number;
  flag: string;
  title: string;
  feedback: string;
  advice: string;
}

export interface InterviewBreathChance {
  moodGte: number;
  percent: number;
}

export interface InterviewBreathConfig {
  times: number;
  calm: number;
  panic: number;
  floor: number;
  chance: InterviewBreathChance[];
}

export interface InterviewStartModifier {
  if: Condition;
  add: number;
}

export interface InterviewConfig {
  rounds: number;
  tensionStart: number;
  tensionPerRound: number;
  startModifiers: InterviewStartModifier[];
  blockAt: number;
  slipAt: number;
  breath: InterviewBreathConfig;
  slip: { label: string; score: number; tension: number; tip: string };
  grades: Record<InterviewGrade, InterviewGradeDef>;
}

export interface InterviewData {
  config: InterviewConfig;
  questions: InterviewQuestionDef[];
}

export interface InterviewOptionView {
  id: string;
  label: string;
  locked: boolean;
  blocked?: boolean;
  lockedHint?: string;
  score: number;
  tension: number;
  tip: string;
}

/** 界面层渲染一道题所需的数据 */
export interface InterviewRoundView {
  index: number;
  total: number;
  ask: string;
  tension: number;
  slip: boolean;
  blockAt: number;
  breathsLeft: number;
  options: InterviewOptionView[];
}

export interface InterviewAnswer {
  ask: string;
  choice: string;
  score: number;
  tip: string;
}

export interface InterviewBreathResult {
  ok: boolean;
  delta: number;
}

export interface InterviewSession {
  rng: RNG;
  roundIndex: number;
  rounds: number;
  tension: number;
  score: number;
  questionIds: string[];
  answers: InterviewAnswer[];
  ask: string;
  options: InterviewOptionView[];
  slip: boolean;
  finished: boolean;
  blockAt: number;
  breathsLeft: number;
  breaths: boolean[];
  missedBest: number;
}

export interface InterviewOutcome {
  grade: InterviewGrade;
  title: string;
  feedback: string;
  advice: string;
  flag: string;
  score: number;
  tension: number;
  answers: InterviewAnswer[];
  breaths: boolean[];
  missedBest: number;
  effect: Effect;
}

const KIND_ORDER: InterviewKind[] = ['intro', 'experience', 'major', 'generic'];

function clampTension(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function startTension(state: GameState, data: InterviewData): number {
  let value = data.config.tensionStart;
  for (const modifier of data.config.startModifiers) {
    if (check(modifier.if, state)) value += modifier.add;
  }
  return clampTension(value);
}

/** 按方向和专业抽题：每类各取一道，不足时用同方向题补足 */
export function createInterview(state: GameState, data: InterviewData, rng: RNG): InterviewSession {
  const pool = data.questions.filter(
    (question) =>
      question.paths.includes(state.path) && (question.major === 'all' || question.major === state.major),
  );
  const picked: InterviewQuestionDef[] = [];
  const used = new Set<string>();
  for (const kind of KIND_ORDER) {
    if (picked.length >= data.config.rounds) break;
    const candidates = pool.filter((question) => question.kind === kind && !used.has(question.id));
    if (candidates.length === 0) continue;
    const question = rng.pick(candidates);
    picked.push(question);
    used.add(question.id);
  }
  const rest = pool.filter((question) => !used.has(question.id));
  while (picked.length < data.config.rounds && rest.length > 0) {
    const question = rest.splice(rng.int(0, rest.length - 1), 1)[0];
    picked.push(question);
  }

  const session: InterviewSession = {
    rng,
    roundIndex: 0,
    rounds: Math.min(data.config.rounds, picked.length),
    tension: startTension(state, data),
    score: 0,
    questionIds: picked.map((question) => question.id),
    answers: [],
    ask: '',
    options: [],
    slip: false,
    finished: false,
    blockAt: data.config.blockAt,
    breathsLeft: data.config.breath.times,
    breaths: [],
    missedBest: 0,
  };
  prepareRound(session, state, data);
  return session;
}

/** 红线：紧张值到 blockAt 时锁住分数最高的回答；降到红线以下立刻恢复。 */
function refreshBlock(session: InterviewSession, data: InterviewData): void {
  for (const option of session.options) option.blocked = false;
  if (session.tension < data.config.blockAt || session.options.length === 0) return;
  const maxScore = Math.max(...session.options.map((option) => option.score));
  const best = session.options.find((option) => option.score === maxScore);
  if (!best || best.locked) return;
  best.blocked = true;
  if (!session.options.some((option) => !option.locked && !option.blocked)) {
    best.blocked = false;
  }
}

/** 准备当前这道题：应用追问、红线封锁与说错话替换 */
function prepareRound(session: InterviewSession, state: GameState, data: InterviewData): void {
  const question = data.questions.find((item) => item.id === session.questionIds[session.roundIndex]);
  if (!question) {
    session.finished = true;
    return;
  }

  session.ask =
    question.followUp && check(question.followUp.if, state) ? question.followUp.ask : question.ask;
  session.options = question.options.map((option) => ({
    id: option.id,
    label: option.label,
    locked: option.require ? !check(option.require, state) : false,
    blocked: false,
    lockedHint: option.lockedHint,
    score: option.score,
    tension: option.tension ?? 0,
    tip: option.tip,
  }));

  session.slip = false;
  refreshBlock(session, data);
  if (session.tension >= data.config.slipAt) {
    const maxScore = Math.max(...session.options.map((option) => option.score));
    const targets = session.options.filter(
      (option) => !option.locked && !option.blocked && option.score < maxScore,
    );
    if (targets.length > 0 && session.rng.next() < 0.6) {
      const target = session.rng.pick(targets);
      target.id = 'slip';
      target.label = data.config.slip.label;
      target.score = data.config.slip.score;
      target.tension = data.config.slip.tension;
      target.tip = data.config.slip.tip;
      target.locked = false;
      target.blocked = false;
      target.lockedHint = undefined;
      session.slip = true;
    }
  }
}

export function currentRoundView(session: InterviewSession): InterviewRoundView {
  return {
    index: session.roundIndex,
    total: session.rounds,
    ask: session.ask,
    tension: session.tension,
    slip: session.slip,
    blockAt: session.blockAt,
    breathsLeft: session.breathsLeft,
    options: session.options,
  };
}

/** 按心态取第一条满足的深呼吸稳住概率 */
export function breathPercent(state: GameState, data: InterviewData): number {
  const chance = data.config.breath.chance;
  const mood = state.attrs.mood;
  const matched = chance.find((entry) => mood >= entry.moodGte);
  return matched?.percent ?? chance[chance.length - 1]?.percent ?? 0;
}

/** 点一下深呼吸：用一次次数，可能稳住，也可能更慌；次数用完或面试结束返回 null */
export function breatheInterview(
  session: InterviewSession,
  state: GameState,
  data: InterviewData,
): InterviewBreathResult | null {
  if (session.finished || session.breathsLeft <= 0) return null;
  session.breathsLeft -= 1;
  const percent = breathPercent(state, data);
  const stabilized = session.rng.next() * 100 < percent;
  const before = session.tension;
  if (stabilized) {
    const calm = data.config.breath.calm;
    session.tension = Math.min(before, Math.max(data.config.breath.floor, before - calm));
  } else {
    session.tension = clampTension(before + data.config.breath.panic);
  }
  session.breaths.push(stabilized);
  refreshBlock(session, data);
  return { ok: stabilized, delta: session.tension - before };
}

/** 回答当前题；不接受 locked / blocked 的回答。 */
export function answerInterview(
  session: InterviewSession,
  optionId: string,
  state: GameState,
  data: InterviewData,
): void {
  if (session.finished) return;
  refreshBlock(session, data);
  const option = session.options.find(
    (item) => item.id === optionId && !item.locked && !item.blocked,
  );
  if (!option) return;

  if (session.options.some((item) => item.blocked)) session.missedBest += 1;

  session.tension = clampTension(session.tension + option.tension);
  session.score += option.score;
  session.answers.push({
    ask: session.ask,
    choice: option.label,
    score: option.score,
    tip: option.tip,
  });

  session.roundIndex += 1;
  if (session.roundIndex >= session.rounds) {
    session.finished = true;
    return;
  }
  session.tension = clampTension(session.tension + data.config.tensionPerRound);
  prepareRound(session, state, data);
}

/** 分数 → 评级；阈值全部来自 interview.json */
export function gradeFor(session: InterviewSession, data: InterviewData): InterviewGrade {
  const grades = data.config.grades;
  if (session.score >= grades.A.minScore) return 'A';
  if (session.score >= grades.B.minScore) return 'B';
  return 'C';
}

export function interviewOutcome(session: InterviewSession, data: InterviewData): InterviewOutcome {
  const grade = gradeFor(session, data);
  const def = data.config.grades[grade];
  return {
    grade,
    title: def.title,
    feedback: def.feedback,
    advice: def.advice,
    flag: def.flag,
    score: session.score,
    tension: session.tension,
    answers: session.answers.slice(),
    breaths: session.breaths.slice(),
    missedBest: session.missedBest,
    effect: { flag: [def.flag] },
  };
}

/**
 * 模拟用：best 只在最好的回答被挡住时才用深呼吸；
 * random 有一半时候想不起来用；worst 从不用。
 */
export function simulateInterview(
  state: GameState,
  data: InterviewData,
  rng: RNG,
  mode: 'best' | 'random' | 'worst' = 'best',
): InterviewOutcome {
  const session = createInterview(state, data, rng);
  let guard = 0;
  while (!session.finished && guard < 20) {
    guard += 1;
    const usable = session.options.filter((option) => !option.locked && !option.blocked);
    if (usable.length === 0) break;

    const bestBlocked = session.options.some((option) => option.blocked);
    if (bestBlocked && mode !== 'worst') {
      const shouldBreathe = mode === 'best' || (mode === 'random' && rng.next() < 0.5);
      if (shouldBreathe) {
        while (session.breathsLeft > 0 && session.options.some((option) => option.blocked)) {
          const result = breatheInterview(session, state, data);
          if (!result) break;
        }
      }
    }

    const usableAfter = session.options.filter((option) => !option.locked && !option.blocked);
    if (usableAfter.length === 0) break;
    const chosen = mode === 'random'
      ? rng.pick(usableAfter)
      : mode === 'worst'
        ? usableAfter.reduce((a, b) => (b.score < a.score ? b : a))
        : usableAfter.reduce((a, b) => (b.score > a.score ? b : a));
    answerInterview(session, chosen.id, state, data);
  }
  return interviewOutcome(session, data);
}
