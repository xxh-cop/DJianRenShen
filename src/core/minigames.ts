/**
 * 小游戏判定规则：纯逻辑，不依赖 Phaser / DOM。
 * 画面层只负责表现，模拟脚本用同一套规则的概率版本。
 */
import { simulateInterview } from './interview';
import type { InterviewData } from './interview';
import type { RNG } from './rng';
import { isResumePassed, resumeScore } from './resume';
import type { ResumeData } from './resume';
import type { Effect, GameState } from './types';

export type MinigameId = 'course_grab' | 'headwind' | 'headwind_exam' | 'hr_six' | 'interview';
export type MinigameVariant = 'final' | 'exam' | 'hr' | 'interview';
export type CourseGrabOutcome = 'good' | 'easy' | 'none';
export type HeadwindOutcome = 'pass' | 'fail';

export interface MinigameDef {
  id: MinigameId;
  title: string;
  instruction: string;
  durationMs: number;
  variant: MinigameVariant;
}

export interface MinigameResult {
  id: MinigameId;
  outcome: CourseGrabOutcome | HeadwindOutcome;
  feedback: string;
  effect: Effect;
  /** 小游戏内的分数，用于结算面板展示 */
  score: number;
}

/** 说明与结算面板停留时间 */
export const MINIGAME_INSTRUCTION_MS = 2000;
export const MINIGAME_RESULT_MS = 700;
/** HR 结果页需要展示 5 份简历的结论与解析，按固定 8 秒估算阅读时间 */
export const HR_RESULT_READ_SECONDS = 8;
/** 面试结果页显示 4 轮复盘与建议，按固定 6 秒估算 */
export const INTERVIEW_RESULT_READ_SECONDS = 5;

export const MINIGAME_DEFS: Record<MinigameId, MinigameDef> = {
  course_grab: {
    id: 'course_grab',
    title: '抢课大战',
    instruction: '狂按 D！',
    durationMs: 5000,
    variant: 'final',
  },
  headwind: {
    id: 'headwind',
    title: '期末逆风',
    instruction: '按住 D 顶风前进！',
    durationMs: 7000,
    variant: 'final',
  },
  headwind_exam: {
    id: 'headwind_exam',
    title: '考前逆风',
    instruction: '按住 D 顶风前进！',
    durationMs: 7000,
    variant: 'exam',
  },
  hr_six: {
    id: 'hr_six',
    title: 'HR 的 6 秒',
    instruction: '按 D 通过，不按就淘汰',
    durationMs: 30000,
    variant: 'hr',
  },
  interview: {
    id: 'interview',
    title: '秋招面试',
    instruction: '按住 D 深呼吸，点击选项回答',
    durationMs: 30000,
    variant: 'interview',
  },
};

export const COURSE_GRAB = {
  durationMs: MINIGAME_DEFS.course_grab.durationMs,
  goodTaps: 26,
  easyTaps: 12,
  freezeMs: 500,
} as const;

export const HEADWIND = {
  durationMs: MINIGAME_DEFS.headwind.durationMs,
  distance: 300,
  startProgress: 40,
  playerSpeed: 95,
  baseWind: 60,
  studyFactor: 0.5,
  stayUpFactor: 6,
  minWind: 20,
  maxWind: 85,
} as const;

export function isMinigameId(value: string): value is MinigameId {
  return (
    value === 'course_grab' ||
    value === 'headwind' ||
    value === 'headwind_exam' ||
    value === 'hr_six' ||
    value === 'interview'
  );
}

