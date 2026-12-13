/**
 * 四年时间轴、分支场景与调度测试：npm run test:timeline
 */
import { readFileSync } from 'node:fs';
import { RNG } from '../src/core/rng';
import { scheduleScene } from '../src/core/scheduler';
import { createBaseState } from '../src/core/state';
import { resolveTimeline, sceneLink, sceneStart, totalDistance, vistaGroups, findSceneEntry } from '../src/core/timeline';
import { VISTA_SPEED } from '../src/core/sceneryTypes';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent, GameState, Path } from '../src/core/types';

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

const timeline = load<{ segments: { year: number; term: string; scenes: unknown[] }[] }>(
  '../src/data/timeline.json',
);
const events = [
  ...load<{ events: GameEvent[] }>('../src/data/events/required.json').events,
  ...load<{ events: GameEvent[] }>('../src/data/events/test.json').events,
];

function stateFor(path: Path = ''): GameState {
  const state = createBaseState('computer', '', 'male', '测试', 2024);
  state.path = path;
  return state;
}

console.log('\n=== 时间轴结构 ===');
{
  const full = timeline as unknown as TimelineData;
  assert(timeline.segments.length === 16, '四个学年各四个学期，共 16 段');
  assert(totalDistance(full) > 28000, `总路程 ${totalDistance(full)}px；M5 压缩空过场后仍保留完整四年流程`);
  assert(timeline.segments[0].scenes.length > 0, '第一段有场景');
}

console.log('\n=== 连续衔接 ===');
{
  const full = timeline as unknown as TimelineData;
  const first = full.segments[0];
  const dormIndex = first.scenes.findIndex((scene) => scene.scene === 'dorm');
  const canteen = first.scenes[dormIndex + 1];
  assert(canteen?.scene === 'canteen', '大一上宿舍紧邻食堂');
  assert(sceneLink(full, 0, dormIndex + 1) === 'walk', '宿舍到食堂使用 walk 连续衔接');
  assert((canteen?.transitionLength ?? 0) >= 300 && (canteen?.transitionLength ?? 0) <= 600, '步行过渡带为 300～600px');
  assert(sceneLink(full, 1, 0) === 'train', '寒假火车场景使用 train 过场');
  assert(sceneLink(full, 1, 1) === 'train', '回到家乡使用 train 过场');
  const walkIndex = first.scenes.findIndex((scene, index) => index > 0 && scene.link === 'walk');
  assert(walkIndex > 0 && sceneLink(full, 0, walkIndex) === 'walk', '同校普通场景可抑制路牌黑屏');
}

console.log('\n=== 方向分支 ===');
{
  const full = timeline as unknown as TimelineData;
  const resolve = (path: Path) => resolveTimeline(full, stateFor(path));
  const ids = (path: Path) =>
    resolve(path).segments.flatMap((segment) => segment.scenes.map((scene) => scene.scene));

  assert(ids('job').includes('office'), '就业方向进入写字楼');
  assert(ids('study').includes('study_room'), '深造方向进入考研自习室');
  assert(ids('civil').includes('study_room'), '考公方向进入考研自习室');
  assert(ids('free').includes('rental'), '自由职业方向暑假在出租屋');

  for (const path of ['job', 'study', 'civil', 'free'] as Path[]) {
    const resolved = resolve(path);
    assert(totalDistance(resolved) > 25000, `path=${path} 的时间轴完整可走`);
    assert(resolved.segments.length === 16, `path=${path} 保留 16 个学期`);
  }
}

console.log('\n=== 必经事件 ===');
{
  const full = timeline as unknown as TimelineData;
  const fixedCount = timeline.segments
    .flatMap((segment) => segment.scenes as unknown as { fixed: unknown[] }[])
    .reduce((sum, scene) => sum + scene.fixed.length, 0);
  assert(fixedCount >= 14, `固定事件数量 ${fixedCount}，不少于 14 个`);

  const firstSegment = full.segments[0];
  const gateIndex = firstSegment.scenes.findIndex((scene) => scene.scene === 'school_gate');
  const gate = firstSegment.scenes[gateIndex];
  const scheduled = scheduleScene({
    scene: gate,
    sceneStart: sceneStart(full, 0, gateIndex),
    state: stateFor(),
    rng: new RNG(7),
    events,
  });
  const gateStart = sceneStart(full, 0, gateIndex);
  assert(
    scheduled.some((item) => item.eventId === 'report_arrival' && item.at - gateStart === 219),
    '报到固定出现在校门后约 219px 处',
  );

  const last = full.segments[full.segments.length - 1].scenes.at(-1)!;
  assert(last.scene === 'train_station', '最后一场是火车站');
}

