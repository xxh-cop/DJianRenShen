/**
 * 剧情数据校验：npm run validate
 * 数据正确时退出码 0，有错误时逐条打印并退出 1。
 */
import { readFileSync } from 'node:fs';
import { createBaseState } from '../src/core/state';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { Condition, GameState, LocalizedText } from '../src/core/types';

interface RawOption {
  id: string;
  text: string;
  tags?: string[];
  effect?: {
    schedule?: { event: string; year: number; term: string; scene: string };
    [key: string]: unknown;
  };
}

interface RawEvent {
  id: string;
  type?: string;
  title?: LocalizedText;
  text?: LocalizedText;
  options?: RawOption[];
  maxOptions?: number;
  when?: Condition;
  require?: Condition;
  trigger?: Condition;
  timeLimit?: number;
  timeoutOption?: string;
  romanceWeight?: Record<string, number>;
  source?: string;
  key?: { replay?: string; ifNot?: string };
}

interface RawScene {
  id: string;
}

interface RawTimelineScene {
  scene: string;
  fixed: { at: number; event: string }[];
  slots?: number;
  when?: Condition;
}

interface RawSegment {
  year: number;
  term: string;
  scenes: RawTimelineScene[];
}

interface RawResumeData {
  fictional: {
    id: string;
    name: string;
    headline: string;
    tag: string;
    sections: { title: string; lines: string[] }[];
    verdict: string;
    verdictText: string;
    analysis: string;
  }[];
  own: {
    headline: string;
    education: string;
    emptyHint: string;
    majorNames: Record<string, string>;
    rule: {
      threshold: number;
      minExp?: number;
      weights: Record<string, number>;
      flagBonus: Record<string, number>;
    };
    entries: {
      id: string;
      section: string;
      title: string;
      bullets: string[];
      require?: Condition;
    }[];
    advice: Record<string, string>;
  };
}

interface RawInterviewOption {
  id: string;
  label: string;
  score: number;
  tension?: number;
  require?: Condition;
  lockedHint?: string;
  tip: string;
}

interface RawInterviewQuestion {
  id: string;
  kind: string;
  paths: string[];
  major: string;
  ask: string;
  followUp?: { if: Condition; ask: string };
  options: RawInterviewOption[];
}

interface RawInterviewData {
  config: {
    rounds: number;
    tensionStart: number;
    slipAt: number;
    breathePerSecond: number;
    slip: { label: string; score: number; tension: number; tip: string };
    grades: Record<string, { minScore: number; flag: string; title: string; feedback: string; advice: string }>;
  };
  questions: RawInterviewQuestion[];
}

interface RawRoommateOutcome {
  id: string;
  name: string;
  text: string;
  priority: number;
  condition?: Condition;
  always?: boolean;
}

interface RawRoommate {
  id: string;
  name: string;
  outcomes: RawRoommateOutcome[];
}

interface RawRoommateData {
  roommates: RawRoommate[];
  events: RawEvent[];
}

interface RawBubbleGroup {
  scenes?: string[];
  years?: number[];
  emo?: boolean;
  lines: string[];
}

interface RawBubbleData {
  passersby: RawBubbleGroup[];
  inner: { tier: string; lines: string[] }[];
}

interface RawAdviceCard {
  id: string;
  category: string;
  advice: string;
  how: string;
  where: string;
  condition?: Condition;
  priority?: number;
}

interface RawTitle {
  id: string;
  name: string;
  rarity: number;
  desc: string;
  condition?: Condition;
  always?: boolean;
}

interface RawReportData {
  threeYears: Record<string, string>;
  shareQuotes: Record<string, string>;
  smallTasks: string[];
}

