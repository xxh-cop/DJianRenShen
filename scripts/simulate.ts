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
import { percentile } from '../src/core/stats';
import type { TimelineData } from '../src/core/timeline';
import type { RoommateData } from '../src/core/types';
import type { GameMode } from '../src/core/mode';
import { eventPool, timelineData, timelineQuickData } from '../src/game/loadStory';
import { computeWalkGaps } from '../src/core/walkGap';
import { parseSimulateArgs, simulationCsvName, simulationJsonName } from './simulateArgs';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const timeline = load<TimelineData>('../src/data/timeline.json');
const events = eventPool;
const roommates = load<RoommateData>('../src/data/chains/roommates.json');
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const majors = load<{ majors: MajorDef[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: TraitDef[] }>('../src/data/traits.json').traits;
const appearance = load<AppearanceData>('../src/data/appearance.json');
const resumes = load<ResumeData>('../src/data/resumes.json');
const interview = load<InterviewData>('../src/data/interview.json');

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
    vistaSeconds: number;
    farewellSeconds: number;
    reportSeconds: number;
    gameplaySeconds: number;
    totalSeconds: number;
    minutes: number;
    p50Seconds: number;
    p90Seconds: number;
    minSeconds: number;
    maxSeconds: number;
    gameplayP90Seconds: number;
  };
  avgMinigames: number;
  headwindFailRate: number;
  examHeadwindFailRate: number;
  avgExercise: number;
  avgStayUp: number;
  moodYear4: number;
  hrPassRate: number;
  avgHrScore: number;
  /** 进入面试间的比例（通过 HR 筛选） */
  interviewRate: number;
  interviewGrades: Record<string, { count: number; rate: number }>;
  avgInterviewScore: number;
  /** 室友毕业去向分布：室友 id → 结局 id → {count, rate} */
  roommates: Record<string, Record<string, { count: number; rate: number }>>;
  /** 学年平均有效时长（含该年行走 / 事件 / 小游戏 / 转场，不含送别报告） */
  yearDurations: Record<string, number>;
  /** 事件平均耗时（阅读 + 选择 + 小游戏；walk: 前缀为场景行走） */
  durationByEvent: Record<string, number>;
  /** 全机器人聚合的事件出现率与选项分布（每局平均触发次数） */
  eventStats?: Record<string, {
    eventId: string;
    count: number;
    rate: number;
    avgPerRun: number;
    options: Record<string, number>;
  }>;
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
    vistaSeconds: 0,
    farewellSeconds: 0,
    reportSeconds: 0,
    gameplaySeconds: 0,
    totalSeconds: 0,
  };
  let minigameCount = 0;
  let headwindPlayed = 0;
  let headwindPassed = 0;
  let examPlayed = 0;
  let examPassed = 0;
  let exerciseTotal = 0;
  let stayUpTotal = 0;
  let moodYear4Total = 0;
  let moodYear4Count = 0;
  let hrPassCount = 0;
  let hrScoreTotal = 0;
  let interviewCount = 0;
  let interviewScoreTotal = 0;
  const interviewGradeCounts: Record<string, number> = { A: 0, B: 0, C: 0 };
  const yearSeconds: Record<string, number> = {};
  const eventSeconds: Record<string, number> = {};
  const roommateCounts: Record<string, Record<string, number>> = {};
  for (const rm of roommates.roommates) roommateCounts[rm.id] = {};

  for (const result of results) {
    endingCounts[result.endingId] = (endingCounts[result.endingId] ?? 0) + 1;
    if (result.goodEnding) good += 1;
    if (result.heartbroken) heartbroken += 1;
    if (result.unrecovered) unrecovered += 1;
    events += result.eventCount;
    minigameCount += result.minigameCount;
    headwindPlayed += result.headwind.final.played;
    headwindPassed += result.headwind.final.passed;
    examPlayed += result.headwind.exam.played;
    examPassed += result.headwind.exam.passed;
    exerciseTotal += result.counters.exercise ?? 0;
    stayUpTotal += result.counters.stayUp ?? 0;
    if (result.yearEndAttrs[4]) {
      moodYear4Total += result.yearEndAttrs[4].mood;
      moodYear4Count += 1;
    }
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
    duration.vistaSeconds += result.duration.vistaSeconds;
    duration.farewellSeconds += result.duration.farewellSeconds;
    duration.reportSeconds += result.duration.reportSeconds;
    duration.gameplaySeconds += result.duration.gameplaySeconds;
    duration.totalSeconds += result.duration.totalSeconds;
    for (const [year, seconds] of Object.entries(result.duration.byYear)) {
      yearSeconds[year] = (yearSeconds[year] ?? 0) + seconds;
    }
    for (const [eventId, seconds] of Object.entries(result.duration.byEvent)) {
      eventSeconds[eventId] = (eventSeconds[eventId] ?? 0) + seconds;
    }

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
    headwindFailRate: headwindPlayed > 0 ? round(1 - headwindPassed / headwindPlayed) : 0,
    examHeadwindFailRate: examPlayed > 0 ? round(1 - examPassed / examPlayed) : 0,
    avgExercise: round(exerciseTotal / runs, 2),
    avgStayUp: round(stayUpTotal / runs, 2),
    moodYear4: moodYear4Count > 0 ? round(moodYear4Total / moodYear4Count, 1) : 0,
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
    yearDurations: Object.fromEntries(
      Object.entries(yearSeconds).sort(([a], [b]) => Number(a) - Number(b))
        .map(([year, seconds]) => [year, round(seconds / runs, 1)]),
    ),
    durationByEvent: Object.fromEntries(
      Object.entries(eventSeconds)
        .sort((a, b) => b[1] - a[1])
        .map(([eventId, seconds]) => [eventId, round(seconds / runs, 2)]),
    ),
    avgDistance: Math.round(distance / runs),
    duration: {
      walkSeconds: round(duration.walkSeconds / runs, 1),
      readSeconds: round(duration.readSeconds / runs, 1),
      choiceSeconds: round(duration.choiceSeconds / runs, 1),
      transitionSeconds: round(duration.transitionSeconds / runs, 1),
      minigameSeconds: round(duration.minigameSeconds / runs, 1),
      vistaSeconds: round(duration.vistaSeconds / runs, 1),
      farewellSeconds: round(duration.farewellSeconds / runs, 1),
      reportSeconds: round(duration.reportSeconds / runs, 1),
      gameplaySeconds: round(duration.gameplaySeconds / runs, 1),
      totalSeconds: round(duration.totalSeconds / runs, 1),
      minutes: round(duration.totalSeconds / runs / 60, 2),
      p50Seconds: round(percentile(results.map((result) => result.duration.totalSeconds), 0.5), 1),
      p90Seconds: round(percentile(results.map((result) => result.duration.totalSeconds), 0.9), 1),
      minSeconds: round(Math.min(...results.map((result) => result.duration.totalSeconds)), 1),
      maxSeconds: round(Math.max(...results.map((result) => result.duration.totalSeconds)), 1),
      gameplayP90Seconds: round(percentile(results.map((result) => result.duration.gameplaySeconds), 0.9), 1),
    },
  };
}

