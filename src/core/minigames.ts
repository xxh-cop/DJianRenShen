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

export type MinigameId = 'course_grab' | 'headwind' | 'headwind_exam' | 'headwind_civil_exam' | 'hr_six' | 'interview';
export type MinigameVariant = 'final' | 'exam' | 'civil' | 'hr' | 'interview';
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
    instruction: '连续点按 D / 右半屏，稳住节奏冲进考场！',
    durationMs: 10000,
    variant: 'final',
  },
  headwind_exam: {
    id: 'headwind_exam',
    title: '考研考场逆风',
    instruction: '连续点按 D / 右半屏，别被风推回去！',
    durationMs: 12000,
    variant: 'exam',
  },
  headwind_civil_exam: {
    id: 'headwind_civil_exam',
    title: '国考考场逆风',
    instruction: '连续点按 D / 右半屏，攥紧准考证冲进去！',
    durationMs: 14000,
    variant: 'civil',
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
    instruction: '选一句回答；太紧张时点深呼吸，只有 3 次',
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

/**
 * 逆风的单位是「进度点 / 秒」。
 * 一次有效点击提供 tapImpulse 的前冲，风每秒持续把人往回推 wind；
 * 因此稳定节奏 r（次/秒）下的净速度 = r * tapImpulse - wind。
 * 参数推导见 docs/balance/headwind.md。
 */
export const HEADWIND = {
  distance: 100,
  startProgress: 40,
  tapImpulse: 3.6,
  /** 风阻上限：即使学业很低、熬夜很多，也不能超过理论可完成的 9 次/秒 */
  maxWind: 20,
  minWind: 6,
  /** 稳态及格所需净速度：(100 - 40) / 10s = 6/s */
  targetNetSpeed: 6,
  stayUpThreshold: 3,
  sleepyWindowMs: 600,
  /** exercise≥3 时犯困时长 ×0.5，且出现次数减少 */
  fitExercise: 3,
  fitSleepyMul: 0.5,
} as const;

export interface HeadwindSpec {
  variant: 'final' | 'exam' | 'civil';
  durationMs: number;
  wind: number;
  /** 起跑时的进度（背了重点会往前挪） */
  startProgress: number;
  /** 完成所需的参考点击频率（次/秒，含犯困补偿） */
  requiredTapsPerSecond: number;
  sleepyWindows: Array<{ startMs: number; endMs: number }>;
}

interface HeadwindPrepFlags {
  errors: boolean;
  focus: boolean;
  sleep: boolean;
}

/** 昨晚的选择：期末用 final_prep_*，考研和国考用 exam_prep_* */
function headwindPrepFlags(state: GameState, variant: MinigameVariant): HeadwindPrepFlags {
  if (variant === 'final') {
    return {
      errors: state.flags.includes('final_prep_errors'),
      focus: state.flags.includes('final_prep_focus'),
      sleep: state.flags.includes('final_prep_sleep'),
    };
  }
  return {
    errors: state.flags.includes('exam_prep_errors'),
    focus: state.flags.includes('exam_prep_focus'),
    sleep: state.flags.includes('exam_prep_sleep'),
  };
}

/** 起跑进度：背了重点 +15，否则保持默认起点 */
export function headwindStartProgress(state: GameState, variant: MinigameVariant = 'final'): number {
  const prep = headwindPrepFlags(state, variant);
  return HEADWIND.startProgress + (prep.focus ? 15 : 0);
}

/** 学业与备考计数共同决定风阻；exercise 只缩短犯困窗口，不直接降低风力；
 *  互助小组 study_group 同时减 wind 和减犯困（T13 步骤 3）；
 *  过了错题风阻 -3，可以和互助小组叠加。 */
export function headwindWind(state: GameState, variant: MinigameVariant = 'final'): number {
  const study = state.attrs.study;
  const stayUp = state.counters.stayUp ?? 0;
  const exercise = state.counters.exercise ?? 0;
  // T13 步骤 3：期末互助小组 → 风阻 -1.5
  const coop = state.flags.includes('opt_study_group_taken') ? 1.5 : 0;
  const prepErrors = headwindPrepFlags(state, variant).errors ? 3 : 0;
  if (variant === 'exam') {
    const prep = state.counters.examPrep ?? 0;
    return clamp(
      Math.round(17 - study * 0.07 + stayUp * 0.9 - prep * 1.5 - coop - prepErrors),
      6,
      21,
    );
  }
  return clamp(
    Math.round(15.5 - study * 0.075 + stayUp * 1.6 - Math.min(exercise, 5) * 0.25 - coop - prepErrors),
    HEADWIND.minWind,
    HEADWIND.maxWind,
  );
}

/**
 * 由属性反推设计目标频率：
 * 学业 30 / 熬夜 3 → 约 7 次/秒；学业 70 / 熬夜 0 → 约 4.5 次/秒；
 * 所有人都被限制在 9 次/秒以内。
 */
export function headwindTargetTapsPerSecond(
  state: GameState,
  variant: MinigameVariant = 'final',
): number {
  const wind = headwindWind(state, variant);
  const duration = variant === 'exam' ? 12 : 10;
  const remaining = HEADWIND.distance - headwindStartProgress(state, variant);
  const base = (remaining / duration + wind) / HEADWIND.tapImpulse;
  // 犯困会吞掉一部分点击时间；按犯困总时长补偿，最多 +0.65 次/秒。
  const sleepySeconds = headwindSleepyCount(state, variant) * 0.6 * (state.counters.exercise >= 3 ? 0.5 : 1);
  const compensation = Math.min(0.65, (sleepySeconds / duration) * base);
  return clamp(Math.round((base + compensation) * 10) / 10, 3.2, 9);
}

export function headwindSleepyCount(state: GameState, variant: MinigameVariant = 'final'): number {
  const stayUp = state.counters.stayUp ?? 0;
  const prep = headwindPrepFlags(state, variant);
  // 选过（任意一项）但没选睡觉：多 2 次犯困；三个标记都没有（旧存档）不加。
  const prepPenalty = (prep.errors || prep.focus || prep.sleep) && !prep.sleep ? 2 : 0;
  if (stayUp < HEADWIND.stayUpThreshold) return prepPenalty;
  // civil 考场压力最大，犯困次数 +1；exam（考研）次之；final 期末最少
  const vBoost = variant === 'civil' ? 1 : variant === 'exam' ? 0 : 0;
  const base = stayUp >= 6 ? (variant === 'final' ? 3 : 4) : variant === 'final' ? 2 : 3;
  return Math.max(1, base + vBoost - (state.counters.exercise >= HEADWIND.fitExercise ? 1 : 0)) + prepPenalty;
}

export interface HeadwindPrepLine {
  ok: boolean;
  text: string;
}

/** 考场说明页展示的三条“昨晚”提示：每条带 ✓ / ✗ 与说明。 */
export function headwindPrepLines(state: GameState, variant: MinigameVariant = 'final'): HeadwindPrepLine[] {
  const prep = headwindPrepFlags(state, variant);
  return [
    {
      ok: prep.errors,
      text: prep.errors ? '过了错题：风小了' : '错题没看：风大',
    },
    {
      ok: prep.focus,
      text: prep.focus ? '背了重点：起点靠前' : '重点没背：起点靠后',
    },
    {
      ok: prep.sleep,
      text: prep.sleep ? '睡够了：不犯困' : '没睡够：会犯困',
    },
  ];
}

/** 用传入 RNG 生成犯困窗口；core 模拟与画面共用同一序列，保证可复现。 */
export function createHeadwindSpec(
  state: GameState,
  variant: 'final' | 'exam' | 'civil',
  rng: RNG,
): HeadwindSpec {
  const durationMs = variant === 'civil' ? 14000 : variant === 'exam' ? 12000 : 10000;
  const count = headwindSleepyCount(state, variant);
  const windowMs = Math.round(
    HEADWIND.sleepyWindowMs * (state.counters.exercise >= HEADWIND.fitExercise ? HEADWIND.fitSleepyMul : 1),
  );
  const windows: Array<{ startMs: number; endMs: number }> = [];
  const usableStart = 1300;
  const usableEnd = durationMs - 900;
  const cell = (usableEnd - usableStart) / Math.max(1, count);
  for (let index = 0; index < count; index++) {
    const cellStart = usableStart + cell * index;
    const latestStart = cellStart + cell - windowMs;
    const startMs = Math.round(
      rng.int(Math.round(cellStart), Math.max(Math.round(cellStart), Math.round(latestStart))),
    );
    windows.push({ startMs, endMs: startMs + windowMs });
  }
  return {
    variant,
    durationMs,
    wind: headwindWind(state, variant),
    startProgress: headwindStartProgress(state, variant),
    requiredTapsPerSecond: headwindTargetTapsPerSecond(state, variant),
    sleepyWindows: windows,
  };
}

/** 当前时刻是否处于犯困窗口（毫秒）。 */
export function isHeadwindSleepyAt(spec: HeadwindSpec, elapsedMs: number): boolean {
  return spec.sleepyWindows.some((window) => elapsedMs >= window.startMs && elapsedMs < window.endMs);
}

export interface HeadwindRunState {
  progress: number;
  elapsedMs: number;
  taps: number;
  validTaps: number;
  rejectedSleepyTaps: number;
  status: 'running' | 'pass' | 'fail';
}

export function createHeadwindRun(start: number | HeadwindSpec = HEADWIND.startProgress): HeadwindRunState {
  const startProgress = typeof start === 'number' ? start : start.startProgress;
  return {
    progress: startProgress,
    elapsedMs: 0,
    taps: 0,
    validTaps: 0,
    rejectedSleepyTaps: 0,
    status: 'running',
  };
}

/**
 * 推进一帧。只使用 delta，不依赖帧率。
 * 回到 0、超时未到 100 均为 fail；到 100 立即 pass。
 */
export function advanceHeadwind(
  run: HeadwindRunState,
  spec: HeadwindSpec,
  deltaMs: number,
): HeadwindRunState {
  if (run.status !== 'running') return run;
  // 风阻按真实 delta 积分，低帧率下速度也一致；切后台导致的超大 delta
  // 会如实结算为被风吹回 / 超时，不做帧率相关的截断。
  const dt = Math.max(0, deltaMs) / 1000;
  run.elapsedMs += deltaMs;
  run.progress = clamp(run.progress - spec.wind * dt, 0, HEADWIND.distance);
  if (run.progress <= 0) {
    run.progress = 0;
    run.status = 'fail';
    return run;
  }
  if (run.progress >= HEADWIND.distance) {
    run.progress = HEADWIND.distance;
    run.status = 'pass';
    return run;
  }
  if (run.elapsedMs >= spec.durationMs) {
    run.status = run.progress >= HEADWIND.distance ? 'pass' : 'fail';
  }
  return run;
}

/**
 * 一次有效点击。键盘 repeat=false 与右半屏 pointerdown 才调用；
 * 犯困时点击记录为无效，不提供前冲。
 */
export function tapHeadwind(run: HeadwindRunState, spec: HeadwindSpec, atMs: number): boolean {
  if (run.status !== 'running') return false;
  run.taps += 1;
  if (isHeadwindSleepyAt(spec, atMs)) {
    run.rejectedSleepyTaps += 1;
    return false;
  }
  run.validTaps += 1;
  run.progress = Math.min(HEADWIND.distance, run.progress + HEADWIND.tapImpulse);
  if (run.progress >= HEADWIND.distance) run.status = 'pass';
  return true;
}

/**
 * 模拟用通过率：把「属性 → 稳定节奏」折成一次概率判定。
 * discipline 是机器人策略的自律系数（卷王 1.28、躺平 0.70），
 * 只影响估算，不参与真实小游戏。
 */
export function headwindPassChance(
  state: GameState,
  variant: MinigameVariant = 'final',
  discipline = 1,
): number {
  const study = state.attrs.study;
  const mood = state.attrs.mood;
  const stayUp = Math.min(8, state.counters.stayUp ?? 0);
  const exercise = Math.min(5, state.counters.exercise ?? 0);
  const focus = clamp(0.58 + study * 0.002 + mood * 0.0015 + exercise * 0.03 - stayUp * 0.025, 0.35, 0.95);
  const sustainableTaps = 8.6 * focus * (0.9 + discipline * 0.1);
  const required = headwindTargetTapsPerSecond(state, variant);
  const margin = sustainableTaps - required;
  return clamp(0.68 + 0.16 * margin + (discipline - 1) * 0.55, 0.05, 0.99);
}

export function isMinigameId(value: string): value is MinigameId {
  return (
    value === 'course_grab' ||
    value === 'headwind' ||
    value === 'headwind_exam' ||
    value === 'headwind_civil_exam' ||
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

export function headwindResult(
  pass: boolean,
  variant: MinigameVariant,
  progress: number,
): MinigameResult {
  const id: MinigameId = variant === 'exam'
    ? 'headwind_exam'
    : variant === 'civil'
      ? 'headwind_civil_exam'
      : 'headwind';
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
    if (variant === 'civil') {
      return {
        id,
        outcome: 'pass',
        score: Math.round(progress),
        feedback: '你顶住风走进国考考场，行测和申论都写到了最后一行。',
        effect: { attrs: { study: 4, mood: 5 }, flag: ['civil_exam_pass'] },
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
  if (variant === 'civil') {
    return {
      id,
      outcome: 'fail',
      score: Math.round(progress),
      feedback: '风把你的答题节奏打乱了，最后一道大题没写完。',
      effect: { attrs: { mood: -10, study: -2 }, flag: ['civil_exam_fail'] },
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
  discipline = 1,
  interviewMode: 'best' | 'random' | 'worst' = 'best',
): MinigameResult {
  if (id === 'hr_six') {
    if (!resumes) throw new Error('simulateMinigame: hr_six 需要简历数据');
    return hrSixResult(state, resumes);
  }

  if (id === 'interview') {
    if (!interview) throw new Error('simulateMinigame: interview 需要面试数据');
    const outcome = simulateInterview(state, interview, rng, interviewMode);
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

  const variant: MinigameVariant = id === 'headwind_exam'
    ? 'exam'
    : id === 'headwind_civil_exam'
      ? 'civil'
      : 'final';
  const passRate = headwindPassChance(state, variant, discipline);
  const pass = rng.next() < passRate;
  const progress = pass ? HEADWIND.distance : Math.round(headwindStartProgress(state, variant) + 12);
  return headwindResult(pass, variant, progress);
}