interface RawFarewellData {
  length: number;
  walkSpeed: number;
  cast: {
    id: string;
    name: string;
    role: string;
    side: string;
    threshold: number;
    orFlag?: string;
    lines: string[];
    afterstory?: string;
  }[];
  crush: {
    threshold: number;
    lines: string[];
    together: string;
    friend: string;
    pursuing: string;
    missed: string;
  };
  single: string;
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const scenes = load<{ scenes: RawScene[] }>('../src/data/scenes.json').scenes;
const timeline = load<{ segments: RawSegment[] }>('../src/data/timeline.json');
const requiredEvents = load<{ events: RawEvent[] }>('../src/data/events/required.json').events;
const randomEvents = load<{ events: RawEvent[] }>('../src/data/events/test.json').events;
const campusEvents = load<{ events: RawEvent[] }>('../src/data/events/campus.json').events;
const cityEvents = load<{ events: RawEvent[] }>('../src/data/events/city.json').events;
const payoffEvents = load<{ events: RawEvent[] }>('../src/data/events/payoff.json').events;
const crushEvents = load<{ events: RawEvent[] }>('../src/data/chains/crush.json').events;
const endings = load<{ endings: { id: string; priority: number; always?: boolean }[] }>(
  '../src/data/endings.json',
).endings;
const resumes = load<RawResumeData>('../src/data/resumes.json');
const interview = load<RawInterviewData>('../src/data/interview.json');
const majors = load<{ majors: { id: string }[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: { id: string }[] }>('../src/data/traits.json').traits;
const roommates = load<RawRoommateData>('../src/data/chains/roommates.json');
const majorComputerEvents = load<{ events: RawEvent[] }>(
  '../src/data/events/major_computer.json',
).events;
const majorFinanceEvents = load<{ events: RawEvent[] }>(
  '../src/data/events/major_finance.json',
).events;
const majorMedicineEvents = load<{ events: RawEvent[] }>(
  '../src/data/events/major_medicine.json',
).events;
const majorArtEvents = load<{ events: RawEvent[] }>(
  '../src/data/events/major_art.json',
).events;
const seniorEvents = load<{ events: RawEvent[] }>(
  '../src/data/chains/senior.json',
).events;
const crushBEvents = load<{ events: RawEvent[] }>(
  '../src/data/chains/crush_b.json',
).events;
const crushCEvents = load<{ events: RawEvent[] }>(
  '../src/data/chains/crush_c.json',
).events;
const extraChainEvents = load<{ events: RawEvent[] }>(
  '../src/data/chains/extra_chains.json',
).events;
const bubbles = load<RawBubbleData>('../src/data/bubbles.json');
const advice = load<{ cards: RawAdviceCard[] }>('../src/data/advice.json').cards;
const titles = load<{ titles: RawTitle[] }>('../src/data/titles.json').titles;
const report = load<RawReportData>('../src/data/report.json');
const farewell = load<RawFarewellData>('../src/data/farewell.json');

const errors: string[] = [];
const sceneIds = new Set(scenes.map((scene) => scene.id));
const majorIds = new Set(majors.map((major) => major.id));
const eventIds = new Set<string>();
const allEvents = [
  ...requiredEvents,
  ...randomEvents,
  ...campusEvents,
  ...cityEvents,
  ...payoffEvents,
  ...crushEvents,
  ...roommates.events,
  ...majorComputerEvents,
  ...majorFinanceEvents,
  ...majorMedicineEvents,
  ...majorArtEvents,
  ...seniorEvents,
  ...crushBEvents,
  ...crushCEvents,
  ...extraChainEvents,
];
const ROMANCES = ['active', 'open', 'self'];
const IDEAL_TYPES = ['progress', 'fun', 'gentle', 'none'];
const CATEGORIES = ['学习', '社交', '生活', '搞笑', '防坑', '求职'];
const CONTENT_EVENTS = [...campusEvents, ...cityEvents, ...payoffEvents];
const contentIds = new Set(CONTENT_EVENTS.map((event) => event.id));

/** 递归检查条件里的枚举值，避免写错 romance / idealType / path / scene */
function checkCondition(cond: Condition | undefined, eventId: string): void {
  if (!cond || typeof cond !== 'object') return;
  const record = cond as Record<string, unknown>;
  if (Array.isArray(record.all)) record.all.forEach((item) => checkCondition(item as Condition, eventId));
  if (Array.isArray(record.any)) record.any.forEach((item) => checkCondition(item as Condition, eventId));
  if (record.not) checkCondition(record.not as Condition, eventId);

  if (record.romance !== undefined) {
    const list = Array.isArray(record.romance) ? record.romance : [record.romance];
    for (const value of list) {
      if (!ROMANCES.includes(String(value))) {
        errors.push(`事件 ${eventId} 的 romance 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.idealType !== undefined) {
    const list = Array.isArray(record.idealType) ? record.idealType : [record.idealType];
    for (const value of list) {
      if (!IDEAL_TYPES.includes(String(value))) {
        errors.push(`事件 ${eventId} 的 idealType 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.path !== undefined) {
    const list = Array.isArray(record.path) ? record.path : [record.path];
    for (const value of list) {
      if (!['job', 'study', 'civil', 'free'].includes(String(value))) {
        errors.push(`事件 ${eventId} 的 path 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.scene !== undefined) {
    const list = Array.isArray(record.scene) ? record.scene : [record.scene];
    for (const value of list) {
      if (typeof value === 'string' && !sceneIds.has(value)) {
        errors.push(`事件 ${eventId} 引用了不存在的场景：${value}`);
      }
    }
  }
  if (record.major !== undefined) {
    const list = Array.isArray(record.major) ? record.major : [record.major];
    for (const value of list) {
      if (!majorIds.has(String(value))) {
        errors.push(`事件 ${eventId} 的 major 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.year !== undefined) {
    const list = Array.isArray(record.year) ? record.year : [record.year];
    for (const value of list) {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 4) {
        errors.push(`事件 ${eventId} 的 year 条件不合法：${String(value)}`);
      }
    }
  }
}

function textLength(value: LocalizedText | undefined): { max: number; text: string } {
  if (value === undefined) return { max: 0, text: '' };
  if (typeof value === 'string') return { max: [...value].length, text: value };
  const keys = Object.keys(value);
  const lengths = keys.map((key) => [...value[key]].length);
  return { max: Math.max(0, ...lengths), text: value.default ?? value[keys[0]] ?? '' };
}

if (requiredEvents.length !== 18) {
  errors.push(`必经事件应为 18 个，当前 ${requiredEvents.length} 个`);
}
if (campusEvents.length !== 20) {
  errors.push(`校内共享事件应为 20 个，当前 ${campusEvents.length} 个`);
}
if (cityEvents.length !== 15) {
  errors.push(`校外共享事件应为 15 个，当前 ${cityEvents.length} 个`);
}
if (payoffEvents.length < 3) {
  errors.push(`伏笔兑现事件至少 3 个，当前 ${payoffEvents.length} 个`);
}

for (const event of allEvents) {
  if (eventIds.has(event.id)) {
    errors.push(`事件 id 重复：${event.id}`);
  }
  eventIds.add(event.id);

  if (event.type !== undefined && !['fixed', 'random', 'chain', 'payoff'].includes(event.type)) {
    errors.push(`事件 ${event.id} 的 type 不合法：${event.type}`);
  }
  if (contentIds.has(event.id)) {
    if (!event.source || event.source.trim().length === 0) {
      errors.push(`事件 ${event.id} 缺少 source（写匿名来源或「原创」）`);
    }
    if (!event.category || !CATEGORIES.includes(event.category)) {
      errors.push(`事件 ${event.id} 的 category 不合法：${event.category ?? ''}`);
    }
  }
  if (campusEvents.includes(event) && event.type !== 'random') {
    errors.push(`校内事件 ${event.id} 的 type 应为 random`);
  }
  if (cityEvents.includes(event) && event.type !== 'random') {
    errors.push(`校外事件 ${event.id} 的 type 应为 random`);
  }
  if (payoffEvents.includes(event) && event.type !== 'payoff') {
    errors.push(`兑现事件 ${event.id} 的 type 应为 payoff`);
  }
  if (event.key) {
    if (!event.key.replay || event.key.replay.trim().length === 0) {
      errors.push(`事件 ${event.id} 的 key.replay 不能为空`);
    }
    if (!event.key.ifNot || event.key.ifNot.trim().length === 0) {
      errors.push(`事件 ${event.id} 的 key.ifNot 不能为空`);
    }
  }
  checkCondition(event.when, event.id);
  checkCondition(event.require, event.id);
  checkCondition(event.trigger, event.id);

  const options = event.options ?? [];
  if (options.length === 0) {
    errors.push(`事件 ${event.id} 没有选项`);
  }
  const limit = event.maxOptions ?? 3;
  if (limit > 4) {
    errors.push(`事件 ${event.id} 的 maxOptions 超过 4（${limit}）`);
  }
  if (options.length > limit) {
    errors.push(`事件 ${event.id} 选项超过 ${limit} 个（${options.length}）`);
  }

  const optionIds = new Set<string>();
  for (const option of options) {
    if (optionIds.has(option.id)) {
      errors.push(`事件 ${event.id} 选项 id 重复：${option.id}`);
    }
    optionIds.add(option.id);
    if ([...option.text].length > 12) {
      errors.push(`事件 ${event.id} 选项「${option.text}」超过 12 字`);
    }
    if (option.tags) {
      for (const tag of option.tags) {
        if (typeof tag !== 'string' || tag.trim().length === 0) {
          errors.push(`事件 ${event.id} 选项 ${option.id} 的 tag 不能为空`);
        }
      }
    }
  }

  if (event.timeLimit !== undefined) {
    if (!(event.timeLimit > 0)) {
      errors.push(`事件 ${event.id} 的 timeLimit 必须大于 0`);
    }
    if (!event.timeoutOption) {
      errors.push(`事件 ${event.id} 有 timeLimit 但缺少 timeoutOption`);
    } else if (!optionIds.has(event.timeoutOption)) {
      errors.push(`事件 ${event.id} 的 timeoutOption 不是选项：${event.timeoutOption}`);
    }
  } else if (event.timeoutOption !== undefined) {
    errors.push(`事件 ${event.id} 有 timeoutOption 但缺少 timeLimit`);
  }

  if (event.romanceWeight) {
    for (const [key, value] of Object.entries(event.romanceWeight)) {
      if (!ROMANCES.includes(key)) {
        errors.push(`事件 ${event.id} 的 romanceWeight 键不合法：${key}`);
      }
      if (typeof value !== 'number' || value < 0) {
        errors.push(`事件 ${event.id} 的 romanceWeight.${key} 必须是非负数`);
      }
    }
  }

  const body = textLength(event.text);
  if (body.max > 60) {
    errors.push(`事件 ${event.id} 正文最多 ${body.max} 字，超过 60 字`);
  }
}

for (const segment of timeline.segments) {
  for (const scene of segment.scenes) {
    if (!sceneIds.has(scene.scene)) {
      errors.push(`时间轴引用了不存在的场景：${scene.scene}`);
    }
    for (const fixed of scene.fixed) {
      if (!eventIds.has(fixed.event)) {
        errors.push(`场景 ${scene.scene} 的固定事件不存在：${fixed.event}`);
      }
    }
    const pathCondition = (scene.when as { path?: string | string[] } | undefined)?.path;
    if (pathCondition !== undefined) {
      const list = Array.isArray(pathCondition) ? pathCondition : [pathCondition];
      for (const path of list) {
        if (!['job', 'study', 'civil', 'free'].includes(path)) {
          errors.push(`场景 ${scene.scene} 的 path 条件不合法：${path}`);
        }
      }
    }
  }
}

// 伏笔：检查 schedule 指向的事件、学年学期场景与空位
for (const event of allEvents) {
  for (const option of event.options ?? []) {
    const schedule = option.effect?.schedule;
    if (!schedule) continue;
    if (!eventIds.has(schedule.event)) {
      errors.push(`事件 ${event.id} 的伏笔指向不存在的事件：${schedule.event}`);
      continue;
    }
    const segment = timeline.segments.find(
      (item) => item.year === schedule.year && item.term === schedule.term,
    );
    const scene = segment?.scenes.find((item) => item.scene === schedule.scene);
    if (!scene) {
      errors.push(
        `事件 ${event.id} 的伏笔目标不存在：${schedule.year}-${schedule.term} ${schedule.scene}`,
      );
    } else if ((scene.slots ?? 0) < 1) {
      errors.push(
        `事件 ${event.id} 的伏笔目标场景没有空位：${schedule.year}-${schedule.term} ${schedule.scene}`,
      );
    }
  }
}

// 四个学年 × 四个学期，且每条方向都能解析出可走的场景
const expectedTerms = ['autumn', 'winter', 'spring', 'summer'];
for (let year = 1; year <= 4; year++) {
  const terms = timeline.segments.filter((segment) => segment.year === year).map((segment) => segment.term);
  for (const term of expectedTerms) {
    if (!terms.includes(term)) {
      errors.push(`第 ${year} 学年缺少学期：${term}`);
    }
  }
}

const baseState = createBaseState('computer', '', 'male', '校验', 1);
for (const path of ['job', 'study', 'civil', 'free'] as const) {
  const state: GameState = { ...baseState, path, attrs: { ...baseState.attrs } };
  const resolved = resolveTimeline(timeline as unknown as TimelineData, state);
  const count = resolved.segments.reduce((sum, segment) => sum + segment.scenes.length, 0);
  if (count === 0) {
    errors.push(`path=${path} 时没有可走场景`);
  }
}

// 每个学期至少有一个场景，且固定事件的 at 不超出场景长度
for (const segment of timeline.segments) {
  if (segment.scenes.length === 0) {
    errors.push(`第 ${segment.year} 学年 ${segment.term} 没有场景`);
  }
  for (const scene of segment.scenes) {
    const length = (scene as unknown as { length?: number }).length ?? 0;
    for (const fixed of scene.fixed) {
      if (fixed.at >= length) {
        errors.push(`场景 ${scene.scene} 的固定事件 ${fixed.event} 超出场景长度`);
      }
    }
  }
}

const resumeIds = new Set<string>();
if (resumes.fictional.length !== 4) {
  errors.push(`虚构简历应为 4 份，当前 ${resumes.fictional.length} 份`);
}
for (const resume of resumes.fictional) {
  if (resumeIds.has(resume.id)) errors.push(`简历 id 重复：${resume.id}`);
  resumeIds.add(resume.id);
  if (!['pass', 'reject'].includes(resume.verdict)) {
    errors.push(`简历 ${resume.id} 的 verdict 不合法：${resume.verdict}`);
  }
  if ([...resume.analysis].length < 20) {
    errors.push(`简历 ${resume.id} 的解析太短，需要真实可用的建议`);
  }
  if (resume.sections.length === 0) {
    errors.push(`简历 ${resume.id} 没有任何经历段落`);
  }
}
const entryIds = new Set<string>();
for (const entry of resumes.own.entries) {
  if (entryIds.has(entry.id)) errors.push(`自己的简历条目 id 重复：${entry.id}`);
  entryIds.add(entry.id);
  if (!entry.section || !entry.title) errors.push(`简历条目 ${entry.id} 缺少 section / title`);
  if (entry.bullets.length === 0) errors.push(`简历条目 ${entry.id} 没有 bullet`);
  if (entry.require) checkCondition(entry.require, entry.id);
}
if (resumes.own.rule.threshold <= 0) {
  errors.push('自己的简历过筛 threshold 必须大于 0');
}
if (Object.keys(resumes.own.rule.weights).length === 0) {
  errors.push('自己的简历过筛规则缺少权重');
}
if (resumes.own.entries.length < 4) {
  errors.push('自己的简历条目至少 4 个，才能拉开不同玩法的差异');
}

// 秋招面试：题量、评级阈值、选项条件与追问
const INTERVIEW_KINDS = ['intro', 'experience', 'major', 'generic'];
const INTERVIEW_MAJORS = ['all', 'computer', 'finance', 'medicine', 'art'];
const interviewConfig = interview.config;
if (interviewConfig.rounds < 3 || interviewConfig.rounds > 5) {
  errors.push(`面试轮次应在 3～5 之间，当前 ${interviewConfig.rounds}`);
}
if (interviewConfig.tensionStart < 0 || interviewConfig.tensionStart > 100) {
  errors.push('面试初始紧张值应在 0～100');
}
if (interviewConfig.slipAt <= interviewConfig.tensionStart || interviewConfig.slipAt > 100) {
  errors.push('面试说错话阈值应高于初始紧张值且不超过 100');
}
if (interviewConfig.breathePerSecond <= 0) {
  errors.push('面试深呼吸每秒降低值必须大于 0');
}
for (const grade of ['A', 'B', 'C']) {
  const def = interviewConfig.grades[grade];
  if (!def) {
    errors.push(`面试缺少 ${grade} 档评级`);
    continue;
  }
  if (def.flag !== `interview_${grade}`) {
    errors.push(`面试 ${grade} 档的 flag 应为 interview_${grade}`);
  }
  if (!(def.advice.length >= 20)) {
    errors.push(`面试 ${grade} 档建议太短，需要可操作的现实建议`);
  }
}
const gradeA = interviewConfig.grades.A?.minScore ?? 0;
const gradeB = interviewConfig.grades.B?.minScore ?? 0;
const gradeC = interviewConfig.grades.C?.minScore ?? 0;
if (!(gradeA > gradeB && gradeB >= gradeC)) {
  errors.push('面试评级阈值应从 A 到 C 递减');
}

const interviewIds = new Set<string>();
const majorQuestions = new Set<string>();
const kindCounts: Record<string, number> = {};
for (const question of interview.questions) {
  if (interviewIds.has(question.id)) {
    errors.push(`面试题 id 重复：${question.id}`);
  }
  interviewIds.add(question.id);
  if (!INTERVIEW_KINDS.includes(question.kind)) {
    errors.push(`面试题 ${question.id} 的 kind 不合法：${question.kind}`);
  } else {
    kindCounts[question.kind] = (kindCounts[question.kind] ?? 0) + 1;
  }
  if (question.paths.length === 0) {
    errors.push(`面试题 ${question.id} 没有方向`);
  }
  for (const path of question.paths) {
    if (!['job', 'study', 'civil', 'free'].includes(path)) {
      errors.push(`面试题 ${question.id} 的 path 不合法：${path}`);
    }
  }
  if (!INTERVIEW_MAJORS.includes(question.major)) {
    errors.push(`面试题 ${question.id} 的 major 不合法：${question.major}`);
  }
  if (!question.ask || question.ask.trim().length === 0) {
    errors.push(`面试题 ${question.id} 缺少问题文案`);
  }
  if (question.kind === 'major' && question.paths.includes('job')) {
    majorQuestions.add(question.major);
  }
  if (question.followUp) {
    if (!question.followUp.ask || question.followUp.ask.trim().length === 0) {
      errors.push(`面试题 ${question.id} 的追问问法为空`);
    }
    checkCondition(question.followUp.if, question.id);
  }

  if (question.options.length !== 3) {
    errors.push(`面试题 ${question.id} 应有 3 个选项，当前 ${question.options.length} 个`);
  }
  const optionIds = new Set<string>();
  for (const option of question.options) {
    if (optionIds.has(option.id)) {
      errors.push(`面试题 ${question.id} 选项 id 重复：${option.id}`);
    }
    optionIds.add(option.id);
    if (option.score < 0 || option.score > 3) {
      errors.push(`面试题 ${question.id} 选项 ${option.id} 的分数应在 0～3`);
    }
    if (option.tip.length < 10) {
      errors.push(`面试题 ${question.id} 选项 ${option.id} 缺少可用的现实建议`);
    }
    if (option.require) {
      if (!option.lockedHint) {
        errors.push(`面试题 ${question.id} 选项 ${option.id} 有条件但没有锁定提示`);
      }
      checkCondition(option.require, question.id);
    }
  }
}
for (const kind of ['intro', 'experience']) {
  if (!kindCounts[kind]) {
    errors.push(`面试题库缺少 ${kind} 类问题`);
  }
}
for (const major of ['computer', 'finance', 'medicine', 'art']) {
  if (!majorQuestions.has(major)) {
    errors.push(`面试题库缺少 ${major} 专业的专业题`);
  }
}

const endingIds = new Set<string>();
for (const ending of endings) {
  if (endingIds.has(ending.id)) {
    errors.push(`结局 id 重复：${ending.id}`);
  }
  endingIds.add(ending.id);
  if (!Number.isFinite(ending.priority)) {
    errors.push(`结局 ${ending.id} 缺少有效 priority`);
  }
}
if (!endings.some((ending) => ending.always)) {
  errors.push('结局缺少兜底项（always: true）');
}

// 室友线：每位室友 3~4 个节点，结局按 priority 判定且有 always 兜底
const roommateIds = new Set<string>();
for (const rm of roommates.roommates) {
  if (roommateIds.has(rm.id)) errors.push(`室友 id 重复：${rm.id}`);
  roommateIds.add(rm.id);
  if (!rm.name || rm.name.trim().length === 0) errors.push(`室友 ${rm.id} 缺少名字`);
  if (rm.outcomes.length === 0) errors.push(`室友 ${rm.id} 没有结局`);
  const ocIds = new Set<string>();
  let hasAlways = false;
  for (const oc of rm.outcomes) {
    if (ocIds.has(oc.id)) errors.push(`室友 ${rm.id} 结局 id 重复：${oc.id}`);
    ocIds.add(oc.id);
    if (!Number.isFinite(oc.priority)) errors.push(`室友 ${rm.id} 结局 ${oc.id} 缺少 priority`);
    if (!oc.name || !oc.text) errors.push(`室友 ${rm.id} 结局 ${oc.id} 缺少 name/text`);
    if (oc.always) hasAlways = true;
    if (oc.condition) checkCondition(oc.condition, `室友${rm.name}结局${oc.id}`);
  }
  if (!hasAlways) errors.push(`室友 ${rm.id} 缺少兜底结局（always: true）`);
  // 每位室友 3~4 个连锁节点（id 等于室友 id 或以 `<id>_` 开头）
  const prefix = `${rm.id}_`;
  const nodes = roommates.events.filter((e) => e.id === rm.id || e.id.startsWith(prefix));
  if (nodes.length < 3 || nodes.length > 4) {
    errors.push(`室友 ${rm.name}（${rm.id}）应有 3~4 个节点，当前 ${nodes.length} 个`);
  }
}

// 专业专属事件：每个专业 8 个，且都门控到本专业
function checkMajorEvents(list: RawEvent[], major: string, label: string): void {
  if (list.length !== 8) {
    errors.push(`${label} 专属事件应为 8 个，当前 ${list.length} 个`);
  }
  for (const event of list) {
    if (event.type !== 'chain') {
      errors.push(`${label} 事件 ${event.id} 的 type 应为 chain`);
    }
    const majorCond = (event.when as { major?: string | string[] } | undefined)?.major;
    if (!majorCond) {
      errors.push(`${label} 事件 ${event.id} 缺少 major 门控`);
    } else {
      const values = Array.isArray(majorCond) ? majorCond : [majorCond];
      if (!values.includes(major)) {
        errors.push(`${label} 事件 ${event.id} 未门控到 ${major}`);
      }
    }
  }
}
checkMajorEvents(majorComputerEvents, 'computer', '计算机');
checkMajorEvents(majorFinanceEvents, 'finance', '经管');
checkMajorEvents(majorMedicineEvents, 'medicine', '医学');
checkMajorEvents(majorArtEvents, 'art', '艺术');

// 学长学姐链、第二候选人链、extra_chains：基本类型 + require/option 门控已由通用 allEvents 校验覆盖
const chainTypeSets: Record<string, RawEvent[]> = {
  '学长学姐链': seniorEvents,
  '心动第二候选人链': crushBEvents,
  '心动第三候选人链': crushCEvents,
  '扩展剧情链': extraChainEvents,
};
for (const [label, list] of Object.entries(chainTypeSets)) {
  if (list.length < 3) {
    errors.push(`${label}至少 3 个事件，当前 ${list.length} 个`);
  }
  for (const event of list) {
    if (event.type !== 'chain') {
      errors.push(`${label}事件 ${event.id} 的 type 应为 chain`);
    }
    // 选项级 require 字段：引擎 EventOption 类型不支持，检测后报错提醒
    for (const option of event.options ?? []) {
      const optAny = option as unknown as Record<string, unknown>;
      if ('require' in optAny) {
        errors.push(`${label}事件 ${event.id} 的选项 ${option.id} 含 require 字段，引擎不支持选项级条件`);
      }
    }
  }
}

// 称号总数应在 20~28 之间
if (titles.length < 20 || titles.length > 28) {
  errors.push(`称号总数应在 20~28 之间，当前 ${titles.length} 个`);
}

// 路人气泡 / 内心 OS：数量、枚举、非空
let normalPasserby = 0;
let emoPasserby = 0;
let hasEmo = false;
for (const group of bubbles.passersby) {
  if (!group.lines || group.lines.length === 0) {
    errors.push('气泡分组存在空 lines');
    continue;
  }
  for (const line of group.lines) {
    if (!line || line.trim().length === 0) errors.push('气泡存在空句子');
  }
  if (group.scenes) {
    for (const s of group.scenes) {
      if (!sceneIds.has(s)) errors.push(`气泡引用了不存在的场景：${s}`);
    }
  }
  if (group.years) {
    for (const y of group.years) {
      if (!Number.isInteger(y) || y < 1 || y > 4) errors.push(`气泡 year 不合法：${y}`);
    }
  }
  if (group.emo) {
    emoPasserby += group.lines.length;
    hasEmo = true;
  } else {
    normalPasserby += group.lines.length;
  }
}
if (normalPasserby < 80) {
  errors.push(`路人气泡（普通）应不少于 80 句，当前 ${normalPasserby} 句`);
}
if (!hasEmo) {
  errors.push('缺少道心破碎（emo）气泡分组');
}
const innerTiers = new Set<string>();
let innerTotal = 0;
for (const group of bubbles.inner) {
  if (!['low', 'mid', 'high'].includes(group.tier)) {
    errors.push(`内心 OS 分档不合法：${group.tier}`);
  }
  innerTiers.add(group.tier);
  const count = group.lines?.length ?? 0;
  if (count === 0) errors.push(`内心 OS ${group.tier} 档为空`);
  innerTotal += count;
  for (const line of group.lines ?? []) {
    if (!line || line.trim().length === 0) errors.push('内心 OS 存在空句子');
  }
}
if (innerTotal < 20) {
  errors.push(`主角内心 OS 应不少于 20 句，当前 ${innerTotal} 句`);
}
for (const tier of ['low', 'mid', 'high']) {
  if (!innerTiers.has(tier)) errors.push(`内心 OS 缺少 ${tier} 档`);
}

// 建议卡：数量、字段、类别、条件，并保证每个专业都有专业卡
const ADVICE_CATEGORY_IDS = ['major', 'career', 'mood', 'life', 'social', 'safety', 'love'];
function conditionHasMajor(cond: Condition | undefined, major: string): boolean {
  if (!cond || typeof cond !== 'object') return false;
  const record = cond as Record<string, unknown>;
  if (record.major !== undefined) {
    const list = Array.isArray(record.major) ? record.major : [record.major];
    if (list.includes(major)) return true;
  }
  for (const key of ['all', 'any']) {
    const nested = record[key];
    if (Array.isArray(nested) && nested.some((item) => conditionHasMajor(item as Condition, major))) {
      return true;
    }
  }
  return false;
}

if (advice.length < 20) {
  errors.push(`建议卡至少 20 张，当前 ${advice.length} 张`);
}
const adviceIds = new Set<string>();
for (const card of advice) {
  if (adviceIds.has(card.id)) errors.push(`建议卡 id 重复：${card.id}`);
  adviceIds.add(card.id);
  if (!ADVICE_CATEGORY_IDS.includes(card.category)) {
    errors.push(`建议卡 ${card.id} 的 category 不合法：${card.category}`);
  }
  if (!card.advice || card.advice.trim().length < 5) {
    errors.push(`建议卡 ${card.id} 缺少一句话建议`);
  }
  if (!card.how || card.how.trim().length < 15) {
    errors.push(`建议卡 ${card.id} 的「怎么做」太短，需要具体可执行`);
  }
  if (!card.where || card.where.trim().length < 8) {
    errors.push(`建议卡 ${card.id} 的「可以找谁」太短`);
  }
  if (card.priority !== undefined && !Number.isFinite(card.priority)) {
    errors.push(`建议卡 ${card.id} 的 priority 不合法`);
  }
  if (card.condition) checkCondition(card.condition, `建议卡${card.id}`);
}
for (const major of ['computer', 'finance', 'medicine', 'art']) {
  const hasMajorCard = advice.some(
    (card) => card.category === 'major' && conditionHasMajor(card.condition, major),
  );
  if (!hasMajorCard) errors.push(`专业 ${major} 没有专属建议卡`);
}

// 称号：id / name 唯一、稀有度、兜底
const titleIds = new Set<string>();
const titleNames = new Set<string>();
for (const title of titles) {
  if (titleIds.has(title.id)) errors.push(`称号 id 重复：${title.id}`);
  titleIds.add(title.id);
  if (titleNames.has(title.name)) errors.push(`称号名重复：${title.name}`);
  titleNames.add(title.name);
  if (!Number.isInteger(title.rarity) || title.rarity < 1 || title.rarity > 5) {
    errors.push(`称号 ${title.id} 的 rarity 应在 1～5`);
  }
  if (!title.desc || title.desc.trim().length < 6) {
    errors.push(`称号 ${title.id} 缺少描述`);
  }
  if (title.condition) checkCondition(title.condition, `称号${title.id}`);
}
if (!titles.some((title) => title.always)) {
  errors.push('称号缺少兜底项（always: true）');
}

// 报告文案：四个专业的「三年后」、金句与三件小事
for (const major of ['computer', 'finance', 'medicine', 'art']) {
  if (!report.threeYears[major] || report.threeYears[major].length < 30) {
    errors.push(`报告缺少 ${major} 专业的「三年后」文案`);
  }
}
if (!report.shareQuotes.default) errors.push('分享卡缺少默认金句');
if (report.smallTasks.length < 6) {
  errors.push(`「这周就能做的三件小事」候选至少 6 条，当前 ${report.smallTasks.length} 条`);
}
for (const task of report.smallTasks) {
  if (!task || task.trim().length < 8) errors.push('存在过短的小事建议');
}

// 送别长廊：人物、阈值、台词与后日谈
if (!(farewell.length > 0) || !(farewell.walkSpeed > 0)) {
  errors.push('送别长廊的 length / walkSpeed 必须大于 0');
}
const farewellIds = new Set<string>();
for (const cast of farewell.cast) {
  if (farewellIds.has(cast.id)) errors.push(`送别人物 id 重复：${cast.id}`);
  farewellIds.add(cast.id);
  if (!['left', 'right'].includes(cast.side)) {
    errors.push(`送别人物 ${cast.id} 的 side 不合法：${cast.side}`);
  }
  if (!(cast.threshold >= 1)) {
    errors.push(`送别人物 ${cast.id} 的关系阈值必须至少为 1`);
  }
  if (cast.orFlag !== undefined && !cast.orFlag.trim()) {
    errors.push(`送别人物 ${cast.id} 的 orFlag 不能为空`);
  }
  if (!cast.lines || cast.lines.length === 0 || cast.lines.some((line) => !line.trim())) {
    errors.push(`送别人物 ${cast.id} 缺少有效台词`);
  }
}
if (farewell.crush.lines.length === 0) errors.push('心动线缺少送别台词');
for (const key of ['together', 'friend', 'pursuing', 'missed'] as const) {
  if (!farewell.crush[key] || farewell.crush[key].length < 15) {
    errors.push(`心动线后日谈 ${key} 太短`);
  }
}
if (!farewell.single || farewell.single.length < 15) errors.push('单身后日谈太短');

for (const list of [majors, traits]) {
  const ids = new Set<string>();
  for (const item of list) {
    if (ids.has(item.id)) {
      errors.push(`设置项 id 重复：${item.id}`);
    }
    ids.add(item.id);
  }
}

if (errors.length === 0) {
  console.log(
    `✅ 数据校验通过：${requiredEvents.length} 个必经事件、${randomEvents.length} 个旧随机事件、` +
      `${campusEvents.length} 个校内事件、${cityEvents.length} 个校外事件、` +
      `${payoffEvents.length} 个伏笔兑现、${crushEvents.length} 个心动 / 单身事件、` +
      `${roommates.events.length} 个室友事件（${roommates.roommates.length} 位室友）、` +
      `${majorComputerEvents.length + majorFinanceEvents.length + majorMedicineEvents.length + majorArtEvents.length} 个专业专属事件、` +
      `${seniorEvents.length + crushBEvents.length + crushCEvents.length + extraChainEvents.length} 条剧情链事件、` +
      `${normalPasserby} 句路人气泡（emo ${emoPasserby} 句）、${innerTotal} 句内心 OS、` +
      `${advice.length} 张建议卡、${titles.length} 个称号、${farewell.cast.length} 位送别人物、` +
      `${scenes.length} 个场景、${timeline.segments.length} 个学期、${endings.length} 个结局、` +
      `${resumes.fictional.length} 份虚构简历、${interview.questions.length} 道面试题`,
  );
  process.exit(0);
}

console.error(`❌ 发现 ${errors.length} 个错误：`);
for (const error of errors) {
  console.error(`  - ${error}`);
}
process.exit(1);