export function minigameDef(id: string): MinigameDef {
  return isMinigameId(id) ? MINIGAME_DEFS[id] : MINIGAME_DEFS.course_grab;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 抢课：按最终按键次数判定 */
export function courseGrabOutcome(taps: number): CourseGrabOutcome {
  if (taps >= COURSE_GRAB.goodTaps) return 'good';
  if (taps >= COURSE_GRAB.easyTaps) return 'easy';
  return 'none';
}

export function courseGrabResult(outcome: CourseGrabOutcome): MinigameResult {
  if (outcome === 'good') {
    return {
      id: 'course_grab',
      outcome,
      score: COURSE_GRAB.goodTaps,
      feedback: '你抢到了想上的课，课表终于像样了一点。',
      effect: { attrs: { study: 5, mood: 2 }, flag: ['course_good'] },
    };
  }
  if (outcome === 'easy') {
    return {
      id: 'course_grab',
      outcome,
      score: COURSE_GRAB.easyTaps,
      feedback: '热门课没抢到，你捡了一门水课，心情倒是轻松。',
      effect: { attrs: { mood: 4, study: -2 }, flag: ['course_easy'] },
    };
  }
  return {
    id: 'course_grab',
    outcome,
    score: 0,
    feedback: '系统转圈到最后一秒，你什么都没抢到。',
    effect: { attrs: { mood: -4, study: -1 }, flag: ['course_none'] },
  };
}

/** 期末逆风：学业越高、熬夜越少，风越小 */
export function headwindWind(state: GameState, variant: MinigameVariant = 'final'): number {
  const study = state.attrs.study;
  const exp = state.attrs.exp;
  const stayUp = state.counters.stayUp ?? 0;
  if (variant === 'exam') {
    return Math.round(clamp(55 - study * 0.45 - exp * 0.15 + stayUp * 4, 15, 80));
  }
  return Math.round(
    clamp(
      HEADWIND.baseWind - study * HEADWIND.studyFactor + stayUp * HEADWIND.stayUpFactor,
      HEADWIND.minWind,
      HEADWIND.maxWind,
    ),
  );
}

export function headwindResult(
  pass: boolean,
  variant: MinigameVariant,
  progress: number,
): MinigameResult {
  const id: MinigameId = variant === 'exam' ? 'headwind_exam' : 'headwind';
  if (pass) {
    if (variant === 'exam') {
      return {
        id,
        outcome: 'pass',
        score: Math.round(progress),
        feedback: '考场门口的风没拦住你，你坐下来，把笔握稳。',
        effect: { attrs: { study: 4, mood: 5 }, flag: ['graduate_exam_pass'] },
      };
    }
    return {
      id,
      outcome: 'pass',
      score: Math.round(progress),
      feedback: '你顶着风雪走进考场，手还在抖，但至少坐下了。',
      effect: { attrs: { study: 3, mood: 4 }, flag: ['exam_pass'] },
    };
  }

  if (variant === 'exam') {
    return {
      id,
      outcome: 'fail',
      score: Math.round(progress),
      feedback: '你被风吹得站不稳，进考场时已经迟了。',
      effect: { attrs: { mood: -10, study: -2 }, flag: ['graduate_exam_fail'] },
    };
  }
  return {
    id,
    outcome: 'fail',
    score: Math.round(progress),
    feedback: '风把你吹回起点，这一科悬了。',
    effect: {
      attrs: { mood: -8, study: -3 },
      flag: ['failed_course'],
      counter: { failedCourses: 1 },
    },
  };
}

/**
 * HR 的 6 秒：玩家筛完虚构简历后，系统用自己的简历按数据规则过筛。
 * 判定只看经历与属性，与玩家前面按了几次 D 无关。
 */
export function hrSixResult(state: GameState, data: ResumeData): MinigameResult {
  const passed = isResumePassed(state, data.own.rule);
  const outcome = passed ? data.own.pass : data.own.fail;
  return {
    id: 'hr_six',
    outcome: passed ? 'pass' : 'fail',
    score: resumeScore(state, data.own.rule),
    feedback: outcome.feedback,
    effect: outcome.effect,
  };
}

/**
 * 模拟用简化规则：
 * 抢课按学业 / 能力计算好课概率；逆风按风力计算通过概率；
 * HR 直接用简历规则判定（需要传入简历数据）。
 */
export function simulateMinigame(
  id: string,
  state: GameState,
  rng: RNG,
  resumes?: ResumeData,
  interview?: InterviewData,
): MinigameResult {
  if (id === 'hr_six') {
    if (!resumes) throw new Error('simulateMinigame: hr_six 需要简历数据');
    return hrSixResult(state, resumes);
  }

  if (id === 'interview') {
    if (!interview) throw new Error('simulateMinigame: interview 需要面试数据');
    const outcome = simulateInterview(state, interview, rng);
    return {
      id: 'interview',
      outcome: outcome.grade === 'C' ? 'fail' : 'pass',
      score: outcome.score,
      feedback: `${outcome.title}：${outcome.feedback}`,
      effect: outcome.effect,
    };
  }

  if (id === 'course_grab') {
    const study = state.attrs.study;
    const skill = state.attrs.skill;
    const goodRate = clamp(0.15 + study * 0.006 + skill * 0.003, 0.05, 0.85);
    const roll = rng.next();
    const outcome: CourseGrabOutcome =
      roll < goodRate ? 'good' : roll < goodRate + 0.55 ? 'easy' : 'none';
    return courseGrabResult(outcome);
  }

  const variant: MinigameVariant = id === 'headwind_exam' ? 'exam' : 'final';
  const wind = headwindWind(state, variant);
  const passRate = clamp((HEADWIND.playerSpeed - wind - 10) / 45, 0.05, 0.95);
  const pass = rng.next() < passRate;
  const progress = pass ? HEADWIND.distance : Math.round(HEADWIND.startProgress + 40);
  return headwindResult(pass, variant, progress);
}
