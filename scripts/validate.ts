/**
 * 剧情数据校验：npm run validate
 * 数据正确时退出码 0，有错误时逐条打印并退出 1。
 */
import { readFileSync } from 'node:fs';

interface RawEvent {
  id: string;
  options?: { id: string }[];
  when?: { scene?: string | string[] };
  type?: string;
}

interface RawScene {
  id: string;
}

interface RawTimelineScene {
  scene: string;
  fixed: { at: number; event: string }[];
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const scenes = load<{ scenes: RawScene[] }>('../src/data/scenes.json').scenes;
const timeline = load<{ segments: { scenes: RawTimelineScene[] }[] }>('../src/data/timeline.json');
const events = load<{ events: RawEvent[] }>('../src/data/events/test.json').events;
const endings = load<{ endings: { id: string; priority: number; always?: boolean }[] }>(
  '../src/data/endings.json',
).endings;
const majors = load<{ majors: { id: string }[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: { id: string }[] }>('../src/data/traits.json').traits;

const errors: string[] = [];

const sceneIds = new Set(scenes.map((scene) => scene.id));
const eventIds = new Set<string>();

for (const event of events) {
  if (eventIds.has(event.id)) {
    errors.push(`事件 id 重复：${event.id}`);
  }
  eventIds.add(event.id);

  if (!event.options || event.options.length === 0) {
    errors.push(`事件 ${event.id} 没有选项`);
  } else if (event.options.length > 3) {
    errors.push(`事件 ${event.id} 选项超过 3 个（${event.options.length}）`);
  }

  const optionIds = new Set<string>();
  for (const option of event.options ?? []) {
    if (optionIds.has(option.id)) {
      errors.push(`事件 ${event.id} 选项 id 重复：${option.id}`);
    }
    optionIds.add(option.id);
  }

  const whenScenes = event.when?.scene;
  if (whenScenes !== undefined) {
    const list = Array.isArray(whenScenes) ? whenScenes : [whenScenes];
    for (const scene of list) {
      if (!sceneIds.has(scene)) {
        errors.push(`事件 ${event.id} 引用了不存在的场景：${scene}`);
      }
    }
  }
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

for (const list of [majors, traits]) {
  const ids = new Set<string>();
  for (const item of list) {
    if (ids.has(item.id)) {
      errors.push(`设置项 id 重复：${item.id}`);
    }
    ids.add(item.id);
  }
}

if (errors.length === 0) {
  console.log(
    `✅ 数据校验通过：${events.length} 条事件、${scenes.length} 个场景、${endings.length} 个结局、${majors.length} 个专业、${traits.length} 支签`,
  );
  process.exit(0);
}

console.error(`❌ 发现 ${errors.length} 个错误：`);
for (const error of errors) {
  console.error(`  - ${error}`);
}
process.exit(1);
