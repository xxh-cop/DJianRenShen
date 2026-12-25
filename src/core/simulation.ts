/**
 * 平衡模拟：在 Node 里用 core 纯逻辑自动走完四年。
 * 不依赖 Phaser / DOM / 文件系统，数据由调用方传入。
 */
import { computeAppearance } from './appearance';
import type { AppearanceData } from './appearance';
import { apply } from './effects';
import { applyPicks, pickableItems } from './checklist';
import { resolveAtTrigger } from './eventSwap';
import { resolveEnding } from './endings';
import type { EndingDef } from './endings';
import { resolveRoommateOutcomes } from './roommates';
import type { RoommateData } from './types';
import {
  isOpportunityActive,
  opportunitiesForScene,
  tryTakeOpportunity,
} from './opportunities';
import type { Opportunity } from './opportunities';
import {
  HR_RESULT_READ_SECONDS,
  INTERVIEW_RESULT_READ_SECONDS,
  MINIGAME_INSTRUCTION_MS,
  MINIGAME_RESULT_MS,
  isMinigameId,
  minigameDef,
  simulateMinigame,
} from './minigames';
import type { InterviewData } from './interview';
import { RNG } from './rng';
import type { ResumeData } from './resume';
import { scheduleScene } from './scheduler';
import { scheduleStickyRecovery, setupOpeningStory } from './storySetup';
import { createSetupState } from './setup';
import type { MajorDef, TraitDef } from './setup';
import { resolveLocalized } from './text';
import { nextSceneRef, resolveTimeline, sceneLink, sceneStart } from './timeline';
import type { TimelineData } from './timeline';
import type { EventOption, GameEvent, GameState } from './types';
import { walkSpeedFor } from './walkFeel';
import { MODE_CONFIG } from './mode';
import type { GameMode } from './mode';

export const BOTS = ['random', 'juan', 'lie', 'social', 'romance', 'single'] as const;
export type BotKind = (typeof BOTS)[number];

export const BOT_NAMES: Record<BotKind, string> = {
  random: '随机型',
  juan: '卷王型',
  lie: '躺平型',
  social: '社交型',
  romance: '恋爱型',
  single: '单身型',
};

/** 预估时长参数：阶段 26 节奏优化后按 12 字/秒、平均选择 1 秒估算。 */
export const READING_CHARS_PER_SECOND = 12;
export const CHOICE_SECONDS = 1;
/** 转场时长（秒），与 game/Transition.ts 保持一致 */
export const TRANSITION_SECONDS = { scene: 0.25, semester: 0.9, train: 1.6 } as const;

/** 好结局：理想 Offer 与稳稳起步 */
// story-v2：每条路线的好结局（推免上岸 / 考研上岸 / 理想 Offer / 上岸 / 作品被看见）
export const GOOD_ENDINGS = ['baoyan', 'kaoyan_pass', 'ideal_offer', 'civil_pass', 'free_seen'];

/**
 * 机器人偏好。任务里的「卷 / 躺」没有直接对应的 tag，
 * 这里映射到已有标签：卷 = 学习 / 求职 / 赚钱，躺 = 偷懒 / 独处 / 生活 / 搞笑。
 */
const BOT_TAG_WEIGHTS: Record<Exclude<BotKind, 'random'>, Record<string, number>> = {
  // 「自律」偏好规律作息与运动，不等于选择熬夜硬卷。
  juan: { 学习: 4, 自律: 5, 求职: 4, 赚钱: 2, 防坑: 1, 社交: 1, 生活: 1.5, 搞笑: 0.2, 偷懒: -3, 独处: -2 },
  lie: { 偷懒: 5, 独处: 4, 生活: 3, 搞笑: 2, 自律: -2, 社交: 1, 学习: -2, 求职: -2, 赚钱: -1, 防坑: 0 },
  social: { 社交: 5, 生活: 2, 自律: 1, 搞笑: 1, 求职: 1, 学习: 0.5, 独处: 0.5, 偷懒: 0, 恋爱: 1 },
  romance: { 恋爱: 6, 生活: 1, 学习: 1, 求职: 1, 自律: 0.5, 社交: 0.5, 独处: 0, 偷懒: 0 },
  single: { 独处: 4, 学习: 3, 自律: 2, 求职: 2, 赚钱: 2, 生活: 2, 社交: 1, 恋爱: -5, 偷懒: 0 },
};