function checkTargets(summaries: Record<BotKind, BotSummary>, mode: GameMode) {
  const has = (bot: BotKind): boolean => Boolean(summaries[bot]);
  const random = summaries.random;
  const maxShare = random ? Math.max(...Object.values(random.endings).map((item) => item.rate)) : 0;
  const juanTop = summaries.juan?.topEnding ?? '';
  const lieTop = summaries.lie?.topEnding ?? '';
  const goodGap = has('romance') && has('single')
    ? Math.abs(summaries.romance.goodEndingRate - summaries.single.goodEndingRate)
    : 0;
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
  const headwindFailRates = {
    juan: summaries.juan?.headwindFailRate ?? 0,
    random: summaries.random?.headwindFailRate ?? 0,
    lie: summaries.lie?.headwindFailRate ?? 0,
  };
  const headwindTargetsMet = has('juan') && has('random') && has('lie') &&
    headwindFailRates.juan < 0.05 &&
    headwindFailRates.random >= 0.15 &&
    headwindFailRates.random <= 0.3 &&
    headwindFailRates.lie >= 0.35 &&
    headwindFailRates.lie <= 0.55;
  const juanOutcomeCount = roommateDistinct.juan?.length ?? 0;

  return {
    randomAllEndingsAppear: random ? Object.values(random.endings).every((item) => item.count > 0) : false,
    randomMaxEndingShare: maxShare,
    randomMaxEndingShareUnder35: random ? maxShare <= 0.35 : false,
    juanTopEnding: juanTop,
    juanMainEndingIntuitive: has('juan') && ['ideal_offer', 'steady_start'].includes(juanTop),
    lieTopEnding: lieTop,
    lieMainEndingIntuitive: has('lie') && ['slow_start', 'fallback'].includes(lieTop),
    romanceGoodRate: summaries.romance?.goodEndingRate ?? 0,
    singleGoodRate: summaries.single?.goodEndingRate ?? 0,
    goodEndingGap: round(goodGap),
    goodEndingGapUnder8: has('romance') && has('single') && goodGap <= 0.08,
    durationRangeSeconds: [Math.min(...durations), Math.max(...durations)],
    durationMeanTargetSeconds: mode === 'quick' ? 250 : 510,
    durationP90TargetSeconds: mode === 'quick' ? 280 : 560,
    durationMeanMet: durations.every((seconds) => seconds <= (mode === 'quick' ? 250 : 510)),
    durationP90Met: args.bots.every(
      (bot) => summaries[bot].duration.p90Seconds <= (mode === 'quick' ? 280 : 560),
    ),
    // 兼容旧字段：只表示各 bot 平均时长是否 ≤560，不代表 P90 达标。
    durationInRange: durations.every((seconds) => seconds <= 560),
    roommateDistinctOutcomes: roommateDistinct,
    roommateLinesReachable,
    juanAllFourOutcomes: juanOutcomeCount >= 4,
    headwindFailRates,
    headwindTargetsMet,
    juanMoodYear4NotLow: has('juan') && summaries.juan.moodYear4 >= 50,
  };
}

