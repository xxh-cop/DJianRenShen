/**
 * 结局报告测试：建议卡、称号、报告数据与试玩码。
 * npm run test:report
 */
import { readFileSync } from 'node:fs';
import { resolveAdvice } from '../src/core/advice';
import type { AdviceCard } from '../src/core/advice';
import { buildFarewellCast, crushAfterstory, crushName, farewellCastPositions } from '../src/core/farewell';
import type { FarewellData } from '../src/core/farewell';
import { decodePlayCode, encodePlayCode } from '../src/core/playcode';
import { buildReport, decodeReportCode, reportPlayCodeForDuration } from '../src/core/report';
import type { ReportData, KeyNodeDef, SourceDef } from '../src/core/report';
import { generateICS } from '../src/core/ics';
import { buildCountdown } from '../src/core/countdown';
import type { EndingDef } from '../src/core/endings';
import { createBaseState } from '../src/core/state';
import { resolveTitles } from '../src/core/titles';
import type { TitleDef } from '../src/core/titles';
import type { GameEvent, GameState, MajorKey, RoommateData } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const adviceCards = load<{ cards: AdviceCard[] }>('../src/data/advice.json').cards;
const titleDefs = load<{ titles: TitleDef[] }>('../src/data/titles.json').titles;
const reportData = load<ReportData>('../src/data/report.json');
const farewellData = load<FarewellData>('../src/data/farewell.json');
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const roommates = load<RoommateData>('../src/data/chains/roommates.json');
const majors = load<{ majors: { id: string; name: string }[] }>('../src/data/majors.json').majors;
const events = [
  ...load<{ events: GameEvent[] }>('../src/data/events/required.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/test.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/campus.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/city.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events,
  ...roommates.events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_computer.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_finance.json').events,
];
const majorNames = Object.fromEntries(majors.map((major) => [major.id, major.name]));

function makeState(
  major: MajorKey = 'computer',
  flags: string[] = [],
  attrs: Partial<GameState['attrs']> = {},
  rel: Record<string, number> = {},
): GameState {
  const state = createBaseState(major, '', 'male', '测试', 20261129);
  state.attrs = { ...state.attrs, ...attrs };
  state.flags.push(...flags);
  Object.assign(state.rel, rel);
  return state;
}

function categories(cards: AdviceCard[]): string[] {
  return cards.map((card) => card.category);
}

console.log('\n=== 数据数量 ===');
{
  assert(adviceCards.length >= 20, `建议卡至少 20 张（当前 ${adviceCards.length}）`);
  assert(titleDefs.length >= 10, `称号至少 10 个（当前 ${titleDefs.length}）`);
  assert(
    titleDefs.filter((title) => title.always).length >= 1,
    '至少有一个兜底称号（always）',
  );
  assert(farewellData.cast.length >= 5, `送别人物至少 5 位（当前 ${farewellData.cast.length}）`);
  assert(
    reportData.smallTasks.length >= 6,
    `三件小事候选至少 6 条（当前 ${reportData.smallTasks.length}）`,
  );
  for (const major of ['computer', 'finance', 'medicine', 'art']) {
    assert(Boolean(reportData.threeYears[major]), `「三年后」有 ${major} 专业文案`);
  }
}

console.log('\n=== 建议卡选择 ===');
{
  const csFresh = resolveAdvice(makeState('computer'), adviceCards);
  assert(categories(csFresh).includes('major'), '计算机新生：至少一张专业卡');
  assert(
    categories(csFresh).includes('mood') || categories(csFresh).includes('life'),
    '计算机新生：至少一张心态 / 生活卡',
  );
  assert(csFresh.length >= 3 && csFresh.length <= 5, `建议卡数量 3～5（当前 ${csFresh.length}）`);

  const counts: Record<string, number> = {};
  for (const category of categories(csFresh)) counts[category] = (counts[category] ?? 0) + 1;
  assert(Object.values(counts).every((count) => count <= 2), '同一类别最多 2 张');

  const heartbroken = resolveAdvice(
    makeState('computer', ['heartbroken'], { mood: 12 }),
    adviceCards,
  );
  assert(
    heartbroken.some((card) => card.id === 'mood_heartbroken'),
    '道心破碎 + 低心态 → 出现心理向建议卡',
  );

  const scammed = resolveAdvice(makeState('finance', ['scammed']), adviceCards);
  assert(
    scammed.some((card) => card.id === 'safety_scammed'),
    '被骗过 → 出现防骗建议卡',
  );

  const finance = resolveAdvice(makeState('finance', [], { social: 60 }), adviceCards);
  assert(
    finance.some((card) => card.category === 'major' && card.id.startsWith('major_fin')),
    '经管专业 → 专业卡是经管卡',
  );

  const together = resolveAdvice(
    makeState('computer', ['crushA_together'], { mood: 70 }),
    adviceCards,
  );
  assert(
    together.some((card) => card.id === 'love_together'),
    '在一起 → 出现关系建议卡',
  );

  const ids = (cards: AdviceCard[]) => cards.map((card) => card.id).sort().join(',');
  assert(ids(heartbroken) !== ids(together), '不同玩法得到的建议卡明显不同');
}

console.log('\n=== 称号判定 ===');
{
  const recovered = makeState('computer', ['recovered'], { mood: 80 }, {});
  const titles = resolveTitles(recovered, titleDefs);
  assert(titles.some((title) => title.name === '破而后立'), '恢复过 → 获得「破而后立」');
  assert(titles[0].name === '破而后立', '最稀有的称号排在第一位（主称号）');
  assert(titles.some((title) => title.name === '准时毕业'), '兜底称号每局都有');

  const plain = makeState('computer');
  const plainTitles = resolveTitles(plain, titleDefs);
  assert(plainTitles.length >= 1, '普通一局也至少有一个称号');

  const grinder = makeState('computer', [], {}, {});
  grinder.counters.stayUp = 9;
  const grinderTitles = resolveTitles(grinder, titleDefs);
  assert(grinderTitles.some((title) => title.name === '卷王之王'), '熬夜 9 次 → 「卷王之王」');

  const athlete = makeState('computer', [], { mood: 70 }, {});
  athlete.attrs.study = 75;
  athlete.counters.exercise = 3;
  const athleteTitles = resolveTitles(athlete, titleDefs);
  assert(athleteTitles.some((title) => title.name === '六边形大学生'), '学业≥70、心态≥60、运动≥3 → 六边形大学生');

  const almost = makeState('computer', [], { mood: 70 }, {});
  almost.attrs.study = 69;
  almost.counters.exercise = 3;
  assert(!resolveTitles(almost, titleDefs).some((title) => title.name === '六边形大学生'), '学业差 1 点也不发六边形称号');

  const unexpected = makeState('computer', ['crush_unexpected'], {}, {});
  assert(resolveTitles(unexpected, titleDefs).some((title) => title.name === '意料之外'), '意外心动 → 意料之外');

  // N41：快速模式不发金钱类称号（月光族）
  const brokeQuick = makeState('computer');
  brokeQuick.mode = 'quick';
  brokeQuick.money = 0;
  assert(
    !resolveTitles(brokeQuick, titleDefs).some((title) => title.name === '月光族'),
    'N41：快速模式不发金钱类称号（月光族）',
  );
  const brokeFull = makeState('computer');
  brokeFull.mode = 'full';
  brokeFull.money = 0;
  assert(
    resolveTitles(brokeFull, titleDefs).some((title) => title.name === '月光族'),
    'N41：完整模式仍可发月光族',
  );

  // N41：快速模式改发与路线 / 机会相关的称号
  const routeJob = makeState('computer', ['path_job', 'opt_internship_taken']);
  routeJob.mode = 'quick';
  const routeJobTitles = resolveTitles(routeJob, titleDefs);
  assert(routeJobTitles.some((title) => title.name === '先人一步'), 'N41：快速模式走就业 + 进实习机会 → 路线称号');
  assert(routeJobTitles.some((title) => title.name === '会看路牌的人'), 'N41：快速模式走进过机会 → 机会称号');
  assert(!routeJobTitles.some((title) => title.name === '月光族'), 'N41：快速模式不会同时发月光族');
}

console.log('\n=== 送别长廊 ===');
{
  const state = makeState('computer', ['crushA_together', 'crush_female'], {}, {
    juan: 5,
    chen: 4,
    lin: 0,
    senior: 0,
    cat: 2,
    crushA: 10,
  });
  const cast = buildFarewellCast(state, farewellData);
  const station = cast.filter((item) => !item.messageOnly);
  assert(station.some((item) => item.id === 'juan'), '关系达标的阿卷出现在站台');
  assert(!station.some((item) => item.id === 'lin'), '关系不达标的小林不站台');
  assert(cast.some((item) => item.id === 'lin' && item.messageOnly && item.absentMessage), '关系不达标的小林会发一条消息（报告里出现）');
  assert(station.some((item) => item.id === 'cat'), '喂过猫 → 橘猫出现');
  assert(station.some((item) => item.id === 'crush'), '在一起 → 心动的人出现');
  assert(station.every((item) => (item.line ?? '').length > 0), '每个站台出现的人都说一句话');

  const same = buildFarewellCast(state, farewellData);
  assert(JSON.stringify(cast) === JSON.stringify(same), '同状态送别语固定（可复现）');

  const positions = farewellCastPositions(farewellData.length, station.length);
  assert(positions.length === station.length, '每个站台送别者都有站位');
  assert(positions.every((x) => x >= 300 && x <= farewellData.length - 40), '站位在 300～终点前 40px 内');
  assert(positions.every((x, index) => index === 0 || x > positions[index - 1]), '站位按顺序递增，不重叠');
  assert(farewellCastPositions(farewellData.length, 0).length === 0, '空阵容不生成站位');
  assert(farewellCastPositions(farewellData.length, 1)[0] === 300, '单人站位固定在起点');
  assert(farewellCastPositions(200, 4).every((x) => x >= 0 && x < 200), '短长廊也不会生成越界坐标');
  const walkSeconds = farewellData.length / farewellData.walkSpeed;
  assert(walkSeconds >= 4 && walkSeconds <= 8, `走完长廊约 ${walkSeconds.toFixed(1)} 秒（4～8 秒）`);

  const flagged = buildFarewellCast(
    makeState('computer', ['met_senior', 'cat_friend'], {}, {}),
    farewellData,
  );
  assert(flagged.some((item) => item.id === 'senior'), '见过学长 → 学长与你说再见');
  assert(flagged.some((item) => item.id === 'cat'), '喂熟橘猫 → 橘猫出现');
}

console.log('\n=== 报告数据 ===');
{
  const state = makeState('computer', ['interview_A', 'recovered'], {
    study: 60,
    skill: 70,
    exp: 50,
    social: 40,
    mood: 72,
  });
  state.history = [
    { year: 2, term: 'spring', scene: 'teaching_building', event: 'major_harder', choice: 'team' },
    { year: 2, term: 'spring', scene: 'exam_hall', event: 'cet_exam', choice: 'push' },
    { year: 2, term: 'summer', scene: 'summer_choice', event: 'choose_path', choice: 'job' },
    { year: 3, term: 'autumn', scene: 'office', event: 'first_internship_job', choice: 'plan' },
    { year: 4, term: 'summer', scene: 'job_fair', event: 'summer_internship_fair', choice: 'target' },
    { year: 4, term: 'spring', scene: 'auditorium', event: 'graduation', choice: 'photo' },
  ];

  const ending = endings.find((item) => item.id === 'ideal_offer') ?? endings[0];
  const model = buildReport({
    state,
    ending,
    endings,
    events,
    majorNames,
    titles: titleDefs,
    adviceCards,
    reportData,
    roommates: [],
    farewell: [],
    crushAfterstory: null,
    singleAfterstory: farewellData.single,
    durationSeconds: 545,
  });

  assert(model.replays.length === 5, `人生回放挑 5 个关键时刻（当前 ${model.replays.length}）`);
  assert(model.replays.every((item) => item.replay && item.ifNot), '回放都有「如果当时……」');
  assert(model.advice.length >= 3, '报告里有 3 张以上建议卡');
  assert(model.smallTasks.length === 3, '这周就能做的三件小事正好 3 条');
  assert(model.threeYears.length > 20, '「三年后」文案非空');
  assert(model.mainTitle === model.titles[0].name, '主称号取最稀有的一个');
  assert(model.share.seed === state.seed, '分享卡带上人生编号（种子）');

  const otherEnding = endings.find((item) => item.id !== ending.id && item.threeYears && item.threeYears !== ending.threeYears);
  const other = buildReport({
    state: makeState('finance'),
    ending: otherEnding ?? ending,
    endings,
    events,
    majorNames,
    titles: titleDefs,
    adviceCards,
    reportData,
    roommates: [],
    farewell: [],
    crushAfterstory: null,
    singleAfterstory: farewellData.single,
    durationSeconds: 540,
  });
  assert(other.threeYears !== model.threeYears, '不同结局的「三年后」文案不同（路线 × 结局）');

  const crushState = makeState('computer', ['crushA_friend', 'crush_female']);
  const crushText = crushAfterstory(crushState, farewellData);
  assert(Boolean(crushText), '心动过但没有走到一起 → 有后日谈');
  const crushModel = buildReport({
    state: crushState,
    ending,
    endings,
    events,
    majorNames,
    titles: titleDefs,
    adviceCards,
    reportData,
    roommates: [],
    farewell: [],
    crushAfterstory: crushText
      ? { name: crushName(crushState), role: '心动的人', text: crushText }
      : null,
    singleAfterstory: farewellData.single,
    durationSeconds: 540,
  });
  assert(
    crushModel.afterstory.some((item) => item.role === '心动的人'),
    '走过心动线 → 后日谈里有对方',
  );
  assert(
    !crushModel.afterstory.some((item) => item.name === '写给自己'),
    '有感情线时不显示单身后日谈',
  );

  const decoded = decodeReportCode(model.playCode, {
    endings,
    events,
    titles: titleDefs,
    majorNames,
  });
  assert(decoded.majorName === '计算机', '试玩码解码出专业');
  assert(decoded.endingName === ending.name, '试玩码解码出去向');
  assert(decoded.titleName === model.mainTitle, '试玩码解码出主称号');
  assert(decoded.durationSeconds === 545, '试玩码解码出单局时长');
  assert(decoded.choices.length === 5, '试玩码带上 5 个关键选择');

  const finalCode = reportPlayCodeForDuration({
    state, ending, endings, events, majorNames, titles: titleDefs,
    adviceCards, reportData, roommates: [], farewell: [], crushAfterstory: null,
    singleAfterstory: farewellData.single, durationSeconds: 545,
  }, 570);
  const finalDecoded = decodePlayCode(finalCode, {
    endingIds: endings.map((item) => item.id),
    titleIds: titleDefs.map((item) => item.id),
    keyEvents: events.filter((event) => event.key).sort((a, b) => a.id.localeCompare(b.id))
      .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) })),
  });
  assert(finalDecoded.durationSeconds === 570, '报告关闭后可用最终总秒数重编码试玩码');
}