/** 仅用于把真人操作折算成模拟通过率；不影响实际小游戏规则。 */
const BOT_DISCIPLINE: Record<BotKind, number> = {
  random: 1,
  juan: 1.28,
  lie: 0.7,
  social: 1.02,
  romance: 0.98,
  single: 1.06,
};

/**
 * 必经事件 / 心动线 / 旧测试事件还没写 tags，这里补一层模拟用标签。
 * 后续把标签回填进 JSON 后，可以删掉这张表。
 */
const OPTION_TAG_OVERRIDES: Record<string, Record<string, string[]>> = {
  report_arrival: { follow: ['社交'], walk: ['生活'], call: ['独处'] },
  meet_roommates: { greet: ['社交'], pack: ['学习'], sleep: ['偷懒'] },
  military_training: { stand: ['学习'], move: ['搞笑'], report: ['偷懒'] },
  club_fair: { join: ['社交'], take: ['生活'], leave: ['偷懒'] },
  course_grabbing: { refresh: ['学习'], fallback: ['生活'], wait: ['偷懒'] },
  first_final: { allnight: ['学习'], focus: ['自律', '学习'], sleep: ['偷懒'] },
  spring_festival: { honest: ['社交'], good: ['社交'], quiet: ['独处'] },
  major_harder: { library: ['学习'], team: ['社交'], later: ['偷懒'] },
  cet_exam: { push: ['学习'], reading: ['学习'], giveup: ['偷懒'] },
  choose_path: { job: ['求职'], study: ['学习'], civil: ['学习'], free: ['生活'] },
  first_internship: { plan: ['求职'], adjust: ['求职'], rest: ['偷懒'] },
  autumn_recruit: { spread: ['求职'], target: ['求职'], watch: ['偷懒'] },
  graduation: { photo: ['社交'], thanks: ['社交'], leave: ['独处'] },
  departure: { look: ['生活'], straight: ['求职'], dinner: ['社交'] },

  canteen_auntie: { smile: ['社交'], leave: ['独处'] },
  dorm_lights_out: { stay_up: ['学习'], sleep: ['偷懒'] },
  library_seat: { offer: ['社交'], ignore: ['学习'] },
  dorm_night_chat: { join: ['社交'], earphone: ['独处'] },
  mood_dip: { talk: ['社交'], alone: ['独处'] },
  senior_referral: { listen: ['求职'], brush: ['偷懒'] },
  night_snack: { order: ['生活'], hold: ['偷懒'] },
  rain_walk: { run: ['生活'], wait: ['学习'] },

  crush_talk: { active: ['恋爱'], open: ['社交'], self: ['独处'] },
  crush_style: { female: [], male: [] },
  crush_ideal: { progress: ['学习', '恋爱'], fun: ['生活'], gentle: ['恋爱'], none: ['独处'] },
  crush_meet_library: { talk: ['恋爱', '社交'], ignore: ['独处'] },
  crush_meet_library_friend: { help: ['社交'], book: ['学习'] },
  crush_note_match: { chat: ['恋爱', '社交'], back: ['独处'] },
  crush_note_mismatch: { friend: ['社交'], more: ['恋爱'] },
  crush_ask: { pursue: ['恋爱'], friend: ['社交'], pass: ['独处'] },
  crushA_quiz: { serious: ['学习', '恋爱'], tea: ['恋爱', '生活'], solo: ['独处'] },
  crushA_rank_gap: { talk: ['社交', '恋爱'], hide: ['独处'], cold: ['恋爱'] },
  crushA_meal: { together: ['恋爱', '生活'], treat: ['恋爱'], rest: ['独处'] },
  crushA_unexpected: { admit: ['恋爱'], friend: ['社交'], skip: ['学习'] },
  crushA_confess: { accept: ['恋爱'], reject: ['社交'], wait: ['生活'] },
  crushA_confess_wait: { accept: ['恋爱'], reject: ['社交'] },
  crush_fork_mismatch: { talk: ['社交'], force: ['恋爱'] },
  crush_recover_bbq: { eat: ['生活', '社交'], refuse: ['独处'] },
  crush_recover_cat: { pet: ['生活'], feed: ['生活'] },
  crush_final: { same: ['恋爱'], apart: ['独处'], talk: ['社交'] },
  juan_morning_run: { join: ['自律', '生活'], later: ['生活'], sleep: ['偷懒'] },
  juan_plan: { copy: ['自律', '学习'], praise: ['社交'], ignore: ['独处'] },
  juan_phone: { supper: ['社交', '自律'], message: ['社交'], ignore: ['独处'] },
  juan_subway_pale: { hospital: ['社交', '自律'], water: ['生活'], ignore: ['独处'] },
  juan_graduation: { photo: ['社交', '自律'], ask: ['社交'], leave: ['独处'] },
  solo_relatives: { fine: ['独处'], wait: ['独处'], down: ['独处'] },
  solo_valentine: { buy: ['生活'], walk: ['独处'], photo: ['生活'] },
  solo_roommate: { bless: ['社交'], fine: ['独处'], off: ['独处'] },
  title_solo: { shoot: [] },
  title_ningque: { sure: ['独处'] },
  title_missed: { reply: ['社交'], smile: ['独处'] },
};

