/**
 * 平衡模拟：npm run simulate -- --runs=1000 --seed=20261129
 * 在 Node 里直接调用 core，不启动 Phaser / DOM。
 * 输出 docs/balance/simulation.json 与 docs/balance/summary.csv。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { AppearanceData } from '../src/core/appearance';
import type { EndingDef } from '../src/core/endings';
import type { InterviewData } from '../src/core/interview';
import { HR_RESULT_READ_SECONDS, INTERVIEW_RESULT_READ_SECONDS } from '../src/core/minigames';
import type { ResumeData } from '../src/core/resume';
import type { MajorDef, TraitDef } from '../src/core/setup';
import { WALK_SPEED } from '../src/config';
import {
  BOTS,
  BOT_NAMES,
  simulateRun,
} from '../src/core/simulation';
import type { BotKind, SimulationResult } from '../src/core/simulation';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent, RoommateData } from '../src/core/types';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const timeline = load<TimelineData>('../src/data/timeline.json');
const requiredEvents = load<{ events: GameEvent[] }>('../src/data/events/required.json').events;
const testEvents = load<{ events: GameEvent[] }>('../src/data/events/test.json').events;
const campusEvents = load<{ events: GameEvent[] }>('../src/data/events/campus.json').events;
const cityEvents = load<{ events: GameEvent[] }>('../src/data/events/city.json').events;
const payoffEvents = load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events;
const crushEvents = load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events;
const roommateEvents = load<{ events: GameEvent[] }>('../src/data/chains/roommates.json').events;
const computerEvents = load<{ events: GameEvent[] }>('../src/data/events/major_computer.json').events;
const financeEvents = load<{ events: GameEvent[] }>('../src/data/events/major_finance.json').events;
const events = [
  ...requiredEvents,
  ...testEvents,
  ...campusEvents,
  ...cityEvents,
  ...payoffEvents,
  ...crushEvents,
  ...roommateEvents,
  ...computerEvents,
  ...financeEvents,
];
const roommates = load<RoommateData>('../src/data/chains/roommates.json');
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const majors = load<{ majors: MajorDef[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: TraitDef[] }>('../src/data/traits.json').traits;
const appearance = load<AppearanceData>('../src/data/appearance.json');
const resumes = load<ResumeData>('../src/data/resumes.json');
const interview = load<InterviewData>('../src/data/interview.json');

interface Args {
  runs: number;
  seed: number;
  bots: BotKind[];
  out: string;
  quiet: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    runs: 1000,
    seed: 20261129,
    bots: [...BOTS],
    out: 'docs/balance',
    quiet: false,
  };
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const [key, value] = raw.slice(2).split('=');
    if (key === 'runs') args.runs = Math.max(1, Number(value) || args.runs);
    if (key === 'seed') args.seed = Number(value) || args.seed;
    if (key === 'out') args.out = value || args.out;
    if (key === 'quiet') args.quiet = true;
    if (key === 'bot' && value) {
      const list = value.split(',').filter((item): item is BotKind =>
        (BOTS as readonly string[]).includes(item),
      );
      if (list.length > 0) args.bots = list;
    }
  }
  return args;
}

type AttrSnapshot = Record<string, number>;

interface BotSummary {
  bot: BotKind;
  name: string;
  runs: number;
  endings: Record<string, { count: number; rate: number }>;
  topEnding: string;
  goodEndingRate: number;
  titles: Record<string, { count: number; rate: number }>;
  yearEndAttrs: Record<string, AttrSnapshot>;
  heartbreakRate: number;
  unrecoveredRate: number;
  avgEventCount: number;
  avgDistance: number;
  duration: {
    walkSeconds: number;
    readSeconds: number;
    choiceSeconds: number;
    transitionSeconds: number;
    minigameSeconds: number;
    totalSeconds: number;
    minutes: number;
  };
  avgMinigames: number;
  hrPassRate: number;
  avgHrScore: number;
  /** 进入面试间的比例（通过 HR 筛选） */
  interviewRate: number;
  interviewGrades: Record<string, { count: number; rate: number }>;
  avgInterviewScore: number;
  /** 室友毕业去向分布：室友 id → 结局 id → {count, rate} */
  roommates: Record<string, Record<string, { count: number; rate: number }>>;
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function summarize(bot: BotKind, results: SimulationResult[]): BotSummary {
  const runs = results.length;
  const endingCounts: Record<string, number> = {};
  for (const ending of endings) endingCounts[ending.id] = 0;
  const titleCounts: Record<string, number> = {};
  const yearTotals = new Map<number, { sums: AttrSnapshot; count: number }>();
  let heartbroken = 0;
  let unrecovered = 0;
  let good = 0;
  let events = 0;
  let distance = 0;
  const duration = {
    walkSeconds: 0,
    readSeconds: 0,
    choiceSeconds: 0,
    transitionSeconds: 0,
    minigameSeconds: 0,
    totalSeconds: 0,
  };
  let minigameCount = 0;
  let hrPassCount = 0;
  let hrScoreTotal = 0;
  let interviewCount = 0;
  let interviewScoreTotal = 0;
  const interviewGradeCounts: Record<string, number> = { A: 0, B: 0, C: 0 };
  const roommateCounts: Record<string, Record<string, number>> = {};
  for (const rm of roommates.roommates) roommateCounts[rm.id] = {};

  for (const result of results) {
    endingCounts[result.endingId] = (endingCounts[result.endingId] ?? 0) + 1;
    if (result.goodEnding) good += 1;
    if (result.heartbroken) heartbroken += 1;
    if (result.unrecovered) unrecovered += 1;
    events += result.eventCount;
    minigameCount += result.minigameCount;
    if (result.hrPassed) hrPassCount += 1;
    hrScoreTotal += result.hrScore;
    if (result.interviewAttended) {
      interviewCount += 1;
      interviewScoreTotal += result.interviewScore;
    }
    if (result.interviewGrade) {
      interviewGradeCounts[result.interviewGrade] =
        (interviewGradeCounts[result.interviewGrade] ?? 0) + 1;
    }
    distance += result.distance;
    duration.walkSeconds += result.duration.walkSeconds;
    duration.readSeconds += result.duration.readSeconds;
    duration.choiceSeconds += result.duration.choiceSeconds;
    duration.transitionSeconds += result.duration.transitionSeconds;
    duration.minigameSeconds += result.duration.minigameSeconds;
    duration.totalSeconds += result.duration.totalSeconds;

    for (const title of result.titles) {
      titleCounts[title] = (titleCounts[title] ?? 0) + 1;
    }

    for (const [rmId, outcomeId] of Object.entries(result.roommateOutcomes)) {
      if (roommateCounts[rmId]) {
        roommateCounts[rmId][outcomeId] = (roommateCounts[rmId][outcomeId] ?? 0) + 1;
      }
    }

    for (const [year, attrs] of Object.entries(result.yearEndAttrs)) {
      const key = Number(year);
      const entry = yearTotals.get(key) ?? { sums: {}, count: 0 };
      entry.count += 1;
      for (const [attr, value] of Object.entries(attrs)) {
        entry.sums[attr] = (entry.sums[attr] ?? 0) + value;
      }
      yearTotals.set(key, entry);
    }
  }

  const endingsSummary: BotSummary['endings'] = {};
  let topEnding = '';
  let topCount = -1;
  for (const [id, count] of Object.entries(endingCounts)) {
    endingsSummary[id] = { count, rate: round(count / runs) };
    if (count > topCount) {
      topCount = count;
      topEnding = id;
    }
  }

  const titlesSummary: BotSummary['titles'] = {};
  for (const [title, count] of Object.entries(titleCounts).sort((a, b) => b[1] - a[1])) {
    titlesSummary[title] = { count, rate: round(count / runs) };
  }

  const roommatesSummary: BotSummary['roommates'] = {};
  for (const [rmId, counts] of Object.entries(roommateCounts)) {
    roommatesSummary[rmId] = {};
    for (const [outcomeId, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
      roommatesSummary[rmId][outcomeId] = { count, rate: round(count / runs) };
    }
  }

  const yearEndAttrs: BotSummary['yearEndAttrs'] = {};
  for (const [year, entry] of [...yearTotals.entries()].sort((a, b) => a[0] - b[0])) {
    const avg: AttrSnapshot = {};
    for (const [attr, sum] of Object.entries(entry.sums)) {
      avg[attr] = round(sum / entry.count, 1);
    }
    yearEndAttrs[String(year)] = avg;
  }

  return {
    bot,
    name: BOT_NAMES[bot],
    runs,
    endings: endingsSummary,
    topEnding,
    goodEndingRate: round(good / runs),
    titles: titlesSummary,
    yearEndAttrs,
    heartbreakRate: round(heartbroken / runs),
    unrecoveredRate: round(unrecovered / runs),
    avgEventCount: round(events / runs, 1),
    avgMinigames: round(minigameCount / runs, 2),
    hrPassRate: round(hrPassCount / runs),
    avgHrScore: round(hrScoreTotal / runs, 1),
    interviewRate: round(interviewCount / runs),
    interviewGrades: Object.fromEntries(
      Object.entries(interviewGradeCounts).map(([grade, count]) => [
        grade,
        { count, rate: round(count / runs) },
      ]),
    ),
    avgInterviewScore: interviewCount > 0 ? round(interviewScoreTotal / interviewCount, 1) : 0,
    roommates: roommatesSummary,
    avgDistance: Math.round(distance / runs),
    duration: {
      walkSeconds: round(duration.walkSeconds / runs, 1),
      readSeconds: round(duration.readSeconds / runs, 1),
      choiceSeconds: round(duration.choiceSeconds / runs, 1),
      transitionSeconds: round(duration.transitionSeconds / runs, 1),
      minigameSeconds: round(duration.minigameSeconds / runs, 1),
      totalSeconds: round(duration.totalSeconds / runs, 1),
      minutes: round(duration.totalSeconds / runs / 60, 2),
    },
  };
}

function checkTargets(summaries: Record<BotKind, BotSummary>) {
  const random = summaries.random;
  const maxShare = Math.max(...Object.values(random.endings).map((item) => item.rate));
  const juanTop = summaries.juan.topEnding;
  const lieTop = summaries.lie.topEnding;
  const goodGap = Math.abs(summaries.romance.goodEndingRate - summaries.single.goodEndingRate);
  const durations = args.bots.map((bot) => summaries[bot].duration.totalSeconds);

  // 聚合所有机器人的室友结局分布，校验每条线至少出现两种不同结局
  const combined: Record<string, Record<string, number>> = {};
  for (const summary of Object.values(summaries)) {
    for (const [rmId, outcomes] of Object.entries(summary.roommates)) {
      combined[rmId] = combined[rmId] ?? {};
      for (const [outcomeId, item] of Object.entries(outcomes)) {
        combined[rmId][outcomeId] = (combined[rmId][outcomeId] ?? 0) + item.count;
      }
    }
  }
  const roommateDistinct = Object.fromEntries(
    Object.entries(combined).map(([rmId, outcomes]) => [
      rmId,
      Object.keys(outcomes).filter((id) => (outcomes[id] ?? 0) > 0),
    ]),
  );
  const roommateLinesReachable = Object.values(roommateDistinct).every(
    (ids) => ids.length >= 2,
  );

  return {
    randomAllEndingsAppear: Object.values(random.endings).every((item) => item.count > 0),
    randomMaxEndingShare: maxShare,
    randomMaxEndingShareUnder35: maxShare <= 0.35,
    juanTopEnding: juanTop,
    juanMainEndingIntuitive: ['ideal_offer', 'steady_start'].includes(juanTop),
    lieTopEnding: lieTop,
    lieMainEndingIntuitive: ['slow_start', 'fallback'].includes(lieTop),
    romanceGoodRate: summaries.romance.goodEndingRate,
    singleGoodRate: summaries.single.goodEndingRate,
    goodEndingGap: round(goodGap),
    goodEndingGapUnder10: goodGap <= 0.1,
    durationRangeSeconds: [Math.min(...durations), Math.max(...durations)],
    durationInRange: durations.every((seconds) => seconds >= 480 && seconds <= 600),
    roommateDistinctOutcomes: roommateDistinct,
    roommateLinesReachable,
  };
}

const args = parseArgs(process.argv.slice(2));
const summaries = {} as Record<BotKind, BotSummary>;
const allRuns: SimulationResult[] = [];

for (const bot of args.bots) {
  const results: SimulationResult[] = [];
  for (let index = 0; index < args.runs; index++) {
    results.push(
      simulateRun({
        timeline,
        events,
        endings,
        majors,
        traits,
        appearance,
        resumes,
        interview,
        roommates,
        bot,
        seed: args.seed + index,
      }),
    );
  }
  summaries[bot] = summarize(bot, results);
  allRuns.push(...results);

  if (!args.quiet) {
    const summary = summaries[bot];
    console.log(
      `[${summary.name}] ${summary.runs} 局 | 结局 ${summary.topEnding} ` +
        `| 好结局 ${(summary.goodEndingRate * 100).toFixed(1)}% ` +
        `| 心碎 ${(summary.heartbreakRate * 100).toFixed(1)}% ` +
        `| HR 过筛 ${(summary.hrPassRate * 100).toFixed(1)}% ` +
        `| HR 分 ${summary.avgHrScore} ` +
        `| 面试 ${(summary.interviewRate * 100).toFixed(1)}% ` +
        `| A/B/C ${['A', 'B', 'C']
          .map((grade) => `${((summary.interviewGrades[grade]?.rate ?? 0) * 100).toFixed(1)}%`)
          .join('/')} ` +
        `| 时长 ${summary.duration.minutes.toFixed(2)} 分钟 ` +
        `| 事件 ${summary.avgEventCount}`,
    );
  }
}

const targets = checkTargets(summaries);
const output = {
  generatedAt: new Date().toISOString(),
  runsPerBot: args.runs,
  baseSeed: args.seed,
  durationModel: {
    readingCharsPerSecond: 6,
    choiceSeconds: 3,
    walkSpeed: WALK_SPEED,
    transitions: { scene: 0.25, semester: 1.2, train: 2.4 },
    minigame: {
      instructionSeconds: 2,
      resultSeconds: 0.7,
      hrResultSeconds: HR_RESULT_READ_SECONDS,
      interviewResultSeconds: INTERVIEW_RESULT_READ_SECONDS,
    },
  },
  targets,
  bots: summaries,
};

const outDir = resolve(process.cwd(), args.out);
mkdirSync(outDir, { recursive: true });
const jsonPath = resolve(outDir, 'simulation.json');
writeFileSync(jsonPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

const endingIds = endings.map((ending) => ending.id);
const titleKeys = [...new Set(allRuns.flatMap((result) => result.titles))].sort();
const header = [
  'bot',
  'name',
  'runs',
  'goodEndingRate',
  ...endingIds.map((id) => `ending_${id}`),
  'heartbreakRate',
  'unrecoveredRate',
  'avgEvents',
  'avgMinigames',
  'hrPassRate',
  'avgHrScore',
  'interviewRate',
  'interview_A',
  'interview_B',
  'interview_C',
  'avgInterviewScore',
  'avgDistance',
  'walkSeconds',
  'readSeconds',
  'choiceSeconds',
  'transitionSeconds',
  'minigameSeconds',
  'totalMinutes',
  ...titleKeys.map((title) => `title_${title}`),
];
const rows = args.bots.map((bot) => {
  const summary = summaries[bot];
  return [
    summary.bot,
    summary.name,
    summary.runs,
    summary.goodEndingRate,
    ...endingIds.map((id) => summary.endings[id]?.rate ?? 0),
    summary.heartbreakRate,
    summary.unrecoveredRate,
    summary.avgEventCount,
    summary.avgMinigames,
    summary.hrPassRate,
    summary.avgHrScore,
    summary.interviewRate,
    summary.interviewGrades.A?.rate ?? 0,
    summary.interviewGrades.B?.rate ?? 0,
    summary.interviewGrades.C?.rate ?? 0,
    summary.avgInterviewScore,
    summary.avgDistance,
    summary.duration.walkSeconds,
    summary.duration.readSeconds,
    summary.duration.choiceSeconds,
    summary.duration.transitionSeconds,
    summary.duration.minigameSeconds,
    summary.duration.minutes,
    ...titleKeys.map((title) => summary.titles[title]?.rate ?? 0),
  ].join(',');
});
const csvPath = resolve(outDir, 'summary.csv');
writeFileSync(csvPath, `${header.join(',')}\n${rows.join('\n')}\n`, 'utf8');

if (!args.quiet) {
  console.log('\n=== 目标检查 ===');
  console.log(`随机型每个结局都出现：${targets.randomAllEndingsAppear ? '✓' : '✗'}`);
  console.log(`随机型最大结局占比：${(targets.randomMaxEndingShare * 100).toFixed(1)}%（目标 ≤35%）`);
  console.log(`卷王型主要结局：${targets.juanTopEnding}（直觉：理想 Offer / 稳稳起步）`);
  console.log(`躺平型主要结局：${targets.lieTopEnding}（直觉：慢就业 / 路还长）`);
  console.log(
    `恋爱型 / 单身型好结局：${(targets.romanceGoodRate * 100).toFixed(1)}% / ` +
      `${(targets.singleGoodRate * 100).toFixed(1)}%（差 ${(targets.goodEndingGap * 100).toFixed(1)}%）`,
  );
  console.log(
    `时长范围：${targets.durationRangeSeconds[0].toFixed(0)}～${targets.durationRangeSeconds[1].toFixed(0)} 秒（目标 480～600）`,
  );
  console.log(
    `室友结局分布（聚合）：${JSON.stringify(targets.roommateDistinctOutcomes)}`,
  );
  console.log(
    `每位室友都走到 ≥2 种结局：${targets.roommateLinesReachable ? '✓' : '✗'}`,
  );
  console.log(`\n已写入：${jsonPath}`);
  console.log(`已写入：${csvPath}`);
}