console.log('\n=== 调度 ===');
{
  const full = timeline as unknown as TimelineData;
  const dormIndex = full.segments[0].scenes.findIndex((scene) => scene.scene === 'dorm');
  const dorm = full.segments[0].scenes[dormIndex];
  const build = () => {
    const state = stateFor();
    const rng = new RNG(99);
    return scheduleScene({
      scene: dorm,
      sceneStart: sceneStart(full, 0, dormIndex),
      state,
      rng,
      events,
    });
  };

  const a = build();
  const b = build();
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    '同一种子两次调度结果完全一致',
  );

  const randomCount = a.filter((item) => {
    const event = events.find((candidate) => candidate.id === item.eventId);
    return event?.type === 'random';
  }).length;
  assert(randomCount <= dorm.slots, `随机事件数量 ${randomCount} 不超过 slots ${dorm.slots}`);

  const dormStart = sceneStart(full, 0, dormIndex);
  const fixed = a.find((item) => item.eventId === 'meet_roommates');
  assert(fixed !== undefined && fixed.at - dormStart === 113, '认识室友固定出现在宿舍后约 113px 处');

  const state = stateFor();
  const first = scheduleScene({
    scene: dorm,
    sceneStart: 0,
    state,
    rng: new RNG(5),
    events,
  });
  const second = scheduleScene({
    scene: dorm,
    sceneStart: 0,
    state,
    rng: new RNG(5),
    events,
  });
  const firstRandom = new Set(
    first.filter((item) => events.find((event) => event.id === item.eventId)?.type === 'random').map((item) => item.eventId),
  );
  const repeated = second.filter(
    (item) => firstRandom.has(item.eventId) && events.find((event) => event.id === item.eventId)?.type === 'random',
  );
  assert(repeated.length === 0, 'once 随机事件不会在同一局重复出现');
}

console.log('\n=== 学期边界 ===');
{
  const full = timeline as unknown as TimelineData;
  const boundaries = full.segments.map((segment, index) => {
    const start = sceneStart(full, index, 0);
    return `${segment.year}-${segment.term}@${start}`;
  });
  assert(new Set(boundaries).size === boundaries.length, '每个学期的起始距离互不重叠');
}

console.log('\n=== 名场面 ===');
{
  const full = timeline as unknown as TimelineData;
  const groups = vistaGroups(full);
  assert(groups.length === 6, `名场面数量 ${groups.length} 为 6`);
  assert(
    groups.every((group) => group.entries.every((entry) => entry.scene.fixed.length === 0 && entry.scene.slots === 0)),
    '名场面条目不携带事件与随机空位',
  );
  assert(
    groups.every((group) => group.entries.every((entry) => entry.scene.speed === VISTA_SPEED)),
    `名场面条目速度倍率为 ${VISTA_SPEED}`,
  );
  assert(groups.find((group) => group.id === 'graduation_night')?.entries.length === 2, '毕业夜由礼堂外与站台两段组成');
  assert(findSceneEntry(full, 0, 'school_gate')?.vista === undefined, '按场景 id 查找优先取非名场面条目');
  assert(findSceneEntry(full, 0, 'school_gate')?.fixed.length === 1, '校门普通条目仍带报到事件');
}

console.log('\n=== 场景衔接 ===');
{
  const full = timeline as unknown as TimelineData;
  const problems: string[] = [];
  for (const [segmentIndex, segment] of full.segments.entries()) {
    for (const [sceneIndex, scene] of segment.scenes.entries()) {
      if (scene.when) continue;
      const link = scene.link ?? (sceneIndex > 0 ? 'walk' : 'timeskip');
      if (sceneIndex === 0 && link === 'walk') problems.push(`${segment.year}-${segment.term} ${scene.scene} 学期首场景用了 walk`);
      if (sceneIndex > 0 && link === 'timeskip') problems.push(`${segment.year}-${segment.term} ${scene.scene} 非首场景用了 timeskip`);
      if (sceneIndex > 0 && link === 'walk' && scene.transitionLength !== undefined
        && (scene.transitionLength < 300 || scene.transitionLength > 600)) {
        problems.push(`${segment.year}-${segment.term} ${scene.scene} 过渡带 ${scene.transitionLength} 超出 300～600`);
      }
    }
  }
  assert(problems.length === 0, `衔接逐对检查：${problems.join('；')}`);
  assert(sceneLink(full, 1, 1) === 'train', '大一上冬季回家仍走火车过场');
  assert(sceneLink(full, 15, 0) === 'train', '毕业夜站台段由火车过场进入');
}

console.log('\n=== 名场面 ===');
{
  const full = timeline as unknown as TimelineData;
  const groups = vistaGroups(full);
  assert(groups.length === 6, `名场面数量 ${groups.length} 为 6`);
  assert(
    groups.every((group) => group.entries.every((entry) => entry.scene.fixed.length === 0 && entry.scene.slots === 0)),
    '名场面条目不带固定事件与随机空位',
  );
  assert(
    groups.every((group) => group.entries.every((entry) => entry.scene.speed === VISTA_SPEED)),
    `名场面速度统一为 ${VISTA_SPEED} 倍`,
  );
  assert(
    groups.find((group) => group.id === 'graduation_night')?.entries.length === 2,
    '毕业夜由礼堂外与站台两段组成',
  );
  assert(findSceneEntry(full, 0, 'school_gate')?.vista === undefined, '按场景 id 查找优先取非名场面条目');
}

if (failures === 0) {
  console.log('\n🎉 时间轴与调度测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