function tagsOf(event: GameEvent, option: EventOption): string[] {
  return option.tags ?? OPTION_TAG_OVERRIDES[event.id]?.[option.id] ?? [];
}

/** 按 tag 权重挑选项；同分时用 RNG 决定，保证固定种子可复现 */
function chooseOption(bot: BotKind, event: GameEvent, rng: RNG): EventOption {
  // 不谈恋爱 / 不单身的机器人遇到心动事件时，尽量选不含「恋爱」的选项
  const avoidRomance = bot !== 'random' && bot !== 'romance' && event.category === '心动';
  let candidates = event.options;
  if (avoidRomance) {
    const nonRomance = event.options.filter((option) => !tagsOf(event, option).includes('恋爱'));
    if (nonRomance.length > 0) candidates = nonRomance;
  }
  // 单身型尊重拒绝：被表白时不在「答应」和「拖延」之间反复横跳。
  if (bot === 'single' && /^crush[ABC]_confess$/.test(event.id)) {
    const reject = event.options.find((option) => option.id === 'reject');
    if (reject) return reject;
  }

  if (bot === 'random') {
    return rng.pick(candidates);
  }

  const weights = BOT_TAG_WEIGHTS[bot];
  const scores = candidates.map((option) =>
    tagsOf(event, option).reduce((sum, tag) => sum + (weights[tag] ?? 0), 0),
  );
  const max = Math.max(...scores);
  const best = candidates.filter((_, index) => scores[index] === max);
  return best.length === 1 ? best[0] : rng.pick(best);
}

function fillText(text: string, state: GameState): string {
  const crush = state.flags.includes('crush_female')
    ? '小美'
    : state.flags.includes('crush_male')
      ? '小帅'
      : 'TA';
  return text.replace(/\{name\}/g, state.name || '你').replace(/\{crush\}/g, crush);
}

/** 阅读字数：只统计汉字与字母数字，标点不计 */
function readingChars(text: string): number {
  return [...text].filter((char) => /[\u4e00-\u9fa5A-Za-z0-9]/.test(char)).length;
}

