/**
 * 平衡模拟：在 Node 里用 core 纯逻辑自动走完四年。
 * 不依赖 Phaser / DOM / 文件系统，数据由调用方传入。
 */
import { computeAppearance } from './appearance';
import type { AppearanceData } from './appearance';
import { apply } from './effects';
import { resolveEnding } from './endings';
import type { EndingDef } from './endings';
import { resolveRoommateOutcomes } from './roommates';
import type { RoommateData } from './types';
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
import { createSetupState } from './setup';
import type { MajorDef, TraitDef } from './setup';
import { resolveLocalized } from './text';
import { nextSceneRef, resolveTimeline, sceneStart } from './timeline';
import type { TimelineData } from './timeline';
import type { EventOption, GameEvent, GameState } from './types';
import { WALK_SPEED, YEAR_SPEED } from '../config';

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

/** 预估时长参数：阅读 6 字/秒；每次选择平均思考 2 秒（无强制等待） */
export const READING_CHARS_PER_SECOND = 6;
export const CHOICE_SECONDS = 2;
/** 转场时长（秒），与 game/Transition.ts 保持一致 */
export const TRANSITION_SECONDS = { scene: 0.25, semester: 1.2, train: 2.4 } as const;

/** 好结局：理想 Offer 与稳稳起步 */
export const GOOD_ENDINGS = ['ideal_offer', 'steady_start'];

/**
 * 机器人偏好。任务里的「卷 / 躺」没有直接对应的 tag，
 * 这里映射到已有标签：卷 = 学习 / 求职 / 赚钱，躺 = 偷懒 / 独处 / 生活 / 搞笑。
 */