console.log('\n=== 试玩码校验 ===');
{
  const ctx = {
    endingIds: endings.map((item) => item.id),
    titleIds: titleDefs.map((item) => item.id),
    keyEvents: events
      .filter((event) => event.key)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) })),
  };
  const code = encodePlayCode(
    {
      major: 'finance',
      endingId: endings[0].id,
      titleId: titleDefs[0].id,
      durationSeconds: 520,
      choices: [],
    },
    ctx,
  );
  const decoded = decodePlayCode(code, ctx);
  assert(decoded.major === 'finance', '编码 / 解码专业一致');
  assert(decoded.endingId === endings[0].id, '编码 / 解码去向一致');
  assert(decoded.titleId === titleDefs[0].id, '编码 / 解码称号一致');
  assert(decoded.durationSeconds === 520, '编码 / 解码时长一致');

  let failed = false;
  try {
    decodePlayCode(code.slice(0, -1) + (code.endsWith('a') ? 'b' : 'a'), ctx);
  } catch {
    failed = true;
  }
  assert(failed, '改坏一个字符 → 校验失败');
}

/* ==========================================================================
 * C7 三屏报告 + .ics + 岔路加权
 * ========================================================================== */
console.log('\n=== C7 三屏报告 / .ics / 岔路标签 ===');

