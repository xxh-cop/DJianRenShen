/**
 * 结局报告：把状态、结局、室友结果与送别人物整理成一份可直接渲染的数据。
 * 建议卡、称号、试玩码的选择逻辑都在 core，报告界面只负责显示。
 */
import { resolveAdvice } from './advice';
import type { AdviceCard, AdviceCategory } from './advice';
import type { RemindRule } from './reminders';
import { decodePlayCode, encodePlayCode } from './playcode';
import type { PlayCodeContext } from './playcode';
import { resolveLocalized } from './text';
import { mainTitle, resolveTitles } from './titles';
import type { TitleDef, TitleResult } from './titles';
import type { EndingDef } from './endings';
import { PATH_NAMES } from './endings';
import forksData from '../data/forks.json' with { type: 'json' };
import type { ForkResult, GameEvent, GameState, LocalizedText, RoommateResult } from './types';
import type { FarewellCastResult } from './farewell';
import { ticketStubs } from './ticket';
import type { TicketStub } from './ticket';
import { seenViews } from './views';

/* ------------------------------ C7：关键节点 & 资料来源 ------------------------------ */

export interface KeyNodeOfficial {
  name: string;
  domain: string;
}

export interface KeyNodeDef {
  id: string;
  order: number;          // F8：整数排序，order 小的排前面
  stage: string;          // 大一上 / 大一下 / 大四下
  title: string;
  when: string;           // 相对时间描述（占位 TODO 也可）
  prepare: string;        // 准备方式
  official: KeyNodeOfficial;
  tags: string[];          // 考研 / 就业 / 考公 / 保研 / 通用
  sourceCards: string[];
  verified: boolean;
  remind?: RemindRule;
}

export interface SourceDef {
  id: string;
  name: string;
  domain: string;
  url: string;
}

/** 三年路线图的一个阶段条目 */
export interface RoadmapEntry {
  stage: string;
  scenes: string[];       // 该阶段经过的场景 id
  forks: { forkId: string; branchId: string; label: string }[];
  roommates: { id: string; name: string; wentTo: string }[];
}

/** 时间窗口条目：本局出现过的路牌 */
export interface TimeWindowEntry {
  id: string;
  nodeId?: string;        // 对应 keyNodes.id
  title: string;
  result: 'caught' | 'missed';
  when?: string;          // 对应 keyNode.when
  prepare?: string;
  official?: KeyNodeOfficial;
}

/** 关键节点清单条目 */
export interface KeyNodeEntry {
  id: string;
  nodeId?: string;
  title: string;
  stage: string;
  when: string;
  prepare: string;
  official: KeyNodeOfficial;
  tags: string[];
  matched: boolean;       // 岔路 tags 命中 → 排前面高亮
  missedWindow: boolean;  // 对应路牌本局出现过但错过了
  verified: boolean;
}

/** 资料来源条目 */
export interface SourceEntry {
  id: string;
  name: string;
  domain: string;
  url: string;
  used: boolean;          // 本局实际用到了
}

/* ------------------------------ 现有接口扩展 ------------------------------ */

export interface ReportData {
  threeYears: Record<string, string>;
  shareQuotes: Record<string, string>;
  smallTasks: string[];
}

export interface ReportReplay {
  eventId: string;
  /** 当时的选择场景，例如「大二结束时选的方向」 */
  replay: string;
  /** 实际选择 */
  choice: string;
  /** 如果当时没这么做 */
  ifNot: string;
}

export interface AfterstoryItem {
  name: string;
  role: string;
  text: string;
}

export interface ShareReport {
  title: string;
  endingName: string;
  majorName: string;
  quote: string;
  seed: number;
  attrs: GameState['attrs'];
  money: number;
  /** 毕业车票上的痕迹（按遇到顺序） */
  stubs: TicketStub[];
  /** 看过的风景（kind 列表） */
  views: string[];
}

/** T15：四个人的四条路 */
export interface FourPathNode {
  label: string;
  status: 'caught' | 'missed' | 'locked';
}

export interface FourPath {
  id: string;
  name: string;
  /** 中文路线名，如 深造 / 就业 / 考公 / 自由 */
  route: string;
  isYou: boolean;
  nodes: FourPathNode[];
  result: string;
}