const BOT_TAG_WEIGHTS: Record<Exclude<BotKind, 'random'>, Record<string, number>> = {
  juan: { 学习: 5, 求职: 4, 赚钱: 2, 防坑: 1, 社交: 1, 生活: 0.5, 搞笑: 0.2, 偷懒: -3, 独处: -2 },
  lie: { 偷懒: 5, 独处: 4, 生活: 3, 搞笑: 2, 社交: 1, 学习: -2, 求职: -2, 赚钱: -1, 防坑: 0 },
  social: { 社交: 5, 生活: 2, 搞笑: 1, 求职: 1, 学习: 0.5, 独处: 0.5, 偷懒: 0, 恋爱: 1 },
  romance: { 恋爱: 6, 生活: 1, 学习: 1, 求职: 1, 社交: 0.5, 独处: 0, 偷懒: 0 },
  single: { 独处: 4, 学习: 3, 求职: 2, 赚钱: 2, 生活: 2, 社交: 1, 恋爱: -5, 偷懒: 0 },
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
  first_final: { allnight: ['学习'], focus: ['学习'], sleep: ['偷懒'] },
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
  crush_milktea: { buy: ['恋爱'], together: ['恋爱'], ignore: ['独处'] },
  crush_errand: { help: ['恋爱'], study: ['学习', '恋爱'], decline: ['独处'] },
  crush_birthday: { spend: ['恋爱'], handmake: ['恋爱'], message: ['独处'] },
  crush_fork_mismatch: { talk: ['社交'], force: ['恋爱'] },
  crush_recover_bbq: { eat: ['生活', '社交'], refuse: ['独处'] },
  crush_recover_cat: { pet: ['生活'], feed: ['生活'] },
  crush_final: { same: ['恋爱'], apart: ['独处'], talk: ['社交'] },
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
  distance: number;
  duration: {
    walkSeconds: number;
    readSeconds: number;
    choiceSeconds: number;
    transitionSeconds: number;
    minigameSeconds: number;
    totalSeconds: number;
  };
  sequence?: string[];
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
  });

  const eventsById = new Map(input.events.map((event) => [event.id, event]));
  let timeline = resolveTimeline(input.timeline, state);

  let segmentIndex = 0;
  let sceneIndex = 0;
  let previousYear = timeline.segments[0]?.year ?? 0;
  let previousTerm = timeline.segments[0]?.term ?? '';

  let walkSeconds = 0;
  let readSeconds = 0;
  let choiceSeconds = 0;
  let transitionSeconds = 0;
  let minigameSeconds = 0;
  let eventCount = 0;
  let minigameCount = 0;
  let hrPassed = false;
  let hrScore = 0;
  let interviewScore = 0;
  let interviewAttended = false;
  let distance = 0;
  let heartbroken = false;
  const sequence: string[] = [];
  const yearEndAttrs: Record<number, GameState['attrs']> = {};

  const choiceRng = new RNG(input.seed ^ 0x2545f491);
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

    state.year = segment.year;
    state.term = segment.term;
    state.sceneId = scene.scene;
    state.sceneIndex = sceneIndex;
    state.distance = distance;

    if (!firstScene) {
      if (segment.term === 'winter' || segment.term === 'summer') {
        transitionSeconds += TRANSITION_SECONDS.train;
      } else if (segment.year !== previousYear || segment.term !== previousTerm) {
        transitionSeconds += TRANSITION_SECONDS.semester;
      } else {
        transitionSeconds += TRANSITION_SECONDS.scene;
      }
    }
    firstScene = false;

    // 行走时间按场景开始时的外观速度估算
    const speedMul = computeAppearance(state, input.appearance).speedMul;
    // 与 RoadScene 保持一致：医学专业学制梗，整体行走时长缩短约 20%。
    const majorMul = state.major === 'medicine' ? 1.2 : 1;
    const speed = WALK_SPEED * (YEAR_SPEED[state.year] ?? 1) * majorMul * speedMul;
    walkSeconds += scene.length / Math.max(1, speed);
    distance += scene.length;

    const sceneSeed =
      (state.seed ^
        Math.imul(segmentIndex + 1, 0x9e3779b1) ^
        Math.imul(sceneIndex + 1, 0x85ebca6b)) >>>
      0;
    const scheduled = scheduleScene({
      scene,
      sceneStart: sceneStart(timeline, segmentIndex, sceneIndex),
      state,
      rng: new RNG(sceneSeed),
      events: input.events,
    });

    for (const item of scheduled) {
      const event = eventsById.get(item.eventId);
      if (!event) continue;

      const option = chooseOption(input.bot, event, choiceRng);
      eventCount += 1;

      const title = fillText(resolveLocalized(event.title, state), state);
      const body = fillText(resolveLocalized(event.text, state), state);
      const feedback = fillText(resolveLocalized(option.feedback, state), state);
      readSeconds += readingChars(`${title}${body}${feedback}`) / READING_CHARS_PER_SECOND;
      choiceSeconds += CHOICE_SECONDS;

      if (input.collectSequence) sequence.push(`${event.id}:${option.id}`);

      state.history.push({
        year: state.year,
        term: state.term,
        scene: state.sceneId,
        event: event.id,
        choice: option.id,
      });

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
        );
        apply(minigame.effect, state);
        minigameCount += 1;
        if (id === 'hr_six') {
          hrPassed = minigame.outcome === 'pass';
          hrScore = minigame.score;
        }
        if (id === 'interview') {
          interviewScore = minigame.score;
          interviewAttended = true;
        }
        readSeconds += readingChars(minigame.feedback) / READING_CHARS_PER_SECOND;
        minigameSeconds +=
          (MINIGAME_INSTRUCTION_MS + minigameDef(id).durationMs + MINIGAME_RESULT_MS) / 1000;
        if (id === 'hr_six') minigameSeconds += HR_RESULT_READ_SECONDS;
        if (id === 'interview') minigameSeconds += INTERVIEW_RESULT_READ_SECONDS;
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

  const ending = resolveEnding(state, input.endings);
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
    distance,
    duration: {
      walkSeconds,
      readSeconds,
      choiceSeconds,
      transitionSeconds,
      minigameSeconds,
      totalSeconds:
        walkSeconds + readSeconds + choiceSeconds + transitionSeconds + minigameSeconds,
    },
    sequence: input.collectSequence ? sequence : undefined,
  };
}