const args = parseSimulateArgs(process.argv.slice(2));

for (const mode of args.modes) {
const modeTimeline: TimelineData = mode === 'quick' ? timelineQuickData : timelineData;
const summaries = {} as Record<BotKind, BotSummary>;
const allRuns: SimulationResult[] = [];

for (const bot of args.bots) {
  const results: SimulationResult[] = [];
  for (let index = 0; index < args.runs; index++) {
    results.push(
      simulateRun({
        timeline: modeTimeline,
        events,
        endings,
        majors,
        traits,
        appearance,
        resumes,
        interview,
        roommates,
        gameMode: mode, // F11 B46：关键！让 state.mode = 'quick'，effects.ts 里才能查到 quick 的 effectMultiplier
        bot,
        seed: args.seed + index,
        collectSequence: true,
        gameMode: mode,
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
        `| 期末挂科 ${(summary.headwindFailRate * 100).toFixed(1)}% ` +
        `| 运动 ${summary.avgExercise} / 熬夜 ${summary.avgStayUp} / 大四心态 ${summary.moodYear4} ` +
        `| 心碎 ${(summary.heartbreakRate * 100).toFixed(1)}% ` +
        `| HR 过筛 ${(summary.hrPassRate * 100).toFixed(1)}% ` +
        `| HR 分 ${summary.avgHrScore} ` +
        `| 面试 ${(summary.interviewRate * 100).toFixed(1)}% ` +
        `| A/B/C ${['A', 'B', 'C']
          .map((grade) => `${((summary.interviewGrades[grade]?.rate ?? 0) * 100).toFixed(1)}%`)
          .join('/')} ` +
        `| 均值 ${summary.duration.totalSeconds.toFixed(0)}s / P90 ${summary.duration.p90Seconds.toFixed(0)}s ` +
        `| 事件 ${summary.avgEventCount}`,
    );
  }
}

const targets = checkTargets(summaries, mode);
const totalRuns = allRuns.length;
const durationValues = allRuns.map((result) => result.duration.totalSeconds);
const gameplayValues = allRuns.map((result) => result.duration.gameplaySeconds);
const aggregateDuration = {
  meanSeconds: round(durationValues.reduce((sum, value) => sum + value, 0) / totalRuns, 1),
  p50Seconds: round(percentile(durationValues, 0.5), 1),
  p90Seconds: round(percentile(durationValues, 0.9), 1),
  minSeconds: round(Math.min(...durationValues), 1),
  maxSeconds: round(Math.max(...durationValues), 1),
  gameplayMeanSeconds: round(gameplayValues.reduce((sum, value) => sum + value, 0) / totalRuns, 1),
  gameplayP90Seconds: round(percentile(gameplayValues, 0.9), 1),
  farewellSeconds: args.bots.length > 0 ? summaries[args.bots[0]].duration.farewellSeconds : 0,
  reportSeconds: args.bots.length > 0 ? summaries[args.bots[0]].duration.reportSeconds : 0,
  meanTargetSeconds: mode === 'quick' ? 250 : 510,
  p90TargetSeconds: mode === 'quick' ? 280 : 560,
  meanMet: false,
  p90Met: false,
};
aggregateDuration.meanMet = aggregateDuration.meanSeconds <= aggregateDuration.meanTargetSeconds;
aggregateDuration.p90Met = aggregateDuration.p90Seconds <= aggregateDuration.p90TargetSeconds;
const eventTotals = new Map<string, { count: number; options: Record<string, number> }>();
for (const result of allRuns) {
  for (const [eventId, count] of Object.entries(result.eventCounts ?? {})) {
    const entry = eventTotals.get(eventId) ?? { count: 0, options: {} };
    entry.count += count;
    eventTotals.set(eventId, entry);
  }
  for (const [eventId, options] of Object.entries(result.optionCounts ?? {})) {
    const entry = eventTotals.get(eventId) ?? { count: 0, options: {} };
    for (const [optionId, count] of Object.entries(options)) {
      entry.options[optionId] = (entry.options[optionId] ?? 0) + count;
    }
    eventTotals.set(eventId, entry);
  }
}
const eventStats = Object.fromEntries(
  [...eventTotals.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .map(([eventId, value]) => [
      eventId,
      {
        eventId,
        count: value.count,
        rate: round(value.count / totalRuns),
        avgPerRun: round(value.count / totalRuns, 2),
        options: Object.fromEntries(
          Object.entries(value.options).sort((a, b) => b[1] - a[1]),
        ),
      },
    ]),
);
const output = {
  generatedAt: new Date().toISOString(),
  mode,
  runsPerBot: args.runs,
  baseSeed: args.seed,
  durationModel: {
    readingCharsPerSecond: 12,
    choiceSeconds: 1,
    walkSpeed: WALK_SPEED,
    transitions: { scene: 0.25, semester: 0.9, train: 1.6 },
    minigame: {
      instructionSeconds: 2,
      resultSeconds: 0.7,
      hrResultSeconds: HR_RESULT_READ_SECONDS,
      interviewResultSeconds: INTERVIEW_RESULT_READ_SECONDS,
    },
  },
  targets,
  aggregateDuration,
  bots: summaries,
  eventStats,
};

const outDir = resolve(process.cwd(), args.out);
mkdirSync(outDir, { recursive: true });
const jsonName = simulationJsonName(mode);
const jsonPath = resolve(outDir, jsonName);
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
  'headwindFailRate',
  'examHeadwindFailRate',
  'avgExercise',
  'avgStayUp',
  'moodYear4',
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
  'vistaSeconds',
  'farewellSeconds',
  'reportSeconds',
  'gameplaySeconds',
  'totalSeconds',
  'p50Seconds',
  'p90Seconds',
  'minSeconds',
  'maxSeconds',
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
    summary.headwindFailRate,
    summary.examHeadwindFailRate,
    summary.avgExercise,
    summary.avgStayUp,
    summary.moodYear4,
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
    summary.duration.vistaSeconds,
    summary.duration.farewellSeconds,
    summary.duration.reportSeconds,
    summary.duration.gameplaySeconds,
    summary.duration.totalSeconds,
    summary.duration.p50Seconds,
    summary.duration.p90Seconds,
    summary.duration.minSeconds,
    summary.duration.maxSeconds,
    summary.duration.minutes,
    ...titleKeys.map((title) => summary.titles[title]?.rate ?? 0),
  ].join(',');
});
const csvName = simulationCsvName(mode);
const csvPath = resolve(outDir, csvName);
writeFileSync(csvPath, `${header.join(',')}\n${rows.join('\n')}\n`, 'utf8');

if (!args.quiet) {
  console.log('\n=== 目标检查 ===');
  if (summaries.random) {
    console.log(`随机型每个结局都出现：${targets.randomAllEndingsAppear ? '✓' : '✗'}`);
    console.log(`随机型最大结局占比：${(targets.randomMaxEndingShare * 100).toFixed(1)}%（目标 ≤35%）`);
  }
  if (summaries.juan) console.log(`卷王型主要结局：${targets.juanTopEnding}（直觉：理想 Offer / 稳稳起步）`);
  if (summaries.lie) console.log(`躺平型主要结局：${targets.lieTopEnding}（直觉：慢就业 / 路还长）`);
  if (summaries.romance && summaries.single) console.log(
    `恋爱型 / 单身型好结局：${(targets.romanceGoodRate * 100).toFixed(1)}% / ` +
      `${(targets.singleGoodRate * 100).toFixed(1)}%（差 ${(targets.goodEndingGap * 100).toFixed(1)}%，目标 ≤8%）`,
  );
  console.log(
    `[${mode}] 全 ${totalRuns} 局时长：均值 ${aggregateDuration.meanSeconds}s / ` +
      `P50 ${aggregateDuration.p50Seconds}s / P90 ${aggregateDuration.p90Seconds}s / ` +
      `范围 ${aggregateDuration.minSeconds}～${aggregateDuration.maxSeconds}s；` +
      `目标均值 ≤${aggregateDuration.meanTargetSeconds}s、P90 ≤${aggregateDuration.p90TargetSeconds}s：` +
      `${aggregateDuration.meanMet && aggregateDuration.p90Met ? '达标' : '未达标'}`,
  );
  console.log(
    `旧口径（不含送别 / 报告）：均值 ${aggregateDuration.gameplayMeanSeconds}s / P90 ${aggregateDuration.gameplayP90Seconds}s`,
  );
  console.log(
    `室友结局分布（聚合）：${JSON.stringify(targets.roommateDistinctOutcomes)}`,
  );
  console.log(
    `每位室友都走到 ≥2 种结局：${targets.roommateLinesReachable ? '✓' : '✗'}；阿卷四种结局：${targets.juanAllFourOutcomes ? '✓' : '✗'}`,
  );
  console.log(
    `期末挂科率 卷王/随机/躺平：${(targets.headwindFailRates.juan * 100).toFixed(1)}% / ` +
      `${(targets.headwindFailRates.random * 100).toFixed(1)}% / ` +
      `${(targets.headwindFailRates.lie * 100).toFixed(1)}%（参考 <5% / 15～30% / 35～55%）`,
  );
  if (summaries.juan) console.log(`卷王型大四平均心态：${summaries.juan.moodYear4}（目标 ≥50）`);

  // C8-2：快速模式节奏分析（纯行走秒数间隔统计）
  if (mode === 'quick') {
    const gapAnalysis = computeWalkGaps(modeTimeline, 'quick', { thresholdSeconds: 4 });
    console.log('\n=== C8-2：快速模式节奏（纯函数统计） ===');
    console.log(
      `阅读点间隔（秒）：min ${gapAnalysis.minGap.toFixed(1)}s / ` +
      `avg ${gapAnalysis.avgGap.toFixed(1)}s / median ${gapAnalysis.medianGap.toFixed(1)}s / ` +
      `max ${gapAnalysis.maxGap.toFixed(1)}s` +
      `（阈值 ${gapAnalysis.thresholdSeconds}s）`,
    );
    if (gapAnalysis.belowThreshold.length > 0) {
      console.log(`⚠️ 低于阈值的 gap 共 ${gapAnalysis.belowThreshold.length} 处（节奏太密）：`);
      for (const g of gapAnalysis.belowThreshold.slice(0, 10)) {
        console.log(
          `  - ${g.year}${g.term} ${g.scene}（距 ${g.startLocal.toFixed(0)}→${g.endLocal.toFixed(0)}px）` +
          ` 纯行走 ${g.gapSeconds.toFixed(1)}s`,
        );
      }
      if (gapAnalysis.belowThreshold.length > 10) {
        console.log(`  … 其余 ${gapAnalysis.belowThreshold.length - 10} 处略`);
      }
    } else {
      console.log('✓ 所有阅读点间隔均 ≥ 4 秒');
    }
  }

  console.log(`\n已写入：${jsonPath}`);
  console.log(`已写入：${csvPath}`);
}
}