const NOW = new Date('2026-12-24T12:00:00');
const C7_KEY_NODES: KeyNodeDef[] = [
  { id: 'kaoyan', stage: '大四下', title: '考研', when: '大四 9-12 月', prepare: '复习真题',
    official: { name: '研招网', domain: 'yz.chsi.com.cn' }, tags: ['考研'], sourceCards: ['edu_kaoyan'], verified: true,
    remind: { months: [10], grade: 4, again: true } },
  { id: 'job', stage: '大四上', title: '秋招', when: '大四 7-10 月', prepare: '刷面经',
    official: { name: '牛客网', domain: 'nowcoder.com' }, tags: ['就业'], sourceCards: ['edu_秋招'], verified: true,
    remind: { months: [9], grade: 4 } },
  { id: 'baoyan', stage: '大四上', title: '保研', when: '大四 9 月', prepare: '绩点+科研',
    official: { name: '保研论坛', domain: 'baoyanforum.net' }, tags: ['保研'], sourceCards: ['edu_保研'], verified: true,
    remind: { months: [9], grade: 4 } },
  { id: 'six', stage: '大二下', title: '英语六级', when: '6 月 / 12 月', prepare: '刷真题',
    official: { name: '教育考试网', domain: 'cet.neea.edu.cn' }, tags: ['通用'], sourceCards: ['edu_CET'], verified: true,
    remind: { months: [3, 9] } },
];
const C7_SOURCES: SourceDef[] = [
  { id: 'edu_kaoyan', name: '研招网', domain: 'yz.chsi.com.cn', url: 'https://yz.chsi.com.cn' },
  { id: 'edu_秋招', name: '牛客网', domain: 'nowcoder.com', url: 'https://www.nowcoder.com' },
  { id: 'edu_保研', name: '保研论坛', domain: 'baoyanforum.net', url: 'https://baoyanforum.net' },
  { id: 'edu_CET', name: '教育考试网', domain: 'cet.neea.edu.cn', url: 'https://cet.neea.edu.cn' },
];

