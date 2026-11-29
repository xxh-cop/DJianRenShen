/**
 * 简历生成与过筛判定：纯逻辑，不依赖 Phaser / DOM。
 * 四份虚构简历和「你的简历」的文案都在 data/resumes.json，
 * 这里只负责按 history / flags / 属性筛选条目、算分和给建议。
 */
import { check } from './conditions';
import type { Condition, Effect, GameState } from './types';

export type ResumeVerdict = 'pass' | 'reject';

export interface ResumeSection {
  title: string;
  lines: string[];
}

/** 招聘会上展示的虚构简历 */
export interface FictionalResume {
  id: string;
  name: string;
  headline: string;
  /** 一句话特点，结算页和卡片角标都用它 */
  tag: string;
  sections: ResumeSection[];
  /** HR 的真实结论 */
  verdict: ResumeVerdict;
  /** 结论的一句话理由 */
  verdictText: string;
  /** 给玩家的简历建议 */
  analysis: string;
}

/** 「你的简历」里一条可解锁的经历 */
export interface OwnResumeEntryDef {
  id: string;
  section: string;
  time?: string;
  title: string;
  bullets: string[];
  /** 满足条件才出现在简历上 */
  require?: Condition;
}

export interface OwnResumeRule {
  threshold: number;
  minExp?: number;
  /** 属性加权分 */
  weights: Partial<Record<'study' | 'skill' | 'exp' | 'social' | 'mood', number>>;
  /** 特定经历的加分，避免「有实习」和「没实习」只看属性 */
  flagBonus: Record<string, number>;
  maxFlagBonus?: number;
}

export interface OwnResumeDef {
  headline: string;
  education: string;
  emptyHint: string;
  majorNames: Record<string, string>;
  rule: OwnResumeRule;
  pass: { effect: Effect; feedback: string };
  fail: { effect: Effect; feedback: string };
  advice: {
    pass: string;
    noInternship: string;
    lowExp: string;
    noProject: string;
    default: string;
  };
  entries: OwnResumeEntryDef[];
}

export interface ResumeData {
  fictional: FictionalResume[];
  own: OwnResumeDef;
}

export interface OwnResumeEntry {
  time?: string;
  title: string;
  bullets: string[];
}

export interface OwnResumeSection {
  title: string;
  entries: OwnResumeEntry[];
}

/** 生成后的「你的简历」 */
export interface OwnResume {
  name: string;
  headline: string;
  education: string;
  sections: OwnResumeSection[];
  entryCount: number;
  /** 经历太少时，简历上就是大片空白 */
  empty: boolean;
  emptyHint: string;
  score: number;
  threshold: number;
  minExp: number;
  passed: boolean;
  verdictText: string;
  advice: string;
}

/** 是否在历史里做过某个事件（兼容没有 history 的旧存档） */
function hasEvent(state: GameState, eventId: string): boolean {
  return (
    state.seenEvents.includes(eventId) ||
    state.history.some((entry) => entry.event === eventId)
  );
}

/** 就业 / 自由方向才算真正去实习过 */
function onJobPath(state: GameState): boolean {
  return state.path === 'job' || state.path === 'free';
}

export function hasInternship(state: GameState): boolean {
  return onJobPath(state) && (state.flags.includes('internship_done') || hasEvent(state, 'city_internship_first'));
}

export function hasProject(state: GameState): boolean {
  return state.flags.includes('project_done') || state.attrs.skill >= 65;
}

export function hasClub(state: GameState): boolean {
  return state.flags.includes('joined_club');
}

function fillTemplate(text: string, state: GameState, own: OwnResumeDef): string {
  const majorName = own.majorNames[state.major] ?? state.major;
  return text.replace(/\{name\}/g, state.name || '你').replace(/\{major\}/g, majorName);
}

/** 按数据里的权重算过筛分：属性加权 + 经历加分 */
export function resumeScore(state: GameState, rule: OwnResumeRule): number {
  let score = 0;
  for (const [key, weight] of Object.entries(rule.weights)) {
    score += (state.attrs[key as keyof GameState['attrs']] ?? 0) * (weight ?? 0);
  }
  let bonus = 0;
  for (const [flag, value] of Object.entries(rule.flagBonus)) {
    if (state.flags.includes(flag)) bonus += value;
  }
  score += Math.min(bonus, rule.maxFlagBonus ?? Number.POSITIVE_INFINITY);
  return Math.round(score);
}

export function isResumePassed(state: GameState, rule: OwnResumeRule): boolean {
  if (rule.minExp !== undefined && state.attrs.exp < rule.minExp) return false;
  return resumeScore(state, rule) >= rule.threshold;
}

/** 根据「缺了什么」给出可执行的建议 */
function pickAdvice(state: GameState, own: OwnResumeDef, passed: boolean): string {
  if (passed) return own.advice.pass;
  if (!hasInternship(state)) return own.advice.noInternship;
  if (!hasProject(state)) return own.advice.noProject;
  if (own.rule.minExp !== undefined && state.attrs.exp < own.rule.minExp) return own.advice.lowExp;
  return own.advice.default;
}

/** 把满足条件的经历拼成「你的简历」 */
export function buildOwnResume(state: GameState, data: ResumeData): OwnResume {
  const own = data.own;
  const active = own.entries.filter((def) => !def.require || check(def.require, state));
  const sections: OwnResumeSection[] = [];
  for (const def of active) {
    let section = sections.find((item) => item.title === def.section);
    if (!section) {
      section = { title: def.section, entries: [] };
      sections.push(section);
    }
    section.entries.push({ time: def.time, title: def.title, bullets: def.bullets });
  }

  const entryCount = active.length;
  const score = resumeScore(state, own.rule);
  const passed = isResumePassed(state, own.rule);
  return {
    name: state.name || '你',
    headline: fillTemplate(own.headline, state, own),
    education: fillTemplate(own.education, state, own),
    sections,
    entryCount,
    empty: entryCount === 0,
    emptyHint: own.emptyHint,
    score,
    threshold: own.rule.threshold,
    minExp: own.rule.minExp ?? 0,
    passed,
    verdictText: passed
      ? '6 秒里，HR 看到了具体做过的事。'
      : '6 秒里，HR 没找到能记住的东西。',
    advice: pickAdvice(state, own, passed),
  };
}