export interface ReportModel {
  ending: EndingDef;
  majorName: string;
  threeYears: string;
  /** story-v2: 决定性节点句子，如"你赶上了夏令营" */
  deciderNode: string;
  /** T15：四个人的四条路（你 + 阿卷 / 老陈 / 小林） */
  fourPaths?: FourPath[];
  /** T15：心动对象（如果有） */
  crush?: AfterstoryItem | null;
  afterstory: AfterstoryItem[];
  replays: ReportReplay[];
  advice: AdviceCard[];
  smallTasks: string[];
  titles: TitleResult[];
  mainTitle: string;
  share: ShareReport;
  playCode: string;
  durationSeconds: number;
  /** 快速报告只保留去向 / 三建议卡 / 分享卡 */
  quick: boolean;
  /* ---------------- C7 三屏报告 ---------------- */
  /** 三屏报告开关（快速模式强制 true；完整模式也显示这三屏） */
  threeScreen: boolean;
  /** 快速 1080×1920 清单图片导出数据 */
  manifest?: { title: string; major: string; seed: number; date: string };
  /** 开局填写的入学年份（可跳过）——.ics 导出用 */
  enrollYear?: number;
  /** Screen A：你的四年（按阶段排列的路线图） */
  roadmap?: RoadmapEntry[];
  /** Screen B：时间窗口（本局路牌结果） */
  windows?: TimeWindowEntry[];
  /** Screen C：关键节点清单（按岔路 tags 排序 + 错过标记） */
  keyNodes?: KeyNodeEntry[];
  /** 资料来源面板 */
  sources?: SourceEntry[];
}

export interface BuildReportInput {
  state: GameState;
  ending: EndingDef;
  endings: EndingDef[];
  events: GameEvent[];
  majorNames: Record<string, string>;
  titles: TitleDef[];
  adviceCards: AdviceCard[];
  reportData: ReportData;
  roommates: RoommateResult[];
  farewell: FarewellCastResult[];
  /** 心动线后日谈；为空时使用单身后日谈 */
  crushAfterstory: AfterstoryItem | null;
  singleAfterstory: string;
  durationSeconds: number;
  quick?: boolean;
  /* ---------------- C7 新增依赖 ---------------- */
  keyNodes?: KeyNodeDef[];
  sources?: SourceDef[];
  /** 开局填写的入学年份（可跳过）——.ics 导出用 */
  enrollYear?: number;
}

function textOf(value: LocalizedText | undefined, state: GameState): string {
  if (!value) return '';
  return resolveLocalized(value, state);
}

/** 从带 key 的历史里均匀挑 5 个关键时刻 */
function pickReplays(state: GameState, events: GameEvent[], limit = 5): ReportReplay[] {
  const byId = new Map(events.map((event) => [event.id, event]));
  const moments: ReportReplay[] = [];

  for (const entry of state.history) {
    if (!entry.event) continue;
    const event = byId.get(entry.event);
    if (!event?.key) continue;
    const option = event.options.find((item) => item.id === entry.choice);
    moments.push({
      eventId: event.id,
      replay: event.key.replay,
      choice: option ? textOf(option.text, state) : entry.choice ?? '',
      ifNot: event.key.ifNot ?? '',
    });
  }

  if (moments.length <= limit) return moments;
  const picked: ReportReplay[] = [];
  const used = new Set<number>();
  for (let i = 0; i < limit; i++) {
    const index = Math.round((i * (moments.length - 1)) / (limit - 1));
    if (!used.has(index)) {
      used.add(index);
      picked.push(moments[index]);
    }
  }
  for (let i = 0; picked.length < limit && i < moments.length; i++) {
    if (!used.has(i)) {
      used.add(i);
      picked.push(moments[i]);
    }
  }
  return picked;
}

/** 用种子确定性地挑三件小事（按步长错开，不同局不一样） */
function pickSmallTasks(tasks: string[], seed: number, count = 3): string[] {
  if (tasks.length === 0) return [];
  const start = seed % tasks.length;
  const step = 3;
  const picked: string[] = [];
  for (let i = 0; i < count && i < tasks.length; i++) {
    picked.push(tasks[(start + i * step) % tasks.length]);
  }
  return picked;
}