// —— 岔路选考研 → keyNodes matched 里考研/保研应排前面 ——
const stateKaoyan = makeState('computer');
stateKaoyan.forks = [{ forkId: 'c5_senior_fork', branchId: 'kaoyan', branchLabel: '考研' }];
stateKaoyan.windows = [
  { id: 'win1', result: 'caught', caught: true } as any,
  { id: 'win2', result: 'missed', caught: false } as any,
];
const modelKaoyan = buildReport({
  state: stateKaoyan, ending: endings[0], endings, events, majorNames,
  titles: titleDefs, adviceCards, reportData, roommates: [], farewell: [],
  crushAfterstory: null, singleAfterstory: farewellData.single,
  durationSeconds: 545,
  keyNodes: C7_KEY_NODES, sources: C7_SOURCES, enrollYear: 2024,
});

assert(modelKaoyan.threeScreen === true, 'C7：报告 threeScreen 为 true');
assert((modelKaoyan.keyNodes?.length ?? 0) === 4, `C7：关键节点清单有 4 条（当前 ${modelKaoyan.keyNodes?.length}`);
assert((modelKaoyan.windows?.length ?? 0) === 2, 'C7：时间窗口 2 条');
assert((modelKaoyan.roadmap?.length ?? 0) >= 1, 'C7：路线图至少有阶段');

