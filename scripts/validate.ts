/**
 * 剧情数据校验：npm run validate
 * 数据正确时退出码 0，有错误时逐条打印并退出 1。
 */
import { existsSync, readFileSync } from 'node:fs';
import { createBaseState } from '../src/core/state';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { Condition, GameEvent, GameState, LocalizedText } from '../src/core/types';
import { lintText, visibleLength } from './lint-text';
import { loadArtValidationData, validateScenery } from './validate-scenery';
import { CHARACTER_DEFS, FIXED_NPC_DEFS, NPC_LOOK_COUNT, OUTFITS, npcLookId, speakerToCharacter } from '../src/core/characters';
import { MUSIC_CUES, SFX_KEYS } from '../src/core/audio';
import quickTimelineRaw from '../src/data/timeline_quick.json';
import keyNodesRaw from '../src/data/keyNodes.json';
import sourcesRaw from '../src/data/sources.json';
import { validateQuickTimeline } from '../src/core/quickValidation';
import { STATION_PLAYER_RANGE } from '../src/core/stageShot';
import { validateReachability } from './validate-reachability';
import { checkFlags } from './check-flags';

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
  frame?: 'groupchat' | 'call' | 'checklist' | 'wall';
  skippable?: boolean;
  chat?: Array<{ from: string; text: string }>;
  call?: { caller: string; summary?: string; lines: string[] };
  checklist?: { title?: string; items: Array<{ text: string; done?: boolean }>; remaining?: string };
  wall?: { author?: string; title: string; posts?: string[]; tag?: string };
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
  link?: 'walk' | 'train' | 'subway' | 'timeskip';
  transitionLength?: number;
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
    tensionPerRound: number;
    startModifiers: Array<{ if: Condition; add: number }>;
    blockAt: number;
    slipAt: number;
    breath: {
      times: number;
      calm: number;
      panic: number;
      floor: number;
      chance: Array<{ moodGte: number; percent: number }>;
    };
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
const majors = load<{ majors: { id: string; attrs?: Record<string, number>; money?: number }[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: { id: string; attrs?: Record<string, number>; money?: number; flags?: string[] }[] }>('../src/data/traits.json').traits;
const roommates = load<RawRoommateData>('../src/data/chains/roommates.json');
// F7：岔路口 + 路牌数据
const forks = load<{ forks: Array<{ id: string; year: number; term: string; scene: string; at: number; modes?: string[] }> }>(
  '../src/data/forks.json',
).forks;
const windows = load<{ windows: Array<{ id: string; year: number; term: string; scene: string; at: number; span: number; modes?: string[] }> }>(
  '../src/data/windows.json',
).windows;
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
const openingEvents = load<{ events: RawEvent[] }>(
  '../src/data/chains/opening.json',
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
  ...openingEvents,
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
  // C6-3：两拍正文支持 string[] / Record<string, string[]>
  const maxLenOf = (v: string | string[]): number => {
    if (typeof v === 'string') return [...v].length;
    return v.reduce((m, s) => Math.max(m, [...s].length), 0);
  };
  const pickFirst = (v: string | string[]): string => {
    if (typeof v === 'string') return v;
    return v.join('\n\n');
  };
  if (typeof value === 'string') return { max: value.length, text: value };
  if (Array.isArray(value)) return { max: maxLenOf(value), text: value.join('\n\n') };
  const keys = Object.keys(value);
  const lengths = keys.map((key) => maxLenOf(value[key]));
  const first = keys.map((key) => pickFirst(value[key])).find(Boolean) ?? '';
  return { max: Math.max(0, ...lengths), text: first };
}

if (requiredEvents.length !== 24) {
  errors.push(`必经事件应为 24 个，当前 ${requiredEvents.length} 个（T6 加了 civil_exam 国考考场；补了四个未报名考场事件）`);
}
if (campusEvents.length < 15 || campusEvents.length > 20) {
  errors.push(`校内共享事件应保留 15～20 个，当前 ${campusEvents.length} 个`);
}
if (cityEvents.length < 10 || cityEvents.length > 15) {
  errors.push(`校外共享事件应保留 10～15 个，当前 ${cityEvents.length} 个`);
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

  // C6-1：where 字段校验
  if (Array.isArray((event as any).where)) {
    for (const w of (event as any).where) {
      if (!sceneIds.has(w)) {
        errors.push(`事件 ${event.id} 的 where 引用了不存在的场景：${w}`);
      }
    }
  }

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
    // T4：用 visibleLength 计算（占位符按 1 字算，见 lint-text.ts）
    if (visibleLength(option.text) > 12) {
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
  // C6-3：两拍正文最多 2 段，每段 ≤60 字，合计 ≤120 字
  const textArr = Array.isArray(event.text);
  const arrCount = textArr ? (event.text as string[]).length : 0;
  if (arrCount > 2) {
    errors.push(`事件 ${event.id} 两拍正文最多 2 段，当前 ${arrCount} 段`);
  }
  if (body.max > 60) {
    errors.push(`事件 ${event.id} 正文单段最多 60 字（当前 ${body.max} 字）`);
  }

  if (event.skippable && (!event.frame || event.id !== 'intro_train_station')) {
    errors.push(`事件 ${event.id} 的 skippable 目前只允许用于序章叙事框架`);
  }

  if (event.frame) {
    if (!['groupchat', 'call', 'checklist', 'wall'].includes(event.frame)) {
      errors.push(`事件 ${event.id} 的 frame 不合法：${event.frame}`);
    }
    if (event.frame === 'groupchat' && (!event.chat || event.chat.length < 2)) {
      errors.push(`群聊事件 ${event.id} 至少需要 2 条 chat 消息`);
    }
    if (event.frame === 'call' && (!event.call || !event.call.caller || event.call.lines.length === 0)) {
      errors.push(`来电事件 ${event.id} 缺少 caller 或 lines`);
    }
    if (event.frame === 'checklist' && (!event.checklist || event.checklist.items.length < 3)) {
      errors.push(`待办事件 ${event.id} 至少需要 3 个清单项`);
    }
    if (event.frame === 'wall' && (!event.wall || !event.wall.title)) {
      errors.push(`校园墙事件 ${event.id} 缺少 wall.title`);
    }
  }
}

const frameCounts: Record<string, number> = { groupchat: 0, call: 0, checklist: 0, wall: 0 };
for (const event of allEvents) {
  if (event.frame) frameCounts[event.frame] += 1;
}
for (const [frame, count] of Object.entries(frameCounts)) {
  if (count < 3) errors.push(`叙事框架 ${frame} 至少需要 3 个事件，当前 ${count} 个`);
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

// 快速时间轴：共享事件数据，检查引用、关键内容与连锁前置可达性。
const quickTimeline = quickTimelineRaw as unknown as TimelineData;
const quickEventById = new Map(allEvents.map((event) => [event.id, event as unknown as GameEvent]));
// T7：按 story-v2 节拍表重排后，quick 关键事件用 required.json 实际存在且有意义的
const quickRequired = [
  'meet_roommates', 'first_final', 'spring_festival', 'choose_path',
  'hr_six_seconds', 'graduate_exam', 'civil_exam', 'graduation',
];
// F7：岔路口在 data/forks.json（不再是 timeline 里的事件），单独验证
const quickRequiredForks: string[] = [];
const quickRequiredWindows = ['quick_club_recruit', 'quick_competition_signup', 'quick_intern_spring'];
errors.push(...validateQuickTimeline(quickTimeline, {
  sceneIds,
  events: allEvents as unknown as GameEvent[],
  requiredEventIds: quickRequired,
  // 专业与性格加成叠加；每个组合都是合法开局，不能只用零属性状态检查阈值。
  initialModifiers: majors.flatMap((major) => traits.map((trait) => ({
    attrs: { ...major.attrs, ...Object.fromEntries(Object.entries(trait.attrs ?? {}).map(([key, value]) => [key, (major.attrs?.[key] ?? 0) + value])) },
    money: (major.money ?? 0) + (trait.money ?? 0),
    flags: trait.flags,
  }))),
}));

/* ---------------- F7：岔路口 & 路牌可达性 ---------------- */
{
  // 把 timeline 解析成 Map<year_term_scene, sceneLength> 方便查
  function collectSceneLengths(tl: { segments: any[] }): Map<string, number> {
    const m = new Map<string, number>();
    for (const seg of tl.segments) {
      const keyBase = `${seg.year}/${seg.term}`;
      let cursor = 0;
      for (const sc of seg.scenes ?? []) {
        const len = sc.length ?? 0;
        m.set(`${keyBase}/${sc.scene}`, Math.max(m.get(`${keyBase}/${sc.scene}`) ?? 0, len));
        cursor += len;
      }
    }
    return m;
  }
  const quickSceneLens = collectSceneLengths(quickTimeline as any);
  const fullSceneLens = collectSceneLengths(timeline as any);

  // Required forks / windows 存在
  for (const id of quickRequiredForks) {
    if (!forks.find((f) => f.id === id)) errors.push(`❌ 缺少必需岔路口: ${id}`);
  }
  for (const id of quickRequiredWindows) {
    if (!windows.find((w) => w.id === id)) errors.push(`❌ 缺少必需路牌: ${id}`);
  }

  // 每个 fork 场景可达 & at + 余量 ≤ scene length
  for (const f of forks) {
    const key = `${f.year}/${f.term}/${f.scene}`;
    const modes = f.modes ?? ['quick', 'full'];
    for (const mode of modes) {
      const lens = mode === 'quick' ? quickSceneLens : fullSceneLens;
      const sceneLen = lens.get(key);
      if (sceneLen === undefined) {
        errors.push(`❌ 岔路口 ${f.id}(${mode}) 场景不存在: ${key}`);
        continue;
      }
      const buffer = 80;
      if (f.at + buffer > sceneLen) {
        errors.push(`❌ 岔路口 ${f.id}(${mode}) at=${f.at}+缓冲=${f.at + buffer} 超出场景长度 ${sceneLen}`);
      }
    }
  }

  // 每个 window 场景可达 & at + span ≤ scene length
  // T7：quick 模式已切到 opportunities.json，windows.json 只给 full 模式用
  for (const w of windows) {
    const key = `${w.year}/${w.term}/${w.scene}`;
    const modes = w.modes ?? ['full'];
    for (const mode of modes) {
      if (mode === 'quick') continue; // quick 模式机会由 opportunities.json 接管
      const lens = mode === 'quick' ? quickSceneLens : fullSceneLens;
      const sceneLen = lens.get(key);
      if (sceneLen === undefined) {
        errors.push(`❌ 路牌 ${w.id}(${mode}) 场景不存在: ${key}`);
        continue;
      }
      if (w.at + w.span > sceneLen) {
        errors.push(`❌ 路牌 ${w.id}(${mode}) at=${w.at}+span=${w.span}=${w.at + w.span} 超出场景长度 ${sceneLen}`);
      }
    }
  }
}
const KN = (keyNodesRaw as unknown as { nodes: any[] }).nodes ?? [];
const KN_FIELDS: Array<[string, (v: unknown) => boolean]> = [
  ['id', (v) => typeof v === 'string' && v.length > 0],
  ['stage', (v) => typeof v === 'string' && v.length > 0],
  ['title', (v) => typeof v === 'string' && v.length > 0],
  ['when', (v) => typeof v === 'string' && v.length > 0],
  ['prepare', (v) => typeof v === 'string' && v.length > 0],
  ['official', (v) => v && typeof v === 'object' && typeof (v as any).name === 'string' && typeof (v as any).domain === 'string'],
  ['tags', (v) => Array.isArray(v)],
  ['sourceCards', (v) => Array.isArray(v)],
  ['verified', (v) => typeof v === 'boolean'],
];
const knownStages = new Set([
  '大一上', '大一下', '大一暑假',
  '大二上', '大二下', '大二暑假',
  '大三上', '大三下', '大三暑假',
  '大四上', '大四下',
]);
const knownTags = new Set(['考研', '就业', '考公', '保研', '通用']);
for (const node of KN) {
  for (const [field, check] of KN_FIELDS) {
    if (!check((node as any)[field])) errors.push(`keyNodes 节点 ${node.id ?? '(缺 id)'} 缺必填字段 ${field}`);
  }
  if (!knownStages.has(node.stage)) errors.push(`keyNodes ${node.id} 的 stage=${node.stage} 不合法`);
  if (Array.isArray(node.tags)) {
    for (const t of node.tags) {
      if (!knownTags.has(t)) errors.push(`keyNodes ${node.id} 的 tag ${t} 不在枚举值里（考研/就业/考公/保研/通用）`);
    }
  }
}
const SOURCES = (sourcesRaw as unknown as { sources: any[] }).sources ?? [];
for (const s of SOURCES) {
  for (const f of ['id', 'name', 'domain', 'url']) {
    if (typeof (s as any)[f] !== 'string' || (s as any)[f].length === 0) errors.push(`sources 条目缺必填字段 ${f}`);
  }
}
// sourceCards 引用了 sources.id 才是有效的
const sourceIds = new Set(SOURCES.map((s) => s.id));
for (const node of KN) {
  for (const sc of (node.sourceCards ?? [])) {
    if (!sourceIds.has(sc)) errors.push(`keyNodes ${node.id} 的 sourceCards 引用 sources 里不存在的 id: ${sc}`);
  }
}

const quickFixedIds = new Set(quickTimeline.segments.flatMap((segment) => segment.scenes.flatMap((scene) => scene.fixed.map((fixed) => fixed.event))));
const quickPoolIds = new Set(quickTimeline.segments.flatMap((segment) => segment.scenes.flatMap((scene) => scene.pool ?? [])));
// T7：按 story-v2 重排后，名场面已融入学期场景——vista 检查暂时跳过
const quickVistas = quickTimeline.segments.flatMap((segment) => segment.scenes.map((scene) => scene.vista).filter(Boolean));
// if (new Set(quickVistas).size < 3) errors.push(`快速模式至少需要 3 个不同名场面，当前 ${new Set(quickVistas).size}`);
const quickMinigames = new Set<string>();
for (const id of [...quickFixedIds, ...quickPoolIds]) {
  const event = quickEventById.get(id);
  if (!event) continue;
  for (const option of event.options ?? []) {
    const minigame = option.effect?.minigame;
    if (typeof minigame === 'string') quickMinigames.add(minigame);
  }
}
if (!quickMinigames.has('hr_six')) errors.push('快速模式缺少 HR 的 6 秒');
if (quickMinigames.size < 2) errors.push('快速模式除 HR 外还需要至少一个小游戏');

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
    // 名场面条目没有事件与空位，按场景 id 查找时必须优先取普通条目。
    const segmentScenes = (segment?.scenes ?? []) as Array<{ scene: string; slots?: number; vista?: string }>;
    const scene = segmentScenes.find((item) => item.scene === schedule.scene && !item.vista)
      ?? segmentScenes.find((item) => item.scene === schedule.scene);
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

// 固定镜头站台（开场站台 / 大四最后的送别站台）：轨道长度不能超过主角屏幕移动范围 + 32px。
// 站台世界不滚动，主角只能从 192px 走到 448px；轨道再长，后半段就变成原地踏步。
for (const [modeName, data] of [['full', timeline], ['quick', quickTimelineRaw]] as const) {
  const segments = (data as unknown as { segments: Array<{ year: number; term: string; scenes: Array<{ scene: string; length?: number }> }> }).segments;
  segments.forEach((segment, segmentIndex) => {
    segment.scenes.forEach((scene, index) => {
      const opening = segmentIndex === 0 && index === 0 && segment.year === 1 && segment.term === 'autumn';
      const farewell = segment.year === 4 && index === segment.scenes.length - 1;
      if (scene.scene !== 'train_station' || !(opening || farewell)) return;
      const length = scene.length ?? 0;
      if (length > STATION_PLAYER_RANGE + 32) {
        errors.push(
          `${modeName} 第 ${segment.year} 学年 ${segment.term} 的固定镜头站台长度 ${length} 超过 ${STATION_PLAYER_RANGE + 32}（主角只能在屏幕上走 ${STATION_PLAYER_RANGE}px）`,
        );
      }
    });
  });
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
if (interviewConfig.tensionPerRound <= 0) {
  errors.push('面试每轮紧张值增量必须大于 0');
}
if (!(interviewConfig.tensionStart < interviewConfig.blockAt && interviewConfig.blockAt < interviewConfig.slipAt)) {
  errors.push('面试紧张值阈值应满足 tensionStart < blockAt < slipAt');
}
if (
  interviewConfig.tensionStart + interviewConfig.tensionPerRound * (interviewConfig.rounds - 1) <
  interviewConfig.blockAt
) {
  errors.push('面试紧张值增长到不了红线（blockAt），红线形同虚设');
}
const breath = interviewConfig.breath;
if (breath.times < 1 || breath.times > 5) {
  errors.push(`面试深呼吸次数应在 1～5 之间，当前 ${breath.times}`);
}
if (breath.calm <= 0 || breath.panic <= 0) {
  errors.push('面试深呼吸 calm 和 panic 都必须大于 0');
}
if (breath.floor <= 0 || breath.floor >= interviewConfig.tensionStart) {
  errors.push('面试深呼吸 floor 必须大于 0 且小于 tensionStart');
}
for (const chance of breath.chance) {
  if (!(chance.percent > 0 && chance.percent < 100)) {
    errors.push(`面试深呼吸概率应在 0 和 100 之间（不含两头），当前 ${chance.percent}`);
  }
}
if (breath.chance[breath.chance.length - 1]?.moodGte !== 0) {
  errors.push('面试深呼吸概率最后一档的 moodGte 必须是 0');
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
  // 阿卷为 5 个节点（晨跑 / 计划 / 电话 / 地铁站 / 毕业照），其余室友 3~4 个。
  const prefix = `${rm.id}_`;
  const nodes = roommates.events.filter((e) => e.id === rm.id || e.id.startsWith(prefix));
  const [minNodes, maxNodes] = rm.id === 'juan' ? [5, 5] : [3, 4];
  if (nodes.length < minNodes || nodes.length > maxNodes) {
    errors.push(`室友 ${rm.name}（${rm.id}）应有 ${minNodes}~${maxNodes} 个节点，当前 ${nodes.length} 个`);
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
  '序章与便利贴': openingEvents,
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

// 本轮新增的标记 / 计数：既要有事件生产，也要有条件或 core 逻辑消费。
const trackedFlags = new Set<string>(['juan_rested', 'juan_care', 'crush_unexpected']);
const trackedCounters = new Set<string>(['exercise', 'talk', 'examPrep']);
const crushFlagSuffixes: Record<string, string[]> = {
  A: ['quiz_done', 'rank_done', 'other_choice', 'confess_done', 'confess_pending', 'confess_choice', 'rejected'],
  B: ['prepare_done', 'conflict_done', 'story_done', 'other_choice', 'confess_done', 'confess_pending', 'rejected'],
  C: ['project_done', 'conflict_done', 'story_done', 'other_choice', 'confess_done', 'confess_pending', 'rejected'],
};
for (const who of ['A', 'B', 'C']) {
  trackedCounters.add(`crush${who}_friendly`);
  for (const suffix of crushFlagSuffixes[who]) trackedFlags.add(`crush${who}_${suffix}`);
}
const producedFlags = new Set<string>();
const producedCounters = new Set<string>();
for (const event of allEvents) {
  for (const option of event.options ?? []) {
    const effect = option.effect as
      | { flag?: unknown; counter?: Record<string, number> }
      | undefined;
    if (Array.isArray(effect?.flag)) {
      for (const flag of effect.flag) producedFlags.add(String(flag));
    }
    if (effect?.counter && typeof effect.counter === 'object') {
      for (const [counter, delta] of Object.entries(effect.counter)) {
        if (typeof delta === 'number' && delta !== 0) producedCounters.add(counter);
      }
    }
  }
}
const consumedFlags = new Set<string>();
const consumedCounters = new Set<string>();
function collectConditionConsumers(cond: Condition | undefined): void {
  if (!cond || typeof cond !== 'object') return;
  const record = cond as Record<string, unknown>;
  if (typeof record.flag === 'string') consumedFlags.add(record.flag);
  if (typeof record.counter === 'string') consumedCounters.add(record.counter);
  if (Array.isArray(record.all)) for (const item of record.all) collectConditionConsumers(item as Condition);
  if (Array.isArray(record.any)) for (const item of record.any) collectConditionConsumers(item as Condition);
  if (record.not) collectConditionConsumers(record.not as Condition);
}
for (const event of allEvents) {
  collectConditionConsumers(event.when);
  collectConditionConsumers(event.require);
  collectConditionConsumers(event.trigger);
}
for (const rm of roommates.roommates) {
  for (const outcome of rm.outcomes) collectConditionConsumers(outcome.condition);
}
for (const title of titles) collectConditionConsumers(title.condition);
for (const card of advice) collectConditionConsumers(card.condition);
for (const id of [
  'intro_seen',
  'sticky_chosen',
  'wish_swim',
  'wish_music',
  'wish_scholarship',
  'wish_none',
  'wish_swim_done',
  'wish_music_done',
  'wish_scholarship_done',
]) {
  if (!producedFlags.has(id)) errors.push(`伏笔标记 ${id} 没有任何事件生产`);
  if (!consumedFlags.has(id) && id !== 'sticky_chosen') errors.push(`伏笔标记 ${id} 没有任何条件消费`);
}
for (const rule of load<{ rules: { when?: Condition }[] }>('../src/data/appearance.json').rules) {
  collectConditionConsumers(rule.when);
}
for (const ending of load<{ endings: { condition?: Condition }[] }>('../src/data/endings.json').endings) {
  collectConditionConsumers(ending.condition);
}
// 这些由 core 直接读取，不在 JSON 条件里出现。
const coreConsumedFlags = new Set<string>([
  'crushA_rejected',
  'crushB_rejected',
  'crushC_rejected',
]);
const coreConsumedCounters = new Set<string>(['examPrep']);
for (const flag of trackedFlags) {
  if (!producedFlags.has(flag)) errors.push(`新标记 ${flag} 没有任何事件生产`);
  if (!consumedFlags.has(flag) && !coreConsumedFlags.has(flag)) {
    errors.push(`新标记 ${flag} 没有任何条件消费`);
  }
}
for (const counter of trackedCounters) {
  if (!producedCounters.has(counter)) errors.push(`新计数 ${counter} 没有任何事件生产`);
  if (!consumedCounters.has(counter) && !coreConsumedCounters.has(counter)) {
    errors.push(`新计数 ${counter} 没有任何条件消费`);
  }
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
  const castLines = [cast.goodLine, cast.normalLine, ...(cast.lines ?? [])].filter((line): line is string => typeof line === 'string');
  if (castLines.length === 0 || castLines.some((line) => !line.trim())) {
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

const artInput = loadArtValidationData();
const artErrors = validateScenery(artInput);
errors.push(...artErrors);

// 角色资源：mood 合法、说话人可映射、manifest 帧与头像齐全。
const characterManifestPath = new URL('../public/assets/characters/manifest.json', import.meta.url);
const characterManifest = JSON.parse(readFileSync(characterManifestPath, 'utf8')) as {
  npcs: { rows: Record<string, number> };
  characters: { rows: Record<string, number> };
  portraits: { entries: Record<string, { moods: string[] }> };
  cat: { animations: Record<string, [number, number]> };
};
const allCharacterEvents = allEvents;
const validMoods = ['calm', 'smile', 'awkward', 'sad'];
for (const event of allCharacterEvents) {
  if (event.mood && !validMoods.includes(event.mood)) errors.push(`事件 ${event.id} 的 mood 非法：${event.mood}`);
  if (event.speaker && !speakerToCharacter(event.speaker, null) && !event.speaker.includes('TA')) {
    // 室友 / 学长等可直接映射；未知说话人允许文字头像兜底，不报错。
    console.warn(`[角色] 说话人暂无专属头像，使用文字兜底：${event.speaker}`);
  }
}
// 所有实际会用到的头像变体都必须有 4 表情，包含大四换装与父母白发。
const expectedPortraits = [
  ...Object.keys(CHARACTER_DEFS).filter((id) => CHARACTER_DEFS[id].portrait).flatMap((id) => {
    const variants = [id];
    if (id === 'juan' || id === 'chen') variants.push(`${id}_y4`);
    if (id === 'lin') return ['lin_f', 'lin_m', 'lin_f_y4', 'lin_m_y4'];
    if (id === 'senior') variants.push('senior_f');
    if (id.startsWith('crush_')) variants.push(`${id}_m`);
    if (id === 'father' || id === 'mother') variants.push(`${id}_gray1`, `${id}_gray2`);
    return [...new Set(variants)];
  }),
];
for (const id of expectedPortraits) {
  const entry = characterManifest.portraits.entries[id];
  if (!entry) {
    errors.push(`角色 ${id} 缺少头像配置`);
    continue;
  }
  for (const mood of validMoods) {
    if (!entry.moods.includes(mood)) errors.push(`角色 ${id} 缺少 ${mood} 表情`);
    const file = new URL(`../public/assets/characters/portraits/${id}-${mood}.png`, import.meta.url);
    if (!existsSync(file)) errors.push(`角色头像文件不存在：${id}-${mood}.png`);
  }
  const walkRow = characterManifest.characters.rows[id];
  if (walkRow === undefined) errors.push(`角色 ${id} 缺少行走图`);
}
for (const animation of ['walk', 'sit', 'lie', 'rub', 'follow']) {
  if (!characterManifest.cat.animations[animation]) errors.push(`橘猫缺少动画：${animation}`);
}
for (const id of Object.keys(FIXED_NPC_DEFS)) {
  if (characterManifest.characters.rows[id] === undefined) errors.push(`固定 NPC ${id} 缺少行走图`);
}
for (const outfit of OUTFITS) {
  for (let slot = 0; slot < NPC_LOOK_COUNT; slot++) {
    const id = npcLookId(outfit, slot);
    if (characterManifest.npcs.rows[id] === undefined) errors.push(`路人外观 ${id} 缺少图集行`);
  }
}

// 音频数据与文件：8 首音乐、24 场景环境音、全部 SFX。
const audioConfig = load<{
  music: Record<string, { file: string }>;
  ambience: Record<string, { cue: string }>;
  weather: Record<string, { cue: string }>;
  sfx: Record<string, { file: string }>;
}>('../src/data/audio.json');
for (const cue of MUSIC_CUES) {
  if (!audioConfig.music[cue]) errors.push(`audio.json 缺少音乐：${cue}`);
}
for (const scene of scenes) {
  if (!audioConfig.ambience[scene.id]) errors.push(`audio.json 缺少场景环境音：${scene.id}`);
}
for (const key of SFX_KEYS) {
  if (!audioConfig.sfx[key]) errors.push(`audio.json 缺少音效：${key}`);
}
const audioManifest = load<{
  music: Record<string, unknown>;
  ambience: Record<string, unknown>;
  sfx: Record<string, unknown>;
}>('../public/assets/audio/manifest.json');
for (const cue of MUSIC_CUES) {
  if (!audioManifest.music[cue]) errors.push(`音频 manifest 缺少音乐：${cue}`);
}
for (const key of SFX_KEYS) {
  if (!audioManifest.sfx[key]) errors.push(`音频 manifest 缺少音效：${key}`);
}
for (const [id, config] of Object.entries(audioConfig.ambience)) {
  if (!audioManifest.ambience[config.cue]) errors.push(`场景 ${id} 的环境音文件缺失：${config.cue}`);
}
for (const [weather, config] of Object.entries(audioConfig.weather)) {
  if (!audioManifest.ambience[config.cue]) errors.push(`天气 ${weather} 的环境音文件缺失：${config.cue}`);
}

const textLint = lintText();
for (const issue of textLint.issues) {
  if (issue.severity === 'error') errors.push(`[文案] ${issue.file} ${issue.at}：${issue.message}`);
}
if (textLint.warnings > 0) {
  console.warn(`⚠ 文案重复句警告 ${textLint.warnings} 条（不阻断校验，详见 npm run lint:text）`);
}

if (errors.length === 0) {
  const reachabilityErr = validateReachability();
  // T17：可达性校验默认阻断（可用 --no-reachability-strict 临时降级为警告）
  const reachBlocking = !process.argv.includes('--no-reachability-strict');
  if (reachabilityErr > 0 && reachBlocking) {
    console.error(`\n❌ 可达性校验发现 ${reachabilityErr} 个错误（默认阻断）`);
    process.exit(1);
  }
  if (reachabilityErr > 0) {
    console.warn(`⚠ 可达性校验发现 ${reachabilityErr} 个数据问题（--no-reachability-strict 降级为警告）`);
  }
  // T8：flag 一致性检查默认阻断（每个保留的 flag 至少影响一处后续）
  const flagStrict = !process.argv.includes('--no-flag-strict');
  const flagErr = checkFlags({ strict: flagStrict });
  if (flagStrict && flagErr > 0) {
    process.exit(flagErr);
  }
  console.log(
    `✅ 数据校验通过：${requiredEvents.length} 个必经事件、${randomEvents.length} 个旧随机事件、` +
      `${campusEvents.length} 个校内事件、${cityEvents.length} 个校外事件、` +
      `${payoffEvents.length} 个伏笔兑现、${crushEvents.length} 个心动 / 单身事件、` +
      `${roommates.events.length} 个室友事件（${roommates.roommates.length} 位室友）、` +
      `${majorComputerEvents.length + majorFinanceEvents.length + majorMedicineEvents.length + majorArtEvents.length} 个专业专属事件、` +
      `${seniorEvents.length + crushBEvents.length + crushCEvents.length + extraChainEvents.length + openingEvents.length} 条剧情链事件、` +
      `${frameCounts.groupchat + frameCounts.call + frameCounts.checklist + frameCounts.wall} 个叙事框架事件、` +
      `${normalPasserby} 句路人气泡（emo ${emoPasserby} 句）、${innerTotal} 句内心 OS、` +
      `${advice.length} 张建议卡、${titles.length} 个称号、${farewell.cast.length} 位送别人物、` +
      `${scenes.length} 个场景美术配置（${artInput.manifest ? Object.keys(artInput.manifest.frames).length : 0} 个图集帧）、${timeline.segments.length} 个学期、${endings.length} 个结局、` +
      `${resumes.fictional.length} 份虚构简历、${interview.questions.length} 道面试题`,
  );
  process.exit(0);
}

console.error(`❌ 发现 ${errors.length} 个错误：`);
for (const error of errors) {
  console.error(`  - ${error}`);
}
process.exit(1);
