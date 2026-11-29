/**
 * 剧情数据校验：npm run validate
 * 数据正确时退出码 0，有错误时逐条打印并退出 1。
 */
import { readFileSync } from 'node:fs';
import { createBaseState } from '../src/core/state';
import { resolveTimeline } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { Condition, GameState, LocalizedText } from '../src/core/types';

interface RawOption {
  id: string;
  text: string;
}

interface RawEvent {
  id: string;
  type?: string;
  title?: LocalizedText;
  text?: LocalizedText;
  options?: RawOption[];
  maxOptions?: number;
  when?: Condition;
  require?: Condition;
  trigger?: Condition;
  timeLimit?: number;
  timeoutOption?: string;
  romanceWeight?: Record<string, number>;
}

interface RawScene {
  id: string;
}

interface RawTimelineScene {
  scene: string;
  fixed: { at: number; event: string }[];
  when?: Condition;
}

interface RawSegment {
  year: number;
  term: string;
  scenes: RawTimelineScene[];
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const scenes = load<{ scenes: RawScene[] }>('../src/data/scenes.json').scenes;
const timeline = load<{ segments: RawSegment[] }>('../src/data/timeline.json');
const requiredEvents = load<{ events: RawEvent[] }>('../src/data/events/required.json').events;
const randomEvents = load<{ events: RawEvent[] }>('../src/data/events/test.json').events;
const crushEvents = load<{ events: RawEvent[] }>('../src/data/chains/crush.json').events;
const endings = load<{ endings: { id: string; priority: number; always?: boolean }[] }>(
  '../src/data/endings.json',
).endings;
const majors = load<{ majors: { id: string }[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: { id: string }[] }>('../src/data/traits.json').traits;

const errors: string[] = [];
const sceneIds = new Set(scenes.map((scene) => scene.id));
const eventIds = new Set<string>();
const allEvents = [...requiredEvents, ...randomEvents, ...crushEvents];
const ROMANCES = ['active', 'open', 'self'];
const IDEAL_TYPES = ['progress', 'fun', 'gentle', 'none'];

/** 递归检查条件里的枚举值，避免写错 romance / idealType / path / scene */
function checkCondition(cond: Condition | undefined, eventId: string): void {
  if (!cond || typeof cond !== 'object') return;
  const record = cond as Record<string, unknown>;
  if (Array.isArray(record.all)) record.all.forEach((item) => checkCondition(item as Condition, eventId));
  if (Array.isArray(record.any)) record.any.forEach((item) => checkCondition(item as Condition, eventId));
  if (record.not) checkCondition(record.not as Condition, eventId);

  if (record.romance !== undefined) {
    const list = Array.isArray(record.romance) ? record.romance : [record.romance];
    for (const value of list) {
      if (!ROMANCES.includes(String(value))) {
        errors.push(`事件 ${eventId} 的 romance 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.idealType !== undefined) {
    const list = Array.isArray(record.idealType) ? record.idealType : [record.idealType];
    for (const value of list) {
      if (!IDEAL_TYPES.includes(String(value))) {
        errors.push(`事件 ${eventId} 的 idealType 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.path !== undefined) {
    const list = Array.isArray(record.path) ? record.path : [record.path];
    for (const value of list) {
      if (!['job', 'study', 'civil', 'free'].includes(String(value))) {
        errors.push(`事件 ${eventId} 的 path 条件不合法：${String(value)}`);
      }
    }
  }
  if (record.scene !== undefined) {
    const list = Array.isArray(record.scene) ? record.scene : [record.scene];
    for (const value of list) {
      if (typeof value === 'string' && !sceneIds.has(value)) {
        errors.push(`事件 ${eventId} 引用了不存在的场景：${value}`);
      }
    }
  }
}

function textLength(value: LocalizedText | undefined): { max: number; text: string } {
  if (value === undefined) return { max: 0, text: '' };
  if (typeof value === 'string') return { max: [...value].length, text: value };
  const keys = Object.keys(value);
  const lengths = keys.map((key) => [...value[key]].length);
  return { max: Math.max(0, ...lengths), text: value.default ?? value[keys[0]] ?? '' };
}

if (requiredEvents.length !== 14) {
  errors.push(`必经事件应为 14 个，当前 ${requiredEvents.length} 个`);
}

for (const event of allEvents) {
  if (eventIds.has(event.id)) {
    errors.push(`事件 id 重复：${event.id}`);
  }
  eventIds.add(event.id);

  if (event.type !== undefined && !['fixed', 'random', 'chain'].includes(event.type)) {
    errors.push(`事件 ${event.id} 的 type 不合法：${event.type}`);
  }
  checkCondition(event.when, event.id);
  checkCondition(event.require, event.id);
  checkCondition(event.trigger, event.id);

  const options = event.options ?? [];
  if (options.length === 0) {
    errors.push(`事件 ${event.id} 没有选项`);
  }
  const limit = event.maxOptions ?? 3;
  if (limit > 4) {
    errors.push(`事件 ${event.id} 的 maxOptions 超过 4（${limit}）`);
  }
  if (options.length > limit) {
    errors.push(`事件 ${event.id} 选项超过 ${limit} 个（${options.length}）`);
  }

  const optionIds = new Set<string>();
  for (const option of options) {
    if (optionIds.has(option.id)) {
      errors.push(`事件 ${event.id} 选项 id 重复：${option.id}`);
    }
    optionIds.add(option.id);
    if ([...option.text].length > 12) {
      errors.push(`事件 ${event.id} 选项「${option.text}」超过 12 字`);
    }
  }

  if (event.timeLimit !== undefined) {
    if (!(event.timeLimit > 0)) {
      errors.push(`事件 ${event.id} 的 timeLimit 必须大于 0`);
    }
    if (!event.timeoutOption) {
      errors.push(`事件 ${event.id} 有 timeLimit 但缺少 timeoutOption`);
    } else if (!optionIds.has(event.timeoutOption)) {
      errors.push(`事件 ${event.id} 的 timeoutOption 不是选项：${event.timeoutOption}`);
    }
  } else if (event.timeoutOption !== undefined) {
    errors.push(`事件 ${event.id} 有 timeoutOption 但缺少 timeLimit`);
  }

  if (event.romanceWeight) {
    for (const [key, value] of Object.entries(event.romanceWeight)) {
      if (!ROMANCES.includes(key)) {
        errors.push(`事件 ${event.id} 的 romanceWeight 键不合法：${key}`);
      }
      if (typeof value !== 'number' || value < 0) {
        errors.push(`事件 ${event.id} 的 romanceWeight.${key} 必须是非负数`);
      }
    }
  }

  const body = textLength(event.text);
  if (body.max > 60) {
    errors.push(`事件 ${event.id} 正文最多 ${body.max} 字，超过 60 字`);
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
    const pathCondition = (scene.when as { path?: string | string[] } | undefined)?.path;
    if (pathCondition !== undefined) {
      const list = Array.isArray(pathCondition) ? pathCondition : [pathCondition];
      for (const path of list) {
        if (!['job', 'study', 'civil', 'free'].includes(path)) {
          errors.push(`场景 ${scene.scene} 的 path 条件不合法：${path}`);
        }
      }
    }
  }
}

// 四个学年 × 四个学期，且每条方向都能解析出可走的场景
const expectedTerms = ['autumn', 'winter', 'spring', 'summer'];
for (let year = 1; year <= 4; year++) {
  const terms = timeline.segments.filter((segment) => segment.year === year).map((segment) => segment.term);
  for (const term of expectedTerms) {
    if (!terms.includes(term)) {
      errors.push(`第 ${year} 学年缺少学期：${term}`);
    }
  }
}

const baseState = createBaseState('computer', '', 'male', '校验', 1);
for (const path of ['job', 'study', 'civil', 'free'] as const) {
  const state: GameState = { ...baseState, path, attrs: { ...baseState.attrs } };
  const resolved = resolveTimeline(timeline as unknown as TimelineData, state);
  const count = resolved.segments.reduce((sum, segment) => sum + segment.scenes.length, 0);
  if (count === 0) {
    errors.push(`path=${path} 时没有可走场景`);
  }
}

// 每个学期至少有一个场景，且固定事件的 at 不超出场景长度
for (const segment of timeline.segments) {
  if (segment.scenes.length === 0) {
    errors.push(`第 ${segment.year} 学年 ${segment.term} 没有场景`);
  }
  for (const scene of segment.scenes) {
    const length = (scene as unknown as { length?: number }).length ?? 0;
    for (const fixed of scene.fixed) {
      if (fixed.at >= length) {
        errors.push(`场景 ${scene.scene} 的固定事件 ${fixed.event} 超出场景长度`);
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
    `✅ 数据校验通过：${requiredEvents.length} 个必经事件、${randomEvents.length} 个随机事件、` +
      `${crushEvents.length} 个心动 / 单身事件、${scenes.length} 个场景、${timeline.segments.length} 个学期、` +
      `${endings.length} 个结局`,
  );
  process.exit(0);
}

console.error(`❌ 发现 ${errors.length} 个错误：`);
for (const error of errors) {
  console.error(`  - ${error}`);
}
process.exit(1);