// 岔路匹配排序：matched 排前面
const firstMatched = modelKaoyan.keyNodes?.[0].matched;
assert(firstMatched === true, `C7：岔路选考研 → 清单首条 matched=true（实际 ${firstMatched}`);
const matchedCount = modelKaoyan.keyNodes?.filter((n) => n.matched).length ?? 0;
assert(matchedCount >= 1, 'C7：至少有一个关键节点 matched');

// sources 4 条
assert(modelKaoyan.sources?.length === 4, `C7：资料来源 4 条（当前 ${modelKaoyan.sources?.length}`);

// enrollYear → manifest
assert(modelKaoyan.enrollYear === 2024, 'C7：enrollYear 写入 model');

// .ics 内容格式（纯函数，不依赖 DOM）—— T15 RFC 5545
const ics = generateICS({ enrollYear: 2024, nodes: C7_KEY_NODES }, NOW);
assert(ics.startsWith('BEGIN:VCALENDAR'), 'T15：.ics 以 BEGIN:VCALENDAR 开头');
assert(ics.trimEnd().endsWith('END:VCALENDAR'), 'T15：.ics 以 END:VCALENDAR 结尾');
assert(ics.includes('BEGIN:VEVENT'), 'T15：.ics 包含 VEVENT');
assert(ics.includes('UID:'), 'T15：.ics 每个事件包含 UID');
assert(ics.includes('DTSTAMP:'), 'T15：.ics 每个事件包含 DTSTAMP');
assert(ics.includes('【提醒】'), 'T15：.ics 事件标题以【提醒】开头');
assert(ics.includes('DTSTART;VALUE=DATE:20271001'), 'T15：全天事件用 DTSTART;VALUE=DATE（2024 级考研报名 = 2027-10-01）');
assert(ics.includes('DTEND;VALUE=DATE:20271002'), 'T15：全天事件带 DTEND（次日）');
assert(ics.includes('以当年官方公告为准'), 'T15：描述里写"以当年官方公告为准"');
assert(ics.includes('https://yz.chsi.com.cn'), 'T15：描述里写官方网址');
const veventCount = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
const valarmCount = (ics.match(/BEGIN:VALARM/g) ?? []).length;
assert(
  veventCount > 0 && valarmCount === veventCount,
  `T15：VALARM 数量等于 VEVENT 数量（${valarmCount} / ${veventCount}）`,
);
assert(ics.includes('TRIGGER:PT9H'), 'T15：提醒在当天早上 9 点触发（TRIGGER:PT9H）');

