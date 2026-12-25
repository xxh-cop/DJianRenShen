/**
 * 简历生成与过筛判定：纯逻辑，不依赖 Phaser / DOM。
 *
 * 设计（T9）：
 *  - 同时从「静态 entries」和「走进过的机会 + resumeLine」生成简历条目
 *  - strong 条目 = 带数字/结果（HR 视线停留更久）
 *  - 视线停留算法：数字 > 结果词 > 有内容 > 空泛
 *  - getResumeCard() 给报告页渲染：{ lines, highlighted, missing, tip }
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
  tag: string;
  sections: ResumeSection[];
  verdict: ResumeVerdict;
  verdictText: string;
  analysis: string;
}

/** 机会对象里的 resumeLine（T9 步骤 1） */
export interface OpportunityResumeLine {
  /** 描述性文字（走进机会时如果没做"有结果"的选择） */
  plain: string;
  /** 带数字/结果的版本（走进机会时做了"有结果"的选择） */
  strong?: string;
  /** 不满足就不写这一行 */
  require?: Condition;
  /** 不满足就用 plain */
  strongIf?: Condition;
}

/** 从机会生成的动态简历条目 */
export interface DynamicResumeEntry {
  /** 机会 id（唯一） */
  opportunityId: string;
  /** 静态 section 名（按 kind 映射） */
  section: string;
  /** 选了 strong 还是 plain */
  text: string;
  /** 是否带数字/结果 */
  strong: boolean;
  /** 视线停留权重（内部用） */
  dwellWeight: number;
}

export interface OwnResumeEntryDef {
  id: string;
  section: string;
  time?: string;
  title: string;
  bullets: string[];
  require?: Condition;
}