function buildAfterstory(
  roommates: RoommateResult[],
  farewell: FarewellCastResult[],
  crushAfterstory: AfterstoryItem | null,
  singleAfterstory: string,
): AfterstoryItem[] {
  const items: AfterstoryItem[] = [];
  for (const roommate of roommates) {
    items.push({ name: roommate.name, role: '室友', text: roommate.outcome.text });
  }
  for (const cast of farewell) {
    if (cast.id === 'juan' || cast.id === 'chen' || cast.id === 'lin' || cast.id === 'crush') continue;
    // 没到站台的人发来的消息，也出现在报告里
    if (cast.messageOnly && cast.absentMessage) {
      items.push({ name: cast.name, role: cast.role, text: cast.absentMessage });
      continue;
    }
    if (!cast.afterstory) continue;
    items.push({ name: cast.name, role: cast.role, text: cast.afterstory });
  }
  if (crushAfterstory) {
    items.push(crushAfterstory);
  } else {
    items.push({ name: '写给自己', role: '后日谈', text: singleAfterstory });
  }
  return items;
}

/** 报告关闭、阅读时间结算后，用最终总秒数重编码同一个 DK1 试玩码。 */
export function reportPlayCodeForDuration(input: BuildReportInput, durationSeconds: number): string {
  const { state } = input;
  const replays = pickReplays(state, input.events);
  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));
  return encodePlayCode(
    {
      major: state.major,
      endingId: input.ending.id,
      titleId: mainTitle(resolveTitles(state, input.titles))?.id ?? '',
      durationSeconds,
      choices: replays.map((item) => ({
        eventId: item.eventId,
        choiceId: state.history.find((entry) => entry.event === item.eventId)?.choice ?? '',
      })),
    },
    {
      endingIds: input.endings.map((item) => item.id),
      titleIds: input.titles.map((item) => item.id),
      keyEvents,
    },
  );
}

/* ------------------------------ T15：四个人的四条路 ------------------------------ */

/** 每条路线要赶的 3 个关键节点（对应 opportunities 里的机会 id） */
const PATH_NODES: Record<string, { id: string; label: string }[]> = {
  study: [
    { id: 'cet6', label: '英语六级' },
    { id: 'summer_camp', label: '夏令营' },
    { id: 'pre_recommend', label: '预推免' },
  ],
  job: [
    { id: 'internship', label: '暑期实习' },
    { id: 'early_batch', label: '秋招提前批' },
    { id: 'autumn_recruit', label: '秋招' },
  ],
  civil: [
    { id: 'civil_mock', label: '行测模考' },
    { id: 'guokao_signup', label: '国考报名' },
    { id: 'shengkao', label: '省考' },
  ],
  free: [
    { id: 'portfolio', label: '作品集' },
    { id: 'innovation_contest', label: '创新竞赛' },
    { id: 'studio_offer', label: '工作室 offer' },
  ],
};

const ROOMMATE_ROUTE: Record<string, { route: string; label: string }> = {
  juan: { route: 'study', label: '深造' },
  chen: { route: 'free', label: '自由' },
  lin: { route: 'civil', label: '考公' },
};

/** 室友的 3 个节点状态由结局 id 推导（相同结局固定） */
const ROOMMATE_STATUS: Record<string, FourPathNode['status'][]> = {
  juan_rested: ['caught', 'caught', 'caught'],
  juan_retry: ['caught', 'missed', 'missed'],
  chen_tried: ['caught', 'caught', 'caught'],
  chen_side: ['caught', 'missed', 'locked'],
  lin_seen: ['caught', 'caught', 'caught'],
  lin_quiet: ['caught', 'missed', 'locked'],
};

function windowStatus(state: GameState, oppId: string, quick: boolean): FourPathNode['status'] {
  if (state.flags.includes(`opt_${oppId}_taken`)) return 'caught';
  if (oppId === 'internship' && state.flags.includes('internship_done')) return 'caught';
  if (!quick) {
    const hit = (state.windows ?? []).find((w) => w.id === oppId);
    if (!hit) return 'locked';
    return hit.result === 'taken' ? 'caught' : 'missed';
  }
  return 'missed';
}