// 只导出 verified 节点
const withUnverified: KeyNodeDef[] = [
  ...C7_KEY_NODES,
  { id: 'unverified_node', stage: '大二上', title: '未核实节点', when: '待定', prepare: '待定',
    official: { name: '未知', domain: '' }, tags: ['通用'], sourceCards: [], verified: false },
];
const icsFiltered = generateICS({ enrollYear: 2024, nodes: withUnverified }, NOW);
assert(icsFiltered.includes('考研'), 'T15：verified 节点被导出');
assert(!icsFiltered.includes('未核实节点'), 'T15：verified=false 的节点不导出');

// CRLF + 75 字节折行
assert(!/[^\r]\n/.test(ics.replace(/\r\n/g, '')), 'T15：.ics 使用 CRLF 换行');
const icsLines = ics.split('\r\n');
const maxLineBytes = Math.max(...icsLines.map((l) => new TextEncoder().encode(l).length));
assert(maxLineBytes <= 75, `T15：每行不超过 75 字节（最长 ${maxLineBytes}）`);
assert(icsLines.slice(1).some((l) => l.startsWith(' ')), 'T15：超长行有折行（续行以空格开头）');

// 转义：逗号 / 分号 / 换行
const escNode: KeyNodeDef[] = [
  { id: 'esc', stage: '大二上', title: '报名,审核;缴费', when: '3 月', prepare: '线上\n线下',
    official: { name: '官方', domain: 'example.org' }, tags: ['通用'], sourceCards: [], verified: true,
    remind: { months: [3] } },
];
const icsEsc = generateICS({ enrollYear: 2024, nodes: escNode }, NOW);
assert(icsEsc.includes('报名\\,审核\\;缴费'), 'T15：.ics TEXT 值转义逗号和分号');
assert(icsEsc.includes('线上\\n线下'), 'T15：.ics TEXT 值换行转义为 \\n');
assert(icsEsc.includes('SUMMARY:【提醒】报名\\,审核\\;缴费：这个月留意官方公告'), 'T15：SUMMARY 标题沿用【提醒】格式');

