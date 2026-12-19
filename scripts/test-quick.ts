/**
 * 快速时间轴与模式回归：npm run test:quick
 * 包含引用 / 前置校验负例、双模式确定性、核心内容保留与报告差异。
 */
import { readFileSync } from 'node:fs';
import { validateQuickTimeline } from '../src/core/quickValidation';
import { simulateRun, BOTS } from '../src/core/simulation';
import { buildReport } from '../src/core/report';
import { decodePlayCode, encodePlayCode } from '../src/core/playcode';
import { createBaseState } from '../src/core/state';
import { scheduleScene } from '../src/core/scheduler';
import { RNG } from '../src/core/rng';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent, GameState } from '../src/core/types';
import type { EndingDef } from '../src/core/endings';
import type { MajorDef, TraitDef } from '../src/core/setup';
import type { AppearanceData } from '../src/core/appearance';
import type { ResumeData } from '../src/core/resume';
import type { InterviewData } from '../src/core/interview';
import type { RoommateData } from '../src/core/types';
import type { AdviceCard } from '../src/core/advice';
import type { TitleDef } from '../src/core/titles';
import type { ReportData } from '../src/core/report';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}
let failures = 0;
function check(name: string, condition: boolean, detail = ''): void {
  if (condition) console.log(`  ✓ ${name}${detail ? ` ${detail}` : ''}`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}${detail ? ` ${detail}` : ''}`);
  }
}

const quick = load<TimelineData>('../src/data/timeline_quick.json');
const full = load<TimelineData>('../src/data/timeline.json');
const events = [
  ...load<{ events: GameEvent[] }>('../src/data/events/required.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/test.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/campus.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/city.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/payoff.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush_b.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/crush_c.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/roommates.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/senior.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/extra_chains.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/chains/opening.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_computer.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_finance.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_medicine.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/major_art.json').events,
];
const sceneIds = new Set(load<{ scenes: { id: string }[] }>('../src/data/scenes.json').scenes.map((scene) => scene.id));
const majorDefs = load<{ majors: { id: string; attrs?: Record<string, number>; money?: number }[] }>('../src/data/majors.json').majors;
const traitDefs = load<{ traits: { id: string; attrs?: Record<string, number>; money?: number; flags?: string[] }[] }>('../src/data/traits.json').traits;
const initialModifiers = majorDefs.flatMap((major) => traitDefs.map((trait) => ({
  attrs: Object.fromEntries(Object.keys({ ...major.attrs, ...trait.attrs }).map((key) => [key, (major.attrs?.[key] ?? 0) + (trait.attrs?.[key] ?? 0)])),
  money: (major.money ?? 0) + (trait.money ?? 0),
  flags: trait.flags,
})));
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const majors = load<{ majors: MajorDef[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: TraitDef[] }>('../src/data/traits.json').traits;
const appearance = load<AppearanceData>('../src/data/appearance.json');
const resumes = load<ResumeData>('../src/data/resumes.json');
const interview = load<InterviewData>('../src/data/interview.json');
const roommates = load<RoommateData>('../src/data/chains/roommates.json');
const adviceCards = load<{ cards: AdviceCard[] }>('../src/data/advice.json').cards;
const titleDefs = load<{ titles: TitleDef[] }>('../src/data/titles.json').titles;
const reportData = load<ReportData>('../src/data/report.json');

const base = { events, endings, majors, traits, appearance, resumes, interview, roommates, collectSequence: true } as const;

console.log('\n=== 快速引用与前置校验 ===');
{
  const errors = validateQuickTimeline(quick, { sceneIds, events, initialModifiers });
  check('正式快速时间轴无引用 / 前置错误', errors.length === 0);
  if (errors.length) console.error(errors.join('\n'));

  const badScene = structuredClone(quick);
  badScene.segments[0].scenes[0].scene = 'not_a_scene';
  check('不存在的场景被检出', validateQuickTimeline(badScene, { sceneIds, events, initialModifiers }).some((error) => error.includes('不存在的场景')));

  const badEvent = structuredClone(quick);
  badEvent.segments[0].scenes[1].fixed[0].event = 'missing_event';
  check('不存在的固定事件被检出', validateQuickTimeline(badEvent, { sceneIds, events, initialModifiers }).some((error) => error.includes('固定事件不存在')));

  // crush_ask when: year=1 spring。挂到错误学年（year=2 autumn）的 canteen 上，
  // validator 检查 reachable 时 year 不匹配 → 应报「无法触发」。
  const unreachable = structuredClone(quick);
  const wrongSeg = unreachable.segments.find((s) => s.year === 2 && s.term === 'autumn')!;
  const wrongScene = wrongSeg.scenes.find((s: { scene: string }) => s.scene === 'canteen') as any;
  wrongScene.pool = ['crush_ask'];
  const errors2 = validateQuickTimeline(unreachable, { sceneIds, events, initialModifiers });
  check('错误学年的心动连锁被检出', errors2.some((error) => error.includes('crush_ask') && error.includes('无法')));

  // 给 year=1 spring 的 convenience_store 加 crush_style pool，再加永远不可达的 when，
  // validator 应报「场景条件没有可行路线」。
  const unreachableScene = structuredClone(quick);
  const crASeg = unreachableScene.segments.find((s) => s.year === 1 && s.term === 'spring')!;
  const crAScene = crASeg.scenes.find((s: { scene: string }) => s.scene === 'convenience_store') as any;
  crAScene.pool = ['crush_style'];
  crAScene.when = { flag: 'never_chosen_in_quick' };
  const errors3 = validateQuickTimeline(unreachableScene, { sceneIds, events, initialModifiers });
  check('无法到达的心动分支场景被检出', errors3.some((error) => error.includes('crush_style') && error.includes('场景条件没有可行路线')));
}

console.log('\n=== 双模式确定性与精选内容 ===');
{
  for (const mode of ['full', 'quick'] as const) {
    const timeline = mode === 'quick' ? quick : full;
    for (const bot of BOTS) {
      const first = simulateRun({ ...base, timeline, bot, seed: 26001, gameMode: mode });
      const second = simulateRun({ ...base, timeline, bot, seed: 26001, gameMode: mode });
      check(`${mode}/${bot} 同种子完全一致`, JSON.stringify(first) === JSON.stringify(second));
      check(`${mode}/${bot} 能走到结局`, endings.some((ending) => ending.id === first.endingId));
      if (mode === 'quick') {
        check(`quick/${bot} 实际触发 HR`, first.minigames.includes('hr_six'));
        check(`quick/${bot} 至少一个其它小游戏`, first.minigames.some((id) => id !== 'hr_six'));
        check(`quick/${bot} 至少三个名场面`, first.vistas.length >= 3);
        check(`quick/${bot} 含送别与报告预算`, first.duration.farewellSeconds === 8 && first.duration.reportSeconds === 25);
      }
    }
  }

  const a = simulateRun({ ...base, timeline: quick, bot: 'juan', seed: 26002, gameMode: 'quick' });
  const b = simulateRun({ ...base, timeline: quick, bot: 'lie', seed: 26002, gameMode: 'quick' });
  check('快速不同策略产生不同选择序列', JSON.stringify(a.sequence) !== JSON.stringify(b.sequence));
  const study = simulateRun({ ...base, timeline: quick, bot: 'juan', seed: 26003, gameMode: 'quick' });
  const lie = simulateRun({ ...base, timeline: quick, bot: 'lie', seed: 26003, gameMode: 'quick' });
  const studySignature = JSON.stringify({ ending: study.endingId, attrs: study.attrs, counters: study.counters });
  const lieSignature = JSON.stringify({ ending: lie.endingId, attrs: lie.attrs, counters: lie.counters });
  check(
    '学习 / 躺平策略产生可区分的结局或属性',
    study.endingId !== lie.endingId || studySignature !== lieSignature,
    `（${study.endingId} vs ${lie.endingId}，学业 ${study.attrs.study} vs ${lie.attrs.study}）`,
  );
  check('快速总距离明显低于完整', a.distance < simulateRun({ ...base, timeline: full, bot: 'juan', seed: 26002, gameMode: 'full' }).distance * 0.7);
}

console.log('\n=== 精选池实际调度 ===');
{
  // quick timeline 已全 fixed 化（slots=0, pool=[]），这里临时给 scene 注入 slots+pool 来验证 scheduler 对精选事件的可达性。
  const findScene = (year: number, term: string, sceneName: string) => {
    const segment = quick.segments.find((item) => item.year === year && item.term === term)!;
    return segment.scenes.find((s: { scene: string }) => s.scene === sceneName)! as any;
  };
  const scheduleWith = (scene: any, state: GameState, eventId: string, opts?: { allowWhen?: boolean }) => {
    // 构造临时 scene：保留原属性 + 注入 slots/pool + 按需覆盖 allowWhen
    const tempScene: any = { ...scene, slots: 1, pool: [eventId] };
    if (opts?.allowWhen) tempScene.allowWhen = true;
    state.year = scene.year ?? 0;
    state.term = scene.term as GameState['term'];
    state.sceneId = scene.scene;
    return scheduleScene({ scene: tempScene, sceneStart: 0, state, rng: new RNG(26001), events })
      .map((item) => item.eventId);
  };

  // wish_swim_done when: year=[1,2] term=[spring,summer] scene=[playground]
  // quick timeline year=1 autumn 有 playground 但 term 不匹配 → 用 allowWhen 覆盖
  const wishScene = { ...findScene(1, 'autumn', 'playground'), year: 1, term: 'autumn' };
  const wished = createBaseState('computer', '', 'male', '测试', 1);
  wished.flags.push('wish_swim');
  const scheduled = scheduleWith(wishScene, wished, 'wish_swim_done', { allowWhen: true });
  check('游泳愿望完成事件在精选场景可实际触发', scheduled.includes('wish_swim_done'), scheduled.join(','));

  // wish_music_done when: year=[1,2,3] term=[spring,summer] scene=[shopping_street]
  const musicScene = { ...findScene(3, 'spring', 'shopping_street'), year: 3, term: 'spring' };
  const music = createBaseState('computer', '', 'male', '测试', 1);
  music.flags.push('wish_music');
  check('音乐节愿望完成事件可覆盖原场景限制并触发', scheduleWith(musicScene, music, 'wish_music_done').includes('wish_music_done'));

  // wish_scholarship_done when: year=[2,3] term=[autumn,spring] scene=[teaching_building, major_building, library]
  const scholarshipScene = { ...findScene(2, 'spring', 'major_building'), year: 2, term: 'spring' };
  const scholarship = createBaseState('medicine', 'scholar', 'female', '测试', 1);
  scholarship.flags.push('wish_scholarship');
  scholarship.attrs.study = 60;
  check('奖学金愿望完成事件在属性达标时可触发', scheduleWith(scholarshipScene, scholarship, 'wish_scholarship_done').includes('wish_scholarship_done'));

  // crush_ask when: year=1 spring
  const romanceScene = { ...findScene(1, 'spring', 'convenience_store'), year: 1, term: 'spring' };
  const crush = createBaseState('computer', '', 'male', '测试', 1);
  crush.flags.push('crushA_met');
  crush.crushPref = 'female'; // C6-4：不开启=off，心动线测试要显式开启
  check('心动邀请在满足相遇前置时可触发', scheduleWith(romanceScene, crush, 'crush_ask').includes('crush_ask'));

  // juan_phone when: year=2 spring
  const roommateScene = { ...findScene(2, 'spring', 'major_building'), year: 2, term: 'spring' };
  const roommate = createBaseState('computer', '', 'male', '测试', 1);
  roommate.flags.push('met_roommates');
  check('室友电话在独立路线可触发', scheduleWith(roommateScene, roommate, 'juan_phone').includes('juan_phone'));
}

console.log('\n=== 快速报告与试玩码 ===');
{
  const state = createBaseState('computer', '', 'male', '测试', 26003);
  state.mode = 'quick';
  state.history = [{ year: 2, term: 'spring', scene: 'major_building', event: 'choose_path', choice: 'job' }];
  const ending = endings.find((item) => item.id === 'fallback') ?? endings[0];
  const input = {
    state, ending, endings, events,
    majorNames: { computer: '计算机' },
    titles: titleDefs, adviceCards, reportData,
    roommates: [], farewell: [], crushAfterstory: null, singleAfterstory: '写给自己',
    durationSeconds: 240,
  };
  const quickReport = buildReport({ ...input, quick: true });
  const fullReport = buildReport({ ...input, quick: false });
  check('快速报告标记为 quick 且恰好三张建议卡', quickReport.quick && quickReport.advice.length === 3);
  check('完整报告建议卡不被截断', fullReport.advice.length >= 3 && fullReport.advice.length >= quickReport.advice.length);

  const keyEvents = events.filter((event) => event.key).sort((a, b) => a.id.localeCompare(b.id)).map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));
  const ctx = { endingIds: endings.map((item) => item.id), titleIds: titleDefs.map((item) => item.id), keyEvents };
  const code = encodePlayCode({ major: state.major, endingId: ending.id, titleId: quickReport.titles[0]?.id ?? '', durationSeconds: 240, choices: [] }, ctx);
  const decoded = decodePlayCode(code, ctx);
  check('快速试玩码仍是 DK1 且可解码', code.startsWith('DK1-') && decoded.durationSeconds === 240 && decoded.endingId === ending.id);
  const oldCode = 'DK1-000-f0-0-c0';
  let legacy = false;
  try { legacy = decodePlayCode(oldCode, ctx).durationSeconds === 540; } catch { legacy = false; }
  check('既有 DK1 试玩码仍可解码', legacy);
}

console.log('\n=== 分支场景可解析 ===');
{
  for (const path of ['job', 'study', 'civil', 'free'] as const) {
    const state = createBaseState('computer', '', 'male', '测试', 1);
    state.path = path;
    const resolved = resolveTimeline(quick, state);
    check(`quick path=${path} 保留大三节点和最终送别`, resolved.segments.some((segment) => segment.year === 3) && resolved.segments.at(-1)?.scenes.some((scene) => scene.scene === 'train_station'));
  }
}

if (failures > 0) {
  console.error(`\n${failures} 项快速模式测试失败`);
  process.exit(1);
}
console.log('\n🎉 快速模式测试全部通过');