export interface OwnResumeRule {
  threshold: number;
  minExp?: number;
  weights: Partial<Record<'study' | 'skill' | 'exp' | 'social' | 'mood', number>>;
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

export interface OwnResume {
  name: string;
  headline: string;
  education: string;
  sections: OwnResumeSection[];
  entryCount: number;
  empty: boolean;
  emptyHint: string;
  score: number;
  threshold: number;
  minExp: number;
  passed: boolean;
  verdictText: string;
  advice: string;
  /** T9：动态机会条目（strong 条目会被 HR 视线优先停） */
  dynamicEntries: DynamicResumeEntry[];
}

/** T9 步骤 4：报告页用的简历卡接口 */
export interface ResumeCard {
  /** 扁平简历行（教育背景 + 静态条目 + 动态机会条目） */
  lines: string[];
  /** strong 条目的行索引（从 0 开始） */
  highlighted: number[];
  /** 缺少的一项（"没有对口实习" / "没有量化成果" / "没有项目" / null） */
  missing: string | null;
  /** 1 条改写建议 */
  tip: string;
  /** 是否为空 */
  empty: boolean;
  /** 静态条目数 + 动态条目数 */
  entryCount: number;
}

// ═══════════════════════════════════════════════════════════
// T9 步骤 1：从机会生成动态条目
// ═══════════════════════════════════════════════════════════

/** 机会 kind → 简历 section 映射 */
const KIND_SECTION_MAP: Record<string, string> = {
  club: '校园经历',
  competition: '项目经历',
  intern: '实习经历',
  career: '求职进展',
  exam: '技能证书',
  postgrad: '深造经历',
  civil: '公考经历',
  life: '校园经历',
};

/**
 * 给定机会定义数组（带 resumeLine），返回 state 里走进过的机会对应的动态条目。
 * strong 判定：只要有 strong 文案就用 strong（走进=认真做了）；没 strong 回退 plain。
 */
export function dynamicEntriesFromOpportunities(
  state: GameState,
  opportunities: Array<{ id: string; kind: string; resumeLine?: OpportunityResumeLine }>,
): DynamicResumeEntry[] {
  const result: DynamicResumeEntry[] = [];
  for (const o of opportunities) {
    const takenFlag = `opt_${o.id}_taken`;
    if (!state.flags.includes(takenFlag)) continue;
    if (!o.resumeLine) continue;
    if (o.resumeLine.require && !check(o.resumeLine.require, state)) continue;

    const section = KIND_SECTION_MAP[o.kind] ?? '其他经历';
    const useStrong = Boolean(o.resumeLine.strong) &&
      (!o.resumeLine.strongIf || check(o.resumeLine.strongIf, state));
    const text = useStrong ? o.resumeLine.strong! : o.resumeLine.plain;

    result.push({
      opportunityId: o.id,
      section,
      text,
      strong: useStrong,
      dwellWeight: dwellWeightFor(text, useStrong),
    });
  }
  return result;
}

/** T9 步骤 2：视线停留权重算法 */
export function dwellWeightFor(text: string, explicitStrong: boolean): number {
  let w = 1;
  if (explicitStrong) w += 3; // 显式 strong 基础加分
  // 带数字（+2）：HR 喜欢可验证的结果
  if (/\d/.test(text)) w += 2;
  // 有"结果词"（+1）
  if (/\d+\s*(人|%|万|元|家|分|秒|次|篇|场|年|个月|天)/.test(text)) w += 1;
  // 有动词（"做了""完成""推动""带""运营""设计""从...到"）
  if (/(推动|完成|带|运营|设计|优化|从.*到|负责|跑了|拿到|进了)/.test(text)) w += 1;
  return w;
}

// ═══════════════════════════════════════════════════════════
// 静态条目辅助
// ═══════════════════════════════════════════════════════════

function onJobPath(state: GameState): boolean {
  return state.path === 'job' || state.path === 'free';
}

export function hasInternship(state: GameState): boolean {
  return onJobPath(state) && (state.flags.includes('internship') || state.flags.includes('internship_done'));
}

export function hasProject(state: GameState): boolean {
  return state.flags.includes('project_done') || state.attrs.skill >= 65
    || state.flags.includes('portfolio') || state.flags.includes('innovation_contest');
}

export function hasClub(state: GameState): boolean {
  return state.flags.includes('joined_club') || state.flags.includes('club_fair');
}

function fillTemplate(text: string, state: GameState, own: OwnResumeDef): string {
  const majorName = own.majorNames[state.major] ?? state.major;
  return text.replace(/\{name\}/g, state.name || '你').replace(/\{major\}/g, majorName);
}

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

function pickAdvice(state: GameState, own: OwnResumeDef, passed: boolean): string {
  if (passed) return own.advice.pass;
  if (!hasInternship(state)) return own.advice.noInternship;
  if (!hasProject(state)) return own.advice.noProject;
  if (own.rule.minExp !== undefined && state.attrs.exp < own.rule.minExp) return own.advice.lowExp;
  return own.advice.default;
}

/** 主要给动态条目 section 做聚合 */
function mergeDynamicIntoSections(
  sections: OwnResumeSection[],
  dynamic: DynamicResumeEntry[],
): OwnResumeSection[] {
  for (const d of dynamic) {
    let section = sections.find((s) => s.title === d.section);
    if (!section) {
      section = { title: d.section, entries: [] };
      sections.push(section);
    }
    section.entries.push({ title: d.text, bullets: [] });
  }
  return sections;
}

/** 把满足条件的经历拼成「你的简历」 —— T9 步骤 1 扩展 */
export function buildOwnResume(
  state: GameState,
  data: ResumeData,
  opportunities?: Array<{ id: string; kind: string; resumeLine?: OpportunityResumeLine }>,
): OwnResume {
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

  const dynamic = opportunities ? dynamicEntriesFromOpportunities(state, opportunities) : [];
  mergeDynamicIntoSections(sections, dynamic);

  const entryCount = active.length + dynamic.length;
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
    dynamicEntries: dynamic,
  };
}

// ═══════════════════════════════════════════════════════════
// T9 步骤 2 + 4：HR 视线停留 + getResumeCard 接口
// ═══════════════════════════════════════════════════════════

