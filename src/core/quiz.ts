/**
 * T10 学长的考题：抽题、打乱、判分、匿名存档。
 *
 * 单一事实来源：
 *   - pickQuiz 返回的 Quiz 对象包含打乱后的题序 + 每题打乱后的选项序。
 *   - 前测和复测共用同一个 Quiz 对象，各自只存 optionIds 数组。
 *   - 判分 gradeQuiz 只依赖 Quiz（correctId）和 optionIds，两边都走同一函数。
 *  → 不会出现"前测判分逻辑"和"复测判分逻辑"分叉漂移。
 */
import { RNG } from './rng';

export interface QuizQuestion {
  id: string;
  nodeId: string;
  sourceIds: string[];
  verified: boolean;
  prompt: string;
  disclaimer?: string;
  options: { id: string; text: string }[];
  correctId: string;
  explain: string;
}

export interface QuizDef {
  version: number;
  disclaimer: string;
  questions: QuizQuestion[];
}

/** 打乱后的一道题：题序变了、选项序变了，但每个选项仍带 originalId */
export interface ShuffledQuestion {
  original: QuizQuestion;
  /** 打乱后的选项数组，id 仍是 original.id */
  options: { id: string; text: string }[];
}

/** 打乱后的整套题（单一事实来源，前测复测共用） */
export interface Quiz {
  version: number;
  disclaimer: string;
  questions: ShuffledQuestion[];
  fallback: boolean;
}

/** 答题记录（只存选项 id 数组，题序/选项序由 Quiz 派生） */
export interface QuizRecord {
  /** 前测答题：长度 = 题数，每格是选项 id；skip 时为 null */
  optionIds: (string | null)[];
  /** 该轮的选择顺序（与 questions 一一对应） */
  order: number[];
  /** 分数（0～题数），由 gradeQuiz 派生 */
  score?: number;
  /** 是否跳过（整轮未作答） */
  skipped?: boolean;
}

export interface QuizRun {
  runId: string;
  timestamp: number;
  mode: 'quick' | 'full';
  major?: string;
  pre: QuizRecord | null;
  post: QuizRecord | null;
  version: number;
}

/** localStorage key，匿名、不上传 */
const LS_KEY = 'dkey-quiz-runs-v1';
const MAX_RUNS = 50; // 只保留最近 50 局，避免 localStorage 膨胀

/**
 * 从题库抽 count 道题，基于 seed 打乱题序和选项序。
 * verifiedOnly 默认 true，不够 count 道时自动降级用全部题并标记 fallback=true。
 */
export function pickQuiz(def: QuizDef, seed: number, count = 3, verifiedOnly = true): Quiz {
  const verified = def.questions.filter((q) => q.verified);
  let pool = verifiedOnly ? verified : def.questions;
  let fallback = false;

  // 不够 count → 降级
  if (verifiedOnly && verified.length < count) {
    pool = def.questions;
    fallback = true;
  }

  const rng = new RNG(seed ^ 0xa5a5a5a5); // 独立 hash，不污染主游戏 RNG
  const shuffled = [...pool];
  rng.shuffle(shuffled);
  const picked = shuffled.slice(0, count);

  return {
    version: def.version,
    disclaimer: def.disclaimer,
    fallback,
    questions: picked.map((q) => {
      const opts = [...q.options];
      rng.shuffle(opts);
      return { original: q, options: opts };
    }),
  };
}

/**
 * 判分：按 Quiz 里 correctId 对 optionIds。
 * 单一函数，前测复测都用这一个——不会分叉。
 */
export function gradeQuiz(quiz: Quiz, optionIds: (string | null)[]): { score: number; total: number; details: boolean[] } {
  let score = 0;
  const details: boolean[] = [];
  for (let i = 0; i < quiz.questions.length; i++) {
    const picked = optionIds[i];
    const correct = quiz.questions[i].original.correctId;
    const isCorrect = picked !== null && picked === correct;
    details.push(isCorrect);
    if (isCorrect) score += 1;
  }
  return { score, total: quiz.questions.length, details };
}

/** 匿名存档：追加到 localStorage，保留最近 MAX_RUNS 条 */
export function saveQuizRun(run: QuizRun): void {
  try {
    const existing = loadQuizRunsRaw();
    existing.push(run);
    // 按 timestamp 降序，只留最新 MAX_RUNS
    existing.sort((a, b) => b.timestamp - a.timestamp);
    const trimmed = existing.slice(0, MAX_RUNS);
    localStorage.setItem(LS_KEY, JSON.stringify(trimmed));
  } catch {
    // privacy mode / localStorage 满 → 静默跳过
  }
}

/** 读取 localStorage 里的所有匿名存档 */
export function loadQuizRuns(): QuizRun[] {
  return loadQuizRunsRaw();
}

/** 清空匿名存档（关于作品页提供按钮） */
export function clearQuizRuns(): void {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
}

function loadQuizRunsRaw(): QuizRun[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuizRun[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 导出给团队汇总用：版本 + 每局前测/复测分数 + 变化 */
export function buildQuizExport(): { version: number; runs: QuizRun[]; summary: { preAvg: number; postAvg: number; delta: number } } {
  const runs = loadQuizRuns();
  const scored = runs.filter((r) => r.pre?.score !== undefined && r.post?.score !== undefined);
  const preSum = scored.reduce((s, r) => s + (r.pre!.score ?? 0), 0);
  const postSum = scored.reduce((s, r) => s + (r.post!.score ?? 0), 0);
  const count = scored.length || 1; // 除零保护
  const preAvg = Number((preSum / count).toFixed(2));
  const postAvg = Number((postSum / count).toFixed(2));
  return {
    version: 1,
    runs,
    summary: { preAvg, postAvg, delta: Number((postAvg - preAvg).toFixed(2)) },
  };
}