/** 与 NarrativeFrame 实际显示的内容保持一致，避免只统计事件正文而漏掉聊天 / 清单。 */
function eventReadingText(event: GameEvent, state: GameState, optionId = ''): string {
  const parts: string[] = [];
  const add = (value: Parameters<typeof resolveLocalized>[0] | undefined): void => {
    if (value !== undefined) parts.push(fillText(resolveLocalized(value, state), state));
  };
  if (!event.frame) {
    add(event.title);
    add(event.text);
  } else if (event.frame === 'wall') {
    if (event.wall) {
      add(event.wall.title);
      for (const post of event.wall.posts ?? []) add(post);
    } else {
      add(event.text);
    }
  } else {
    add(event.title);
    add(event.text);
    if (event.frame === 'groupchat') {
      for (const line of event.chat ?? []) add(line.text);
    } else if (event.frame === 'call') {
      if (event.call) {
        const answered = ['answer', 'future', 'communicate'].includes(optionId);
        if (answered) for (const line of event.call.lines) add(line);
        else add(event.call.summary ?? '来电中，尚未接听');
      }
    } else if (event.frame === 'checklist' && event.checklist) {
      add(event.checklist.title);
      for (const item of event.checklist.items) add(item.text);
      add(event.checklist.remaining);
    }
  }
  return parts.join('');
}

export interface SimulationInput {
  timeline: TimelineData;
  events: GameEvent[];
  endings: EndingDef[];
  majors: MajorDef[];
  traits: TraitDef[];
  appearance: AppearanceData;
  /** 简历数据：HR 小游戏需要 */
  resumes: ResumeData;
  /** 面试题库与评级规则 */
  interview: InterviewData;
  /** 室友线结局配置，传入则结算室友结局 */
  roommates?: RoommateData;
  bot: BotKind;
  seed: number;
  /** 收集事件与选项序列，用于固定种子回放比对 */
  collectSequence?: boolean;
  gameMode?: GameMode;
  /** 阅读速度（字/秒），默认 8；只影响时长估算，不影响剧情结果。 */
  readingCharsPerSecond?: number;
  /** 平均每次选择耗时，默认 1.2 秒。 */
  choiceSeconds?: number;
  /** 快速模式机会（默认读 opportunities.json） */
  opportunities?: Opportunity[];
}

export interface SimulationResult {
  bot: BotKind;
  seed: number;
  major: string;
  trait: string;
  endingId: string;
  endingName: string;
  goodEnding: boolean;
  titles: string[];
  heartbroken: boolean;
  unrecovered: boolean;
  attrs: GameState['attrs'];
  money: number;
  yearEndAttrs: Record<number, GameState['attrs']>;
  eventCount: number;
  minigameCount: number;
  /** HR 的 6 秒是否过筛 */
  hrPassed: boolean;
  /** HR 过筛分数，用于平衡分析 */
  hrScore: number;
  /** 面试评级：A / B / C，没进面试或没参加时为空字符串 */
  interviewGrade: string;
  /** 是否真的进了面试间（通过 HR 筛选） */
  interviewAttended: boolean;
  /** 面试得分，用于平衡分析 */
  interviewScore: number;
  /** 室友毕业去向：室友 id → 结局 id */
  roommateOutcomes: Record<string, string>;
  /** 逆风小游戏：期末 / 考场的成功次数与总次数 */
  headwind: {
    final: { passed: number; played: number };
    exam: { passed: number; played: number };
  };
  /** 本局关键计数，用于检查自律路线是否真的成立 */
  counters: Record<string, number>;
  /** 实际经过的名场面 id（去重，按首次出现） */
  vistas: string[];
  /** 实际触发的小游戏 id（去重） */
  minigames: string[];
  distance: number;
  duration: {
    walkSeconds: number;
    readSeconds: number;
    choiceSeconds: number;
    transitionSeconds: number;
    minigameSeconds: number;
    /** 名场面占用的行走秒数（报表用，已包含在 walkSeconds 里） */
    vistaSeconds: number;
    farewellSeconds: number;
    reportSeconds: number;
    /** 不含送别 / 报告的旧口径，便于和历史数据比较 */
    gameplaySeconds: number;
    totalSeconds: number;
    /** 学年 → 该学年行走 / 阅读 / 选择 / 小游戏 / 转场秒数 */
    byYear: Record<string, number>;
    /** 事件 id → 正文、反馈、选择与该事件小游戏的预估秒数 */
    byEvent: Record<string, number>;
  };
  sequence?: string[];
  /** 事件 id → 本局触发次数；用于出现率与精简分析 */
  eventCounts?: Record<string, number>;
  /** 事件 id → 选项 id → 本局选择次数 */
  optionCounts?: Record<string, Record<string, number>>;
}

