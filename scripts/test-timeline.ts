/**
 * 时间轴与事件调度的最小测试。
 * 运行：npm run test:timeline（tsx，在 Node 中直接跑，不经过 Phaser / 浏览器）。
 */
import { readFileSync } from 'node:fs';
import { apply } from '../src/core/effects';
import { RNG } from '../src/core/rng';
import { scheduleScene } from '../src/core/scheduler';
import type { ScheduledEvent } from '../src/core/scheduler';
import { MIN_EVENT_GAP } from '../src/core/scheduler';
import { createState } from '../src/core/state';
import {
  locate,
  nextSceneRef,
  sceneStart,
  totalDistance,
} from '../src/core/timeline';
import type { TimelineData, TimelineSceneData } from '../src/core/timeline';
import type { GameEvent, GameState } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) {
    console.log(`  ✓ ${message}`);
  } else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

function section(title: string): void {
  console.log(`\n=== ${title} ===`);
}

function loadJson<T>(relativePath: string): T {
  const url = new URL(relativePath, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

const timeline = loadJson<TimelineData>('../src/data/timeline.json');
const events = loadJson<{ events: GameEvent[] }>('../src/data/events/test.json').events;
const sceneDefs = loadJson<{ scenes: { id: string; name: string }[] }>('../src/data/scenes.json').scenes;

/* -------------------- 1. 数据格式 -------------------- */
section('数据格式');
{
  assert(timeline.segments.length === 1, '时间轴目前只有大一上学期一段');
  const segment = timeline.segments[0];
  assert(segment.year === 1 && segment.term === 'autumn', '第一段是 year 1 / autumn');
  assert(segment.scenes.length === 2, '该段包含 2 个场景');
  assert(segment.scenes[0].scene === 'dorm' && segment.scenes[1].scene === 'canteen', '场景顺序 dorm → canteen');

  assert(events.length === 10, '共 10 条事件');
  assert(events.filter((event) => event.type === 'fixed').length === 2, '2 条固定事件');
  assert(events.filter((event) => event.type === 'random').length === 8, '8 条随机事件');
  assert(
    events.every((event) => event.options.length >= 1 && event.options.length <= 3),
    '每条事件 1～3 个选项',
  );
  assert(sceneDefs.length === 2, 'scenes.json 定义了 2 个场景');
}

/* -------------------- 2. 距离定位 -------------------- */
section('locate / sceneStart');
{
  const dorm = locate(timeline, 0);
  assert(dorm.sceneIndex === 0 && dorm.local === 0, 'distance 0 在第一个场景起点');
  assert(dorm.start === 0 && dorm.end === 1600, '第一个场景 0～1600');

  const dormLate = locate(timeline, 1599);
  assert(dormLate.sceneIndex === 0, 'distance 1599 仍在宿舍');

  const canteen = locate(timeline, 1600);
  assert(canteen.sceneIndex === 1 && canteen.local === 0, 'distance 1600 进入食堂');

  const end = locate(timeline, 2800);
  assert(end.finished === true, '走到总长度时标记 finished');

  const beyond = locate(timeline, 9999);
  assert(beyond.finished === true && beyond.local === 1200, '超出总长度停在最后一个场景末尾');

  assert(totalDistance(timeline) === 2800, '总长度 2800');
  assert(sceneStart(timeline, 0, 0) === 0 && sceneStart(timeline, 0, 1) === 1600, 'sceneStart 计算正确');
}

/* -------------------- 3. 场景推进 -------------------- */
section('nextSceneRef');
{
  assert(
    JSON.stringify(nextSceneRef(timeline, 0, 0)) === JSON.stringify({ segmentIndex: 0, sceneIndex: 1 }),
    '宿舍下一个是食堂',
  );
  assert(nextSceneRef(timeline, 0, 1) === null, '食堂是最后一段的最后一个场景，返回 null');

  // 合成两段，验证跨学期推进
  const twoSegments: TimelineData = {
    segments: [
      { ...timeline.segments[0], scenes: [timeline.segments[0].scenes[0]] },
      { ...timeline.segments[0], year: 1, term: 'spring', scenes: [timeline.segments[0].scenes[1]] },
    ],
  };
  assert(
    JSON.stringify(nextSceneRef(twoSegments, 0, 0)) === JSON.stringify({ segmentIndex: 1, sceneIndex: 0 }),
    '同一段最后一个场景会进入下一段',
  );
  assert(nextSceneRef(twoSegments, 1, 0) === null, '最后一段的最后一个场景返回 null');
}

/* -------------------- 4. 固定事件与 slots -------------------- */
section('固定事件与随机数量');
{
  const state = createState('computer', '', '', '', 20240101);
  const rng = new RNG(state.seed);
  const dormScene = timeline.segments[0].scenes[0];
  const list = scheduleScene({ scene: dormScene, sceneStart: 0, state, rng, events });

  assert(list.length === dormScene.slots + dormScene.fixed.length, '事件总数 = 固定事件数 + slots');
  assert(list.some((item) => item.eventId === 'meet_roommates' && item.at === 200), '固定事件 meet_roommates 在 200');
  assert(list.some((item) => item.eventId === 'dorm_night_chat' && item.at === 1000), '固定事件 dorm_night_chat 在 1000');

  const randomCount = list.filter(
    (item) => !dormScene.fixed.some((fixed) => fixed.event === item.eventId),
  ).length;
  assert(randomCount === dormScene.slots, '随机事件数量等于 slots');
  console.log('宿舍事件：', JSON.stringify(list));
}

/* -------------------- 5. 同种子顺序一致 -------------------- */
section('同种子事件顺序一致');
{
  const runOnce = (): ScheduledEvent[] => {
    const state = createState('computer', '', '', '', 777);
    const rng = new RNG(state.seed);
    const first = scheduleScene({
      scene: timeline.segments[0].scenes[0],
      sceneStart: 0,
      state,
      rng,
      events,
    });
    const second = scheduleScene({
      scene: timeline.segments[0].scenes[1],
      sceneStart: 1600,
      state,
      rng,
      events,
    });
    return [...first, ...second];
  };

  const a = runOnce();
  const b = runOnce();
  assert(JSON.stringify(a) === JSON.stringify(b), '两次运行事件顺序完全一致');
  console.log('事件序列：', a.map((item) => `${item.eventId}@${item.at}`).join(' → '));
}

/* -------------------- 6. once 去重 -------------------- */
section('once 事件不重复');
{
  const state = createState('computer', '', '', '', 4242);
  const rng = new RNG(state.seed);
  const dormScene = timeline.segments[0].scenes[0];

  const first = scheduleScene({ scene: dormScene, sceneStart: 0, state, rng, events });
  const second = scheduleScene({ scene: dormScene, sceneStart: 0, state, rng, events });

  const onceIds = first
    .map((item) => events.find((event) => event.id === item.eventId))
    .filter((event): event is GameEvent => Boolean(event?.once))
    .map((event) => event.id);

  const repeated = second.filter((item) => onceIds.includes(item.eventId));
  assert(repeated.length === 0, `第二次进入同一场景时 once 事件不再出现（已出现 ${onceIds.join(', ') || '无'}）`);
}

/* -------------------- 7. 同类不连续 -------------------- */
section('同一 category 不连续出现');
{
  const state = createState('computer', '', '', '', 24680);
  const rng = new RNG(state.seed);
  const picks: string[] = [];
  const categories: string[] = [];

  for (const scene of timeline.segments[0].scenes) {
    const list = scheduleScene({ scene, sceneStart: 0, state, rng, events });
    const fixedIds = new Set(scene.fixed.map((item) => item.event));
    for (const item of list) {
      if (fixedIds.has(item.eventId)) continue;
      picks.push(item.eventId);
      categories.push(events.find((event) => event.id === item.eventId)?.category ?? '?');
    }
  }

  let adjacentSame = false;
  for (let i = 1; i < categories.length; i++) {
    if (categories[i] === categories[i - 1]) adjacentSame = true;
  }
  assert(!adjacentSame, `随机事件分类不连续重复（${categories.join(' → ')}）`);
  assert(picks.length === 4, `两个场景共补 4 个随机事件（实际 ${picks.length}）`);
}

/* -------------------- 8. 最小间隔 -------------------- */
section('事件间隔');
{
  const state = createState('computer', '', '', '', 13579);
  const rng = new RNG(state.seed);
  let ok = true;
  let start = 0;
  for (const scene of timeline.segments[0].scenes) {
    const list = scheduleScene({ scene, sceneStart: start, state, rng, events });
    for (let i = 1; i < list.length; i++) {
      if (list[i].at - list[i - 1].at < MIN_EVENT_GAP) ok = false;
    }
    start += scene.length;
  }
  assert(ok, `相邻事件间距不小于 ${MIN_EVENT_GAP}px`);
}

/* -------------------- 9. 伏笔优先 -------------------- */
section('到期伏笔优先');
{
  const state = createState('computer', '', '', '', 555);
  state.attrs.social = 60;
  state.pending.push({ event: 'senior_referral', year: 1, term: 'autumn', scene: 'canteen' });

  const rng = new RNG(state.seed);
  const list = scheduleScene({
    scene: timeline.segments[0].scenes[1],
    sceneStart: 1600,
    state,
    rng,
    events,
  });

  assert(list.some((item) => item.eventId === 'senior_referral'), '到期的学长内推被排进食堂');
  assert(state.pending.length === 0, '伏笔被消费掉');
}

/* -------------------- 10. 状态事件优先 -------------------- */
section('状态事件优先');
{
  const state = createState('computer', '', '', '', 31415);
  state.attrs.mood = 10;
  const rng = new RNG(state.seed);
  const list = scheduleScene({
    scene: timeline.segments[0].scenes[0],
    sceneStart: 0,
    state,
    rng,
    events,
  });
  assert(list.some((item) => item.eventId === 'mood_dip'), '心态低于 20 时触发情绪低潮');
}

/* -------------------- 11. 连锁事件优先 -------------------- */
section('连锁事件优先');
{
  const state = createState('computer', '', '', '', 2718);
  state.lastEventId = 'dorm_lights_out';
  state.lastEventCategory = '日常';

  const scene: TimelineSceneData = { scene: 'dorm', length: 1200, fixed: [], slots: 1 };
  const rng = new RNG(state.seed);
  const list = scheduleScene({ scene, sceneStart: 0, state, rng, events });
  assert(list.length === 1 && list[0].eventId === 'night_snack', '上一个事件是断电时优先接夜宵');
}

/* -------------------- 12. 状态字段 -------------------- */
section('调度写入状态');
{
  const state: GameState = createState('computer', '', '', '', 1);
  const rng = new RNG(state.seed);
  scheduleScene({ scene: timeline.segments[0].scenes[0], sceneStart: 0, state, rng, events });
  assert(state.seenEvents.length > 0, 'seenEvents 记录了已出现的事件');
  assert(state.lastEventId !== '' && state.lastEventCategory !== '', '记录了最近事件与分类');
  assert(state.sceneId === '' || state.sceneId === 'dorm', 'sceneId 由场景层负责写入');
}

/* -------------------- 13. 所有选项可安全执行 -------------------- */
section('事件选项效果');
{
  let allInRange = true;
  let missingFeedback = 0;

  for (const event of events) {
    for (const option of event.options) {
      if (!option.feedback) missingFeedback += 1;
      if (!option.effect) continue;
      const state = createState('computer', '', '', '', 99);
      apply(option.effect, state);
      for (const value of Object.values(state.attrs)) {
        if (value < 0 || value > 100) allInRange = false;
      }
    }
  }

  assert(allInRange, '所有选项执行后属性都在 0～100');
  assert(missingFeedback === 0, `所有选项都有反馈文案（缺失 ${missingFeedback} 条）`);
}

if (failures === 0) {
  console.log('\n🎉 时间轴与调度测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
