/**
 * M5：序章、便利贴与叙事框架的纯逻辑测试。
 */
import { readFileSync } from 'node:fs';
import { resolveTimeline } from '../src/core/timeline';
import { scheduleScene } from '../src/core/scheduler';
import { RNG } from '../src/core/rng';
import { createBaseState } from '../src/core/state';
import { apply } from '../src/core/effects';
import {
  INTRO_EVENT_ID,
  STICKY_EVENT_ID,
  scheduleStickyRecovery,
  setupOpeningStory,
} from '../src/core/storySetup';
import { eventPool } from '../src/game/loadStory';
import type { TimelineData } from '../src/core/timeline';
import type { GameState } from '../src/core/types';
import { lintText } from './lint-text';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`✓ ${name}`);
  else {
    failures += 1;
    console.error(`✗ ${name}`);
  }
}
function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}
const timeline = load<TimelineData>('../src/data/timeline.json');
const openingDorm = timeline.segments[0].scenes.find((scene) => scene.scene === 'dorm');
if (!openingDorm) throw new Error('大一上缺少宿舍场景');
const byId = new Map(eventPool.map((event) => [event.id, event]));
function fresh(): GameState {
  return createBaseState('computer', '', 'male', '测试', 5);
}
function choose(state: GameState, eventId: string, optionId: string): void {
  const event = byId.get(eventId);
  const option = event?.options.find((item) => item.id === optionId);
  if (!event || !option) throw new Error(`缺少 ${eventId}.${optionId}`);
  apply(option.effect ?? {}, state);
}

check('序章与便利贴事件都已加入事件池', byId.has(INTRO_EVENT_ID) && byId.has(STICKY_EVENT_ID));

{
  const state = fresh();
  setupOpeningStory(state);
  check('新游戏 pending 中包含序章与便利贴', state.pending.some((p) => p.event === INTRO_EVENT_ID) && state.pending.some((p) => p.event === STICKY_EVENT_ID));
  const resolved = resolveTimeline(timeline, state);
  const first = resolved.segments[0].scenes[0];
  state.year = 1;
  state.term = 'autumn';
  state.sceneId = 'train_station';
  const scheduled = scheduleScene({ scene: first, sceneStart: 0, state, rng: new RNG(9), events: eventPool });
  check('第一站调度能取出到期序章', scheduled.some((item) => item.eventId === INTRO_EVENT_ID));
  check('序章标记为可跳过且不改变属性', byId.get(INTRO_EVENT_ID)?.skippable === true && byId.get(INTRO_EVENT_ID)?.frame === 'groupchat');
  check('序章最后回到四年前的站台', byId.get(INTRO_EVENT_ID)?.chat?.some((line) => line.text.includes('四年前，也是在这里')) === true);
  choose(state, INTRO_EVENT_ID, 'look_around');
  check('序章选择写入 intro_seen 且没有属性变化', state.flags.includes('intro_seen') && state.attrs.study === 30);

  const ng = fresh();
  ng.newGamePlus = true;
  setupOpeningStory(ng);
  check('二周目不安排序章', !ng.pending.some((p) => p.event === INTRO_EVENT_ID) && ng.flags.includes('intro_seen'));
  const old = fresh();
  old.flags.push('intro_seen');
  setupOpeningStory(old);
  check('已看过序章的旧存档不重播', !old.pending.some((p) => p.event === INTRO_EVENT_ID));
}

for (const optionId of ['swim', 'music', 'scholarship', 'none'] as const) {
  const state = fresh();
  setupOpeningStory(state);
  state.year = 1;
  state.term = 'autumn';
  state.sceneId = 'dorm';
  const scheduled = scheduleScene({ scene: openingDorm, sceneStart: 0, state, rng: new RNG(9), events: eventPool });
  check(`${optionId}：大一宿舍固定摆位包含便利贴`, scheduled.some((item) => item.eventId === STICKY_EVENT_ID));
  choose(state, STICKY_EVENT_ID, optionId);
  const recovery = scheduleStickyRecovery(state);
  check(`${optionId} 选择写入愿望并生成大四回收`, state.flags.includes(`wish_${optionId}`) && recovery !== null && recovery?.year === 4 && recovery.scene === 'dorm');
  if (optionId !== 'none') {
    const doneEvent = byId.get(`wish_${optionId}_done`);
    check(`${optionId} 有真实完成事件`, Boolean(doneEvent));
    if (doneEvent) {
      const doneOption = doneEvent.options[0];
      apply(doneOption.effect ?? {}, state);
      const doneRecovery = scheduleStickyRecovery(state);
      check(`${optionId} 完成后回收到对应完成文本`, doneRecovery?.event === `sticky_recover_${optionId}`);
    }
  } else {
    check('不写愿望回收到空白便利贴', recovery?.event === 'sticky_recover_none');
  }
  state.year = 4;
  state.term = 'autumn';
  state.sceneId = 'dorm';
  const seniorDorm = timeline.segments.find((segment) => segment.year === 4 && segment.term === 'autumn')?.scenes.find((scene) => scene.scene === 'dorm');
  if (!seniorDorm) throw new Error('大四上缺少宿舍场景');
  if (recovery) state.pending.push(recovery);
  const lateSchedule = scheduleScene({ scene: seniorDorm, sceneStart: 0, state, rng: new RNG(19), events: eventPool });
  check(`${optionId}：大四宿舍真实调度能取出回收事件`, lateSchedule.some((item) => item.eventId === recovery?.event));
}

{
  const state = fresh();
  choose(state, STICKY_EVENT_ID, 'swim');
  const missed = scheduleStickyRecovery(state);
  check('未完成愿望走统一的未完成回收', missed?.event === 'sticky_recover_missed');
  const event = byId.get('sticky_recover_missed')!;
  const before = { ...state.attrs };
  choose(state, event.id, 'keep');
  check('未完成回收没有指责或属性惩罚', state.attrs.mood >= before.mood);
}

const counts = { groupchat: 0, call: 0, checklist: 0, wall: 0 };
for (const event of eventPool) if (event.frame) counts[event.frame] += 1;
for (const frame of Object.keys(counts) as Array<keyof typeof counts>) {
  check(`${frame} 至少 3 个事件`, counts[frame] >= 3);
}
check('无 frame 的旧事件仍可走普通对话框', eventPool.some((event) => !event.frame && event.options.length > 0));

{
  const negative = lintText({
    samples: [
      { file: '__negative__', path: 'long', text: '字'.repeat(31), kind: 'feedback' },
      { file: '__negative__', path: 'banned', text: '这就是青春啊', kind: 'text' },
      { file: '__negative__', path: 'placeholder', text: '{unknown}', kind: 'text' },
    ],
  });
  const messages = negative.issues.map((issue) => issue.message).join('\n');
  check('lint 负例能检出超长反馈', messages.includes('超过 feedback 上限'));
  check('lint 负例能检出禁用词', messages.includes('这就是青春'));
  check('lint 负例能检出未知占位符', messages.includes('未知占位符'));
}

if (failures > 0) {
  console.error(`\n${failures} 项序章 / 便利贴测试失败`);
  process.exit(1);
}
console.log('\n🎉 序章与便利贴测试全部通过');