function buildFourPaths(input: BuildReportInput): FourPath[] {
  const { state, ending, roommates } = input;
  const quick = input.quick ?? state.mode === 'quick';
  const youRouteKey = ending.path ?? state.path ?? 'free';
  const youRoute = PATH_NAMES[youRouteKey] ?? '自己的路';
  const youNodes: FourPathNode[] = (PATH_NODES[youRouteKey] ?? PATH_NODES.free).map((n) => ({
    label: n.label,
    status: windowStatus(state, n.id, quick),
  }));

  const rows: FourPath[] = [
    {
      id: 'you',
      name: state.name || '你',
      route: youRoute,
      isYou: true,
      nodes: youNodes,
      result: ending.name,
    },
  ];

  for (const rm of roommates) {
    const meta = ROOMMATE_ROUTE[rm.id] ?? { route: 'free', label: '自由' };
    const defs = PATH_NODES[meta.route] ?? PATH_NODES.free;
    const statuses = ROOMMATE_STATUS[rm.outcome.id] ?? ['locked', 'locked', 'locked'];
    rows.push({
      id: rm.id,
      name: rm.name,
      route: meta.label,
      isYou: false,
      nodes: defs.map((n, i) => ({ label: n.label, status: statuses[i] ?? 'locked' })),
      result: rm.outcome.name,
    });
  }
  return rows;
}

/** 组装报告数据；同输入结果固定，方便测试与分享 */
export function buildReport(input: BuildReportInput): ReportModel {
  const { state, ending, reportData } = input;
  const fourPaths = buildFourPaths(input);
  const titles = resolveTitles(state, input.titles);
  const main = mainTitle(titles);
  let advice = resolveAdvice(state, input.adviceCards);

  // C7：岔路 tags 加权——match branchId 的 advice.category 加分，排前面
  advice = reweightAdviceForForks(advice, state.forks ?? []);
  const replays = pickReplays(state, input.events);

  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));

  const ctx: PlayCodeContext = {
    endingIds: input.endings.map((item) => item.id),
    titleIds: input.titles.map((item) => item.id),
    keyEvents,
  };

  const playCode = encodePlayCode(
    {
      major: state.major,
      endingId: ending.id,
      titleId: main?.id ?? '',
      durationSeconds: input.durationSeconds,
      choices: replays.map((item) => ({
        eventId: item.eventId,
        choiceId: state.history.find((entry) => entry.event === item.eventId)?.choice ?? '',
      })),
    },
    ctx,
  );

  return {
    ending,
    majorName: input.majorNames[state.major] ?? state.major,
    // story-v2：三年后按「路线 × 结局」取文案；专业文案只作为旧数据兜底
    threeYears: ending.threeYears
      ?? reportData.threeYears[state.major]
      ?? reportData.threeYears.default
      ?? '',
    deciderNode: ending.deciderNode ?? '',
    fourPaths,
    crush: input.crushAfterstory,
    afterstory: buildAfterstory(
      input.roommates,
      input.farewell,
      input.crushAfterstory,
      input.singleAfterstory,
    ),
    replays,
    advice: input.quick ? advice.slice(0, 3) : advice,
    quick: input.quick ?? false,
    smallTasks: pickSmallTasks(reportData.smallTasks, state.seed),
    titles,
    mainTitle: main?.name ?? '准时毕业',
    share: {
      title: main?.name ?? '准时毕业',
      endingName: ending.name,
      majorName: input.majorNames[state.major] ?? state.major,
      quote: reportData.shareQuotes[ending.id] ?? reportData.shareQuotes.default ?? '',
      seed: state.seed,
      attrs: { ...state.attrs },
      money: state.money,
      stubs: ticketStubs(state),
      views: seenViews(state).map((view) => view.kind),
    },
    playCode,
    durationSeconds: input.durationSeconds,
    /* ---------------- C7 三屏 ---------------- */
    threeScreen: true,
    manifest: {
      title: main?.name ?? '准时毕业',
      major: input.majorNames[state.major] ?? state.major,
      seed: state.seed,
      date: new Date().toISOString().slice(0, 10),
    },
    enrollYear: input.enrollYear,
    roadmap: input.keyNodes ? buildRoadmap(input) : undefined,
    windows: input.keyNodes ? buildTimeWindows(input) : undefined,
    keyNodes: input.keyNodes ? buildKeyNodesList(input) : undefined,
    // F8：资料来源为空（verified 节点无引用 sourceCards）时 sources 返回 []；UI 检查长度跳过 section
    sources: input.sources ? buildSourcesList(input) : undefined,
  };
}