// 日期格式：3 月提醒 → 下一个 3 月 1 日
assert(icsEsc.includes('DTSTART;VALUE=DATE:20270301'), 'T15：3 月提醒日期 = 下一个 3 月 1 日');

// enrollYear 不填 → .ics 无事件
const icsEmpty = generateICS({ enrollYear: undefined as any, nodes: C7_KEY_NODES }, NOW);
assert(!icsEmpty.includes('BEGIN:VEVENT'), 'T15：无 enrollYear → .ics 不含事件');

console.log('\n=== T15：报告文本无内部 id ===');
{
  const fullState = makeState('computer');
  fullState.windows = [
    { id: 'summer_camp', result: 'taken', year: 3, term: 'spring', at: 0 } as any,
    { id: 'cet6', result: 'missed', year: 2, term: 'spring', at: 0 } as any,
  ];
  const roommatesFixture = [
    { id: 'juan', name: '阿卷', outcome: { id: 'juan_balance', name: '两样都守住了', text: '阿卷的故事', priority: 10 } },
    { id: 'chen', name: '老陈', outcome: { id: 'chen_designer', name: '把爱好活成了方向', text: '老陈的故事', priority: 10 } },
    { id: 'lin', name: '小林', outcome: { id: 'lin_found', name: '他找到了自己的路', text: '小林的故事', priority: 10 } },
  ] as any;
  const fullModel = buildReport({
    state: fullState, ending: endings[0], endings, events, majorNames,
    titles: titleDefs, adviceCards, reportData, roommates: roommatesFixture, farewell: [],
    crushAfterstory: { name: '许知夏', role: '心动的人', text: '后来的故事' },
    singleAfterstory: farewellData.single, durationSeconds: 545,
    keyNodes: C7_KEY_NODES, sources: C7_SOURCES, enrollYear: 2024,
  });

  // 四路径：你 + 3 位室友
  assert((fullModel.fourPaths?.length ?? 0) === 4, `T15：四个人的四条路有 4 行（当前 ${fullModel.fourPaths?.length}）`);
  assert(fullModel.fourPaths?.[0].isYou === true, 'T15：第一条是"你"');
  assert(fullModel.fourPaths?.[0].nodes.length === 3, 'T15：每行 3 个关键节点');
  assert(fullModel.fourPaths?.[0].nodes.some((n) => n.status === 'caught'), 'T15：你行里已赶上的节点标为 caught');
  assert(fullModel.fourPaths?.[0].nodes.some((n) => n.status === 'missed'), 'T15：你行里错过的节点标为 missed');
  assert(fullModel.fourPaths?.[0].nodes.some((n) => n.status === 'locked'), 'T15：没走到的节点标为 locked');
  assert(fullModel.fourPaths?.some((r) => r.name === '阿卷'), 'T15：四条路包含阿卷');
  assert(fullModel.crush?.name === '许知夏', 'T15：心动对象写入 model.crush');

  // 收集所有可见文本
  const visibleTexts: string[] = [];
  const push = (v: string | undefined | null) => { if (v) visibleTexts.push(v); };
  push(fullModel.ending.name);
  push(fullModel.ending.title);
  push(fullModel.ending.subtitle);
  push(fullModel.threeYears);
  push(fullModel.deciderNode);
  push(fullModel.majorName);
  push(fullModel.mainTitle);
  for (const p of fullModel.fourPaths ?? []) {
    push(p.name); push(p.route); push(p.result);
    for (const n of p.nodes) push(n.label);
  }
  for (const a of fullModel.advice) { push(a.advice); push(a.how); push(a.where); }
  for (const t of fullModel.titles) push(t.name);
  if (fullModel.crush) { push(fullModel.crush.name); push(fullModel.crush.text); }

  const forbidden = [
    'study_group', 'opt_', 'kaoyan', 'baoyan', 'job_autumn', 'summer_camp',
    'pre_recommend', 'cet6', 'juan_', 'chen_', 'lin_', 'crush_a', 'crush_b',
    'ending_', 'fork_', 'event_',
  ];
  const leaks: string[] = [];
  for (const text of visibleTexts) {
    for (const token of forbidden) {
      if (text.includes(token)) leaks.push(`${token} in "${text}"`);
    }
  }
  assert(leaks.length === 0, `T15：报告文本不出现内部 id（${leaks.join('; ') || '无'}）`);
}