function locateScene(
  timeline: TimelineData,
  year: number,
  term: string,
  sceneId: string,
): { segmentIndex: number; sceneIndex: number } | null {
  for (let segmentIndex = 0; segmentIndex < timeline.segments.length; segmentIndex++) {
    const segment = timeline.segments[segmentIndex];
    if (segment.year !== year || segment.term !== term) continue;
    const sceneIndex = segment.scenes.findIndex((scene) => scene.scene === sceneId);
    if (sceneIndex >= 0) return { segmentIndex, sceneIndex };
  }
  return null;
}

/** 跑一局：返回结局、称号、逐年属性与预估时长 */
export function simulateRun(input: SimulationInput): SimulationResult {
  if (input.majors.length === 0 || input.traits.length === 0) {
    throw new Error('simulateRun: majors / traits 不能为空');
  }

  const gameMode = input.gameMode ?? 'full';
  const modeConfig = MODE_CONFIG[gameMode];
  const readingSpeed = input.readingCharsPerSecond ?? READING_CHARS_PER_SECOND;
  const choiceTime = input.choiceSeconds ?? CHOICE_SECONDS;
  const setupRng = new RNG(input.seed ^ 0x51ed270b);
  const major = setupRng.pick(input.majors);
  const trait = setupRng.pick(input.traits);
  const gender = setupRng.pick(['male', 'female']);
  const state = createSetupState({
    major,
    trait,
    gender,
    name: '模拟',
    seed: input.seed,
    mode: gameMode,
  });

  setupOpeningStory(state);
  const eventsById = new Map(input.events.map((event) => [event.id, event]));
  let timeline = resolveTimeline(input.timeline, state);

  let segmentIndex = 0;
  let sceneIndex = 0;
  let previousYear = timeline.segments[0]?.year ?? 0;
  let previousTerm = timeline.segments[0]?.term ?? '';

  let walkSeconds = 0;
  let vistaSeconds = 0;
  let readSeconds = 0;
  let choiceSeconds = 0;
  let transitionSeconds = 0;
  let minigameSeconds = 0;
  let eventCount = 0;
  let minigameCount = 0;
  const vistaIds: string[] = [];
  const minigameIds: string[] = [];
  let hrPassed = false;
  let hrScore = 0;
  let interviewScore = 0;
  let interviewAttended = false;
  let distance = 0;
  const headwind = {
    final: { passed: 0, played: 0 },
    exam: { passed: 0, played: 0 },
  };
  let heartbroken = false;
  const sequence: string[] = [];
  const eventCounts: Record<string, number> = {};
  const optionCounts: Record<string, Record<string, number>> = {};
  const yearEndAttrs: Record<number, GameState['attrs']> = {};
  const durationByYear: Record<string, number> = {};
  const durationByEvent: Record<string, number> = {};
  const addDuration = (year: number, eventId: string, seconds: number): void => {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const yearKey = String(year);
    durationByYear[yearKey] = (durationByYear[yearKey] ?? 0) + seconds;
    if (eventId) durationByEvent[eventId] = (durationByEvent[eventId] ?? 0) + seconds;
  };

  const choiceRng = new RNG(input.seed ^ 0x2545f491);
  const applyTakeChanges = (changes: ReturnType<typeof tryTakeOpportunity>['changes'], hardPush: boolean): void => {
    for (const c of changes) {
      if (c.key === 'energy') {
        state.energy = (c.value as number) ?? 0;
      } else if (c.key.startsWith('flag:')) {
        const flag = c.key.slice(5);
        if ((c.value as boolean) === true && !state.flags.includes(flag)) state.flags.push(flag);
      } else if (hardPush && c.key === 'mood' && c.delta === -10) {
        state.attrs.mood = Math.max(0, Math.min(100, state.attrs.mood + c.delta));
      }
    }
  };
  let firstScene = true;
  let lastSegmentIndex = -1;

  while (segmentIndex < timeline.segments.length) {
    // 进入新学期时按最新标记重新解析分支场景（例如秋招面试是否拿到 HR 通过）
    if (segmentIndex !== lastSegmentIndex) {
      timeline = resolveTimeline(input.timeline, state);
      lastSegmentIndex = segmentIndex;
    }
    const segment = timeline.segments[segmentIndex];
    const scene = segment?.scenes[sceneIndex];
    if (!segment || !scene) break;

    if (state.year !== segment.year || state.term !== segment.term || state.energy === undefined) {
      // 与 RoadScene 一致：每学期开始重置精力为 3；同一学期换场景不回满
      state.energy = 3;
    }
    state.year = segment.year;
    state.term = segment.term;
    state.sceneId = scene.scene;
    state.sceneIndex = sceneIndex;
    state.distance = distance;
    if (segment.year === 4 && segment.term === 'autumn' && scene.scene === 'dorm') {
      const recovery = scheduleStickyRecovery(state);
      if (recovery) state.pending.push(recovery);
    }

    if (!firstScene) {
      let transition = 0;
      // cutscene 型名场面自带过场（车窗视角等），不再叠加过场秒数。
      if (scene.vistaKind === 'cutscene') {
        // 跳过过场
      } else if (segment.term === 'winter' || segment.term === 'summer') {
        transition = TRANSITION_SECONDS.train;
      } else if (segment.year !== previousYear || segment.term !== previousTerm) {
        transition = TRANSITION_SECONDS.semester;
      } else if (sceneLink(timeline, segmentIndex, sceneIndex) !== 'walk') {
        // walk 衔接在 RoadScene 里不播路牌，模拟也不应计入。
        transition = TRANSITION_SECONDS.scene;
      }
      transitionSeconds += transition;
      addDuration(previousYear, '', transition);
    }
    firstScene = false;

    // F4 A'：行走时间全部走 walkFeel.walkSpeedFor()，与 RoadScene 保持一致
    const speedMul = computeAppearance(state, input.appearance).speedMul;
    const speed = walkSpeedFor({
      year: state.year,
      major: state.major,
      mode: gameMode,
      appearance: { speedMul },
      sceneSpeed: scene.speed ?? 1,
    });
    const sceneWalkSeconds = scene.length / Math.max(1, speed);
    walkSeconds += sceneWalkSeconds;
    addDuration(segment.year, `walk:${scene.scene}${scene.vista ? `:${scene.vista}` : ''}`, sceneWalkSeconds);
    if (scene.vista) {
      vistaSeconds += sceneWalkSeconds;
      if (!vistaIds.includes(scene.vista)) vistaIds.push(scene.vista);
    }
    distance += scene.length;

    const sceneSeed =
      (state.seed ^
        Math.imul(segmentIndex + 1, 0x9e3779b1) ^
        Math.imul(sceneIndex + 1, 0x85ebca6b)) >>>
      0;
    const sceneStartVal = sceneStart(timeline, segmentIndex, sceneIndex);
    const scheduled = scheduleScene({
      scene,
      sceneStart: sceneStartVal,
      state,
      rng: new RNG(sceneSeed),
      events: input.events,
    });

    // 快速模式机会与固定事件按路上的位置交错结算
    const sceneOpps = gameMode === 'quick'
      ? opportunitiesForScene(segment.year, segment.term, scene.scene).filter(
          (o) => isOpportunityActive(o, segment.year, segment.term, state.path)
            && !state.flags.includes(`opt_${o.id}_taken`),
        )
      : [];
    type Action =
      | { kind: 'event'; at: number; item: (typeof scheduled)[number] }
      | { kind: 'opp'; at: number; opp: Opportunity };
    const actions: Action[] = [
      ...scheduled.map((item) => ({ kind: 'event' as const, at: item.at - sceneStartVal, item })),
      ...sceneOpps.map((opp) => ({ kind: 'opp' as const, at: opp.at, opp })),
    ].sort((a, b) => a.at - b.at || (a.kind === 'event' ? 0 : 1) - (b.kind === 'event' ? 0 : 1));

    for (const action of actions) {
      if (action.kind === 'opp') {
        const opp = action.opp;
        if (state.flags.includes(`opt_${opp.id}_taken`)) continue;
        const affordable = state.energy >= opp.cost;
        const takeRate = input.bot === 'random' ? 0.6 : input.bot === 'lie' ? 0.22 : 1;
        const wantTake = affordable && (takeRate >= 1 || choiceRng.next() < takeRate);
        if (!wantTake) continue;
        const result = tryTakeOpportunity(opp, state);
        if (!result.ok) continue;
        applyTakeChanges(result.changes, result.hardPush === true);
        const oppSeconds = readingChars(opp.takeText) / readingSpeed + 1.0;
        readSeconds += oppSeconds;
        addDuration(state.year, opp.id, oppSeconds);
        state.history.push({
          year: state.year,
          term: state.term,
          scene: state.sceneId,
          event: opp.id,
          choice: 'take',
        });
        continue;
      }
      const item = action.item;
      const rawEvent = eventsById.get(item.eventId);
      if (!rawEvent) continue;
      const event = resolveAtTrigger(rawEvent, state, eventsById);

      const option = chooseOption(input.bot, event, choiceRng);
      eventCount += 1;
      eventCounts[event.id] = (eventCounts[event.id] ?? 0) + 1;
      optionCounts[event.id] = optionCounts[event.id] ?? {};
      optionCounts[event.id][option.id] = (optionCounts[event.id][option.id] ?? 0) + 1;

      const feedback = fillText(resolveLocalized(option.feedback, state), state);
      const eventReadSeconds = readingChars(eventReadingText(event, state, option.id) + feedback) / readingSpeed;
      readSeconds += eventReadSeconds;
      choiceSeconds += choiceTime;
      addDuration(state.year, event.id, eventReadSeconds + choiceTime);

      if (input.collectSequence) sequence.push(`${event.id}:${option.id}`);

      state.history.push({
        year: state.year,
        term: state.term,
        scene: state.sceneId,
        event: event.id,
        choice: option.id,
      });

      const pickLimit = event.checklist?.pick ?? 0;
      if (pickLimit > 0) {
        const pickIds = pickableItems(event, state).map((item) => item.id!);
        choiceRng.shuffle(pickIds);
        applyPicks(event, pickIds.slice(0, pickLimit), state);
      }
      const changes = apply(option.effect ?? {}, state);
      const minigameChange = changes.find((change) => change.key === 'minigame');
      if (minigameChange && isMinigameId(String(minigameChange.value))) {
        const id = String(minigameChange.value);
        const minigame = simulateMinigame(
          id,
          state,
          choiceRng,
          input.resumes,
          input.interview,
          BOT_DISCIPLINE[input.bot],
          input.bot === 'random' ? 'random' : input.bot === 'lie' ? 'worst' : 'best',
        );
        apply(minigame.effect, state);
        minigameCount += 1;
        if (!minigameIds.includes(id)) minigameIds.push(id);
        if (id === 'headwind' || id === 'headwind_exam' || id === 'headwind_civil_exam') {
          const bucket = id === 'headwind' ? headwind.final : headwind.exam;
          bucket.played += 1;
          if (minigame.outcome === 'pass') bucket.passed += 1;
        }
        if (id === 'hr_six') {
          hrPassed = minigame.outcome === 'pass';
          hrScore = minigame.score;
        }
        if (id === 'interview') {
          interviewScore = minigame.score;
          interviewAttended = true;
        }
        const minigameRead = readingChars(minigame.feedback) / readingSpeed;
        readSeconds += minigameRead;
        const minigameFixed =
          (MINIGAME_INSTRUCTION_MS + minigameDef(id).durationMs + MINIGAME_RESULT_MS) / 1000
          + (id === 'hr_six' ? HR_RESULT_READ_SECONDS : 0)
          + (id === 'interview' ? INTERVIEW_RESULT_READ_SECONDS : 0);
        minigameSeconds += minigameFixed;
        addDuration(state.year, event.id, minigameRead + minigameFixed);
      }
      if (state.flags.includes('heartbroken')) heartbroken = true;

      // 选择方向后重新解析分支时间轴，并定位回当前场景
      if (option.effect?.path) {
        timeline = resolveTimeline(input.timeline, state);
        const located = locateScene(timeline, segment.year, segment.term, scene.scene);
        if (located) {
          segmentIndex = located.segmentIndex;
          sceneIndex = located.sceneIndex;
        }
      }
    }

    const next = nextSceneRef(timeline, segmentIndex, sceneIndex);
    if (!next) {
      yearEndAttrs[segment.year] = { ...state.attrs };
      break;
    }

    const nextSegment = timeline.segments[next.segmentIndex];
    if (nextSegment.year !== segment.year) {
      yearEndAttrs[segment.year] = { ...state.attrs };
    }

    previousYear = segment.year;
    previousTerm = segment.term;
    segmentIndex = next.segmentIndex;
    sceneIndex = next.sceneIndex;
  }

  const ending = resolveEnding(state, input.endings, gameMode);
  const interviewGrade =
    (['interview_A', 'interview_B', 'interview_C'].find((flag) => state.flags.includes(flag)) ?? '')
      .replace('interview_', '');
  const roommateOutcomes: Record<string, string> = input.roommates
    ? Object.fromEntries(
        resolveRoommateOutcomes(state, input.roommates).map((r) => [r.id, r.outcome.id]),
      )
    : {};

  return {
    bot: input.bot,
    seed: input.seed,
    major: major.id,
    trait: trait.id,
    endingId: ending.id,
    endingName: ending.name,
    goodEnding: GOOD_ENDINGS.includes(ending.id),
    titles: [...state.titles],
    heartbroken,
    unrecovered: heartbroken && !state.flags.includes('recovered'),
    attrs: { ...state.attrs },
    money: state.money,
    yearEndAttrs,
    eventCount,
    minigameCount,
    hrPassed,
    hrScore,
    interviewGrade,
    interviewAttended,
    interviewScore,
    roommateOutcomes,
    headwind,
    counters: { ...state.counters },
    vistas: vistaIds,
    minigames: minigameIds,
    distance,
    duration: {
      walkSeconds,
      readSeconds,
      choiceSeconds,
      transitionSeconds,
      minigameSeconds,
      vistaSeconds,
      farewellSeconds: modeConfig.farewellSeconds,
      reportSeconds: modeConfig.reportSeconds,
      gameplaySeconds: walkSeconds + readSeconds + choiceSeconds + transitionSeconds + minigameSeconds,
      totalSeconds: walkSeconds + readSeconds + choiceSeconds + transitionSeconds + minigameSeconds
        + modeConfig.farewellSeconds + modeConfig.reportSeconds,
      byYear: durationByYear,
      byEvent: durationByEvent,
    },
    sequence: input.collectSequence ? sequence : undefined,
    eventCounts: input.collectSequence ? eventCounts : undefined,
    optionCounts: input.collectSequence ? optionCounts : undefined,
  };
}