/** 把简历 sections 扁平化，并返回 strong 行索引 + 视线停留 top2 */
export function flattenResumeWithHighlight(resume: OwnResume): {
  lines: string[];
  highlighted: number[];
  topDwellIndices: number[];
} {
  const lines: string[] = [];
  const highlighted: number[] = [];
  const dwellWeights: number[] = [];
  const topDwellIndices: number[] = [];

  // 教育背景
  lines.push(resume.education);
  dwellWeights.push(0);

  // 静态条目
  for (const section of resume.sections) {
    if (section.entries.length === 0) continue;
    for (const entry of section.entries) {
      // dynamic 条目已经是 title = text；静态条目带 bullets
      const isDynamic = resume.dynamicEntries.some((d) => d.text === entry.title);
      lines.push(`${section.title} · ${entry.title}`);
      if (isDynamic) {
        const dyn = resume.dynamicEntries.find((d) => d.text === entry.title)!;
        if (dyn.strong) highlighted.push(lines.length - 1);
        dwellWeights.push(dyn.dwellWeight);
      } else {
        // 静态条目按标题里是否带数字粗估
        const w = /\d/.test(entry.title) ? 2 : 1;
        dwellWeights.push(w);
      }
    }
  }

  // top2 dwell
  const indexed = dwellWeights.map((w, i) => ({ w, i }));
  indexed.sort((a, b) => b.w - a.w);
  topDwellIndices.push(indexed[0]?.i ?? -1);
  topDwellIndices.push(indexed[1]?.i ?? -1);

  return { lines, highlighted, topDwellIndices };
}

/** T9 步骤 2：HR 视线停留后的分析 —— 缺了什么 + 改写建议 */
export function analyzeResumeGap(state: GameState, resume: OwnResume): { missing: string | null; tip: string } {
  // 按优先级查"最关键的缺口"
  if (resume.entryCount === 0) return { missing: '简历几乎是空的', tip: '先把走进过的经历一条一条写下来，哪怕很小' };

  const hasIntern = resume.sections.some((s) => s.title === '实习经历');
  const hasStrong = resume.dynamicEntries.some((d) => d.strong);
  const hasClub = resume.sections.some((s) => s.title === '校园经历');
  const hasCert = resume.sections.some((s) => s.title === '技能证书');

  if (!hasIntern && (state.path === 'job' || state.path === 'free')) {
    return { missing: '没有对口实习', tip: '实习哪怕 2 个月也算数，重点写你做了什么、带来了什么结果' };
  }
  if (!hasStrong) {
    return { missing: '没有量化成果', tip: '把"做了项目"改成"做了项目，上线 4 个月注册 2000 人"——数字会让 HR 停下来' };
  }
  if (!hasClub && !hasCert) {
    return { missing: '校园经历一片空白', tip: '加入一个社团或考一个证书，至少让 HR 看到你在做事' };
  }
  if (!hasCert && state.attrs.study < 50) {
    return { missing: '没有技能证明', tip: '英语六级或一个相关证书都能让简历多一个关键词' };
  }

  return { missing: null, tip: '有经历、有结果，面试机会到手。面试时把项目讲成「问题—动作—结果」就行' };
}

/** T9 步骤 4：报告页用的统一接口 */
export function getResumeCard(
  state: GameState,
  data: ResumeData,
  opportunities?: Array<{ id: string; kind: string; resumeLine?: OpportunityResumeLine }>,
): ResumeCard {
  const resume = buildOwnResume(state, data, opportunities);
  const { lines, highlighted } = flattenResumeWithHighlight(resume);
  const { missing, tip } = analyzeResumeGap(state, resume);
  return {
    lines,
    highlighted,
    missing,
    tip,
    empty: resume.empty,
    entryCount: resume.entryCount,
  };
}

// ═══════════════════════════════════════════════════════════
// T9 步骤 3：面试模板第一题
// ═══════════════════════════════════════════════════════════

/** 从 strong 条目里选一条，作为面试第一题的模板 */
export function pickInterviewFirstQuestion(
  state: GameState,
  opportunities: Array<{ id: string; kind: string; resumeLine?: OpportunityResumeLine }>,
): { question: string; fallback: boolean } {
  const dynamic = dynamicEntriesFromOpportunities(state, opportunities);
  const strong = dynamic.filter((d) => d.strong);
  if (strong.length === 0) {
    return {
      question: '说说你简历上最能代表你的一段经历吧。',
      fallback: true,
    };
  }
  // 取 dwellWeight 最高的那条
  strong.sort((a, b) => b.dwellWeight - a.dwellWeight);
  const picked = strong[0];
  return {
    question: `你简历上写了「${picked.text}」，具体说说你做了什么？`,
    fallback: false,
  };
}
