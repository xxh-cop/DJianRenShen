/**
 * 秋招面试对话战：题库、紧张值、追问、说错话替换与评级都在 core。
 * 画面层只负责把题目和选项画出来、收集点击与「按住 D 深呼吸」。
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

export interface InterviewConfig {
  rounds: number;
  tensionStart: number;
  slipAt: number;
  breathePerSecond: number;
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
  options: InterviewOptionView[];
}

export interface InterviewAnswer {
  ask: string;
  choice: string;
  score: number;
  tip: string;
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
  effect: Effect;
}

const KIND_ORDER: InterviewKind[] = ['intro', 'experience', 'major', 'generic'];

function clampTension(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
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
    tension: data.config.tensionStart,
    score: 0,
    questionIds: picked.map((question) => question.id),
    answers: [],
    ask: '',
    options: [],
    slip: false,
    finished: false,
  };
  prepareRound(session, state, data);
  return session;
}

/** 准备当前这道题：应用追问，并在紧张值过高时随机替换一个可选项 */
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
    lockedHint: option.lockedHint,
    score: option.score,
    tension: option.tension ?? 0,
    tip: option.tip,
  }));

  session.slip = false;
  if (session.tension >= data.config.slipAt) {
    const open = session.options.filter((option) => !option.locked);
    if (open.length > 0 && session.rng.next() < 0.6) {
      const target = session.rng.pick(open);
      target.id = 'slip';
      target.label = data.config.slip.label;
      target.score = data.config.slip.score;
      target.tension = data.config.slip.tension;
      target.tip = data.config.slip.tip;
      target.locked = false;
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
    options: session.options,
  };
}

/**
 * 回答当前题；breatheMs 是玩家在这一题里按住 D 的时长。
 * 先按呼吸降低紧张值，再加这道题带来的紧张变化。
 */
export function answerInterview(
  session: InterviewSession,
  optionId: string,
  breatheMs: number,
  state: GameState,
  data: InterviewData,
): void {
  if (session.finished) return;
  const option = session.options.find((item) => item.id === optionId && !item.locked);
  if (!option) return;

  const breath = (Math.max(0, breatheMs) / 1000) * data.config.breathePerSecond;
  session.tension = clampTension(session.tension - breath + option.tension);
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
    effect: { flag: [def.flag] },
  };
}

/**
 * 模拟用：每次都选当前可见的最高分选项，不做深呼吸。
 * 属性不够时高选项会被锁住，紧张值过高时还会被「说错话」替换，因此评级仍然反映真实能力。
 */
export function simulateInterview(
  state: GameState,
  data: InterviewData,
  rng: RNG,
  mode: 'best' | 'random' | 'worst' = 'best',
): InterviewOutcome {
  const session = createInterview(state, data, rng);
  while (!session.finished) {
    const usable = session.options.filter((option) => !option.locked);
    if (usable.length === 0) break;
    const chosen = mode === 'random'
      ? rng.pick(usable)
      : mode === 'worst'
        ? usable.reduce((a, b) => (b.score < a.score ? b : a))
        : usable.reduce((a, b) => (b.score > a.score ? b : a));
    answerInterview(session, chosen.id, 0, state, data);
  }
  return interviewOutcome(session, data);
}