/* ------------------------------ C7 三屏数据计算 ------------------------------ */

const STAGES: { year: number; term: 'autumn' | 'spring'; label: string }[] = [
  { year: 1, term: 'autumn', label: '大一上' },
  { year: 1, term: 'spring', label: '大一下' },
  { year: 2, term: 'autumn', label: '大二上' },
  { year: 2, term: 'spring', label: '大二下' },
  { year: 3, term: 'autumn', label: '大三上' },
  { year: 3, term: 'spring', label: '大三下' },
  { year: 4, term: 'autumn', label: '大四上' },
  { year: 4, term: 'spring', label: '大四下' },
];

function buildRoadmap(input: BuildReportInput): RoadmapEntry[] {
  const { state, keyNodes } = input;
  if (!keyNodes) return [];
  const out: RoadmapEntry[] = STAGES.map((s) => ({
    stage: s.label,
    scenes: [],
    forks: [],
    roommates: [],
  }));

  // 岔路：state.forks → roadmaps
  // 查表：forks.json 里每个 fork 的 branches[].label 是中文（"深造"/"就业"/"考公"/"自由"）
  const forkLabelLookup = new Map<string, string>();
  for (const fork of forksData.forks) {
    for (const branch of fork.branches) {
      forkLabelLookup.set(`${fork.id}::${branch.id}`, branch.label);
    }
  }
  for (const fr of state.forks ?? []) {
    const forkTerm = STAGES.findIndex((s) => s.year === (fr as any).year && s.term === (fr as any).term);
    if (forkTerm >= 0) {
      const key = `${fr.forkId}::${fr.branchId}`;
      const label = forkLabelLookup.get(key) ?? PATH_NAMES[fr.branchId] ?? fr.branchId;
      out[forkTerm].forks.push({ forkId: fr.forkId, branchId: fr.branchId, label });
    }
  }

  // 室友去向：roommates Result 里的 outcome.text → 简化映射
  for (const rm of input.roommates) {
    // 全部塞到大四下（简化）
    out[7].roommates.push({ id: rm.id, name: rm.name, wentTo: rm.outcome.text });
  }

  return out;
}

function buildTimeWindows(input: BuildReportInput): TimeWindowEntry[] {
  const { state, keyNodes } = input;
  if (!keyNodes) return [];
  const wins = state.windows ?? [];
  // 先简化：state.windows 里的每一项 → 找 keyNodes 里 id 匹配的（或先塞占位）
  return wins.map((w, i) => {
    const node = keyNodes.find((k) => k.id === (w as any).nodeId || k.id === (w as any).report);
    return {
      id: (w as any).id ?? `win_${i}`,
      nodeId: node?.id,
      title: (w as any).label ?? node?.title ?? '机会路牌',
      result: (w as any).result ?? ((w as any).caught ? 'caught' : 'missed'),
      when: node?.when,
      prepare: node?.prepare,
      official: node?.official,
    };
  });
}