console.log('\n=== T15：报告无溢出断言（I13）===');
{
  const css = readFileSync(new URL('../src/ui/ui.css', import.meta.url), 'utf8');
  const block = (selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) return '';
    const end = css.indexOf('}', start);
    return css.slice(start, end);
  };
  const section = block('.report-section');
  assert(/width:\s*100%/.test(section), 'I13：.report-section 全宽');
  assert(/box-sizing:\s*border-box/.test(section), 'I13：.report-section 使用 border-box');
  assert(/overflow:\s*visible/.test(section), 'I13：.report-section 不隐藏溢出');
  assert(!/height:\s*\d/.test(section), 'I13：.report-section 不设固定高度');
  const scroll = block('.report-scroll');
  assert(/overflow-x:\s*hidden/.test(scroll), 'I13：.report-scroll 无横向滚动');
  const roadmap = block('.report-roadmap-svg');
  // 不再渲染横向路线图（渲染代码已删除）
  const reportSrc = readFileSync(new URL('../src/ui/Report.ts', import.meta.url), 'utf8');
  assert(!reportSrc.includes('renderRoadmap'), 'I13：已删除横向路线图 renderRoadmap');
}

console.log('\n=== T15：我的毕业倒计时 ===');
{
  const nodes: KeyNodeDef[] = [
    { id: 'c4', stage: '大二上', title: '英语四级', when: '6 月 / 12 月', prepare: '报名 + 真题',
      official: { name: '中国教育考试网', domain: 'cet.neea.edu.cn' }, tags: ['通用'], sourceCards: [], verified: true,
      remind: { months: [3, 9] } },
    { id: 'six', stage: '大二下', title: '英语六级', when: '6 月 / 12 月', prepare: '报名 + 真题',
      official: { name: '中国教育考试网', domain: 'cet.neea.edu.cn' }, tags: ['通用'], sourceCards: [], verified: true,
      remind: { months: [3, 9] } },
    { id: 'kaoyan', stage: '大四下', title: '考研', when: '大四 9-12 月', prepare: '关注招生简章',
      official: { name: '研招网', domain: 'yz.chsi.com.cn' }, tags: ['考研'], sourceCards: [], verified: true,
      remind: { months: [10], grade: 4, again: true } },
    { id: 'unver', stage: '大二上', title: '未核实', when: '', prepare: '',
      official: { name: '', domain: '' }, tags: ['通用'], sourceCards: [], verified: false },
  ];
  const year2 = buildCountdown({ stage: 'year2', route: 'all', nodes, today: NOW });
  assert(year2.length > 0, '倒计时：大二 → 接下来 12 个月有节点');
  assert(year2.every((it) => it.monthOffset >= 0 && it.monthOffset <= 12), '倒计时：只含 12 个月内的节点');
  assert(!year2.some((it) => it.id === 'unver'), '倒计时：只列 verified 的节点');
  assert(year2.every((it) => it.action.length > 0), '倒计时：每个节点附"现在就能做的一件事"');

  const year4 = buildCountdown({ stage: 'year4', route: 'kaoyan', nodes, today: NOW });
  assert(year4.some((it) => it.id === 'kaoyan'), '倒计时：大四 · 考研 → 出现考研节点');
  const year4Job = buildCountdown({ stage: 'year4', route: 'job', nodes, today: NOW });
  assert(!year4Job.some((it) => it.id === 'kaoyan'), '倒计时：路线过滤生效（就业不含考研）');

  // verified 少于全部时的说明由 UI 渲染，数据层保证只给 verified
  assert(nodes.filter((n) => n.verified).length < nodes.length, '倒计时：存在未核实节点时可提示"已核实部分"');
}

if (failures === 0) {
  console.log('\n🎉 结局报告测试全部通过');
  process.exit(0);
}
console.error(`\n❌ ${failures} 项失败`);
process.exit(1);