function buildKeyNodesList(input: BuildReportInput): KeyNodeEntry[] {
  const { state, keyNodes } = input;
  if (!keyNodes) return [];

  // F8：只显示 verified=true 的节点（内容团队核实过的）
  const verifiedNodes = keyNodes.filter((kn) => kn.verified);
  if (verifiedNodes.length === 0) return [];

  // 岔路 tags 匹配：state.forks 里所有 branch → 收集命中的 tags
  const matchedTags = new Set<string>();
  for (const fr of state.forks ?? []) {
    const branchTags = (fr as any).tags ?? [];
    for (const t of branchTags) matchedTags.add(t);
    // C5 ForkBranch 里有 flag，也可对应 tag
    if (fr.branchId === 'kaoyan') matchedTags.add('考研');
    if (fr.branchId === 'job') matchedTags.add('就业');
    if (fr.branchId === 'baoyan') matchedTags.add('保研');
    if (fr.branchId === 'gwy') matchedTags.add('考公');
  }

  // 错过的路牌对应节点：state.windows 里 result='missed' 的 nodeId
  const missedNodeIds = new Set<string>();
  for (const w of state.windows ?? []) {
    if ((w as any).result === 'missed') {
      const nid = (w as any).nodeId ?? (w as any).report;
      if (nid) missedNodeIds.add(nid);
    }
  }

  const entries: KeyNodeEntry[] = verifiedNodes.map((kn) => ({
    id: kn.id,
    nodeId: kn.id,
    title: kn.title,
    stage: kn.stage,
    when: kn.when,
    prepare: kn.prepare,
    official: kn.official,
    tags: kn.tags,
    matched: kn.tags.some((t) => matchedTags.has(t)),
    missedWindow: missedNodeIds.has(kn.id),
    verified: kn.verified,
  }));

  // F8：按 order 字段排序（内容团队定义的时间顺序）；同 order 里 matched=true 排前面
  entries.sort((a, b) => {
    const ka = keyNodes.find((k) => k.id === a.id);
    const kb = keyNodes.find((k) => k.id === b.id);
    const oa = ka?.order ?? 999;
    const ob = kb?.order ?? 999;
    if (oa !== ob) return oa - ob;
    if (a.matched !== b.matched) return a.matched ? -1 : 1;
    return a.stage.localeCompare(b.stage);
  });

  // 限制最多 12 条
  return entries.slice(0, 12);
}

function buildSourcesList(input: BuildReportInput): SourceEntry[] {
  const { keyNodes, sources } = input;
  if (!sources) return [];
  const usedIds = new Set<string>();
  if (keyNodes) {
    for (const kn of keyNodes) {
      for (const sc of kn.sourceCards) usedIds.add(sc);
    }
  }
  return sources.map((s) => ({ ...s, used: usedIds.has(s.id) }));
}

/* ---------------- C7：建议卡岔路 tags 加权 ---------------- */

const BRANCH_TO_CATEGORY: Record<string, AdviceCategory> = {
  kaoyan: 'major',
  baoyan: 'major',
  job: 'career',
  gwy: 'career',
};

function reweightAdviceForForks(cards: AdviceCard[], forks: ForkResult[]): AdviceCard[] {
  if (forks.length === 0) return cards;
  const matchedCategories = new Set<AdviceCategory>();
  for (const fr of forks) {
    const cat = BRANCH_TO_CATEGORY[fr.branchId];
    if (cat) matchedCategories.add(cat);
  }
  if (matchedCategories.size === 0) return cards;
  const sorted = [...cards];
  sorted.sort((a, b) => {
    const aHit = matchedCategories.has(a.category) ? 1 : 0;
    const bHit = matchedCategories.has(b.category) ? 1 : 0;
    if (aHit !== bHit) return bHit - aHit; // 命中的排前面
    return (a.priority ?? 50) - (b.priority ?? 50);
  });
  return sorted;
}

/** 把试玩码还原成可读数据（供问卷 / 调试脚本使用） */
export function decodeReportCode(
  code: string,
  input: { endings: EndingDef[]; events: GameEvent[]; titles: TitleDef[]; majorNames: Record<string, string> },
): {
  majorName: string;
  endingName: string;
  titleName: string;
  durationSeconds: number;
  choices: { eventTitle: string; choice: string }[];
} {
  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));
  const decoded = decodePlayCode(code, {
    endingIds: input.endings.map((item) => item.id),
    titleIds: input.titles.map((item) => item.id),
    keyEvents,
  });
  const byId = new Map(input.events.map((event) => [event.id, event]));
  return {
    majorName: input.majorNames[decoded.major] ?? decoded.major,
    endingName: input.endings.find((item) => item.id === decoded.endingId)?.name ?? decoded.endingId,
    titleName: input.titles.find((item) => item.id === decoded.titleId)?.name ?? '（无）',
    durationSeconds: decoded.durationSeconds,
    choices: decoded.choices.map((choice) => {
      const event = byId.get(choice.eventId);
      const option = event?.options.find((item) => item.id === choice.choiceId);
      return {
        eventTitle: event?.key?.replay ?? event?.id ?? choice.eventId,
        choice: option ? resolveLocalized(option.text, { major: decoded.major }) : choice.choiceId,
      };
    }),
  };
}
