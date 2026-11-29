/**
 * 可选心动线测试：npm run test:crush
 * 覆盖三条感情态度、连锁调度、分岔点、单身称号与结局无关性。
 */
import { readFileSync } from 'node:fs';
import { check } from '../src/core/conditions';
import { apply } from '../src/core/effects';
import { resolveEnding } from '../src/core/endings';
import type { EndingDef } from '../src/core/endings';
import { RNG } from '../src/core/rng';
import { scheduleScene } from '../src/core/scheduler';
import { createBaseState } from '../src/core/state';
import { resolveTimeline, totalDistance } from '../src/core/timeline';
import type { TimelineData } from '../src/core/timeline';
import type { GameEvent, GameState, Romance } from '../src/core/types';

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

const timeline = load<TimelineData>('../src/data/timeline.json');
const requiredEvents = load<{ events: GameEvent[] }>('../src/data/events/required.json').events;
const randomEvents = load<{ events: GameEvent[] }>('../src/data/events/test.json').events;
const crushEvents = load<{ events: GameEvent[] }>('../src/data/chains/crush.json').events;
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const events = [...requiredEvents, ...randomEvents, ...crushEvents];
const byId = new Map(events.map((event) => [event.id, event]));

function baseState(romance: Romance = ''): GameState {
  const state = createBaseState('computer', '', 'male', '测试', 2024);
  state.romance = romance;
  // 方向在大二才选；这里预先设为就业，模拟一条完整的大三大四时间轴
  state.path = 'job';
  state.year = 1;
  state.term = 'autumn';
  return state;
}

function choose(state: GameState, eventId: string, optionId: string) {
  const event = byId.get(eventId);
  if (!event) throw new Error(`事件不存在：${eventId}`);
  const option = event.options.find((item) => item.id === optionId);
  if (!option) throw new Error(`选项不存在：${eventId}.${optionId}`);
  return apply(option.effect ?? {}, state);
}

function requireOf(eventId: string) {
  const event = byId.get(eventId);
  if (!event?.require) throw new Error(`事件缺少 require：${eventId}`);
  return event.require;
}

function whenOf(eventId: string) {
  const event = byId.get(eventId);
  if (!event?.when) throw new Error(`事件缺少 when：${eventId}`);
  return event.when;
}

/** 走完相遇与推进节点，返回同一份状态便于检查分岔条件 */
function pursuingPath(kind: 'good' | 'bad' | 'mismatch'): GameState {
  const state = baseState('active');
  choose(state, 'crush_talk', 'active');
  choose(state, 'crush_style', 'female');
  choose(state, 'crush_ideal', 'progress');
  choose(state, 'crush_meet_library', 'talk');

  if (kind === 'good') {
    choose(state, 'crush_note_match', 'chat');
    choose(state, 'crush_ask', 'pursue');
    choose(state, 'crush_milktea', 'together');
    choose(state, 'crush_errand', 'study');
    choose(state, 'crush_birthday', 'handmake');
  } else if (kind === 'bad') {
    choose(state, 'crush_note_match', 'chat');
    choose(state, 'crush_ask', 'pursue');
    choose(state, 'crush_milktea', 'buy');
    choose(state, 'crush_errand', 'help');
    choose(state, 'crush_birthday', 'spend');
  } else {
    choose(state, 'crush_note_mismatch', 'more');
    choose(state, 'crush_ask', 'pursue');
    choose(state, 'crush_milktea', 'ignore');
    choose(state, 'crush_errand', 'decline');
    choose(state, 'crush_birthday', 'message');
  }
  return state;
}

console.log('\n=== 三种感情态度都能走到毕业 ===');
{
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    const resolved = resolveTimeline(timeline, state);
    const lastSegment = resolved.segments[resolved.segments.length - 1];
    const lastScene = lastSegment.scenes[lastSegment.scenes.length - 1];
    assert(lastScene.scene === 'train_station', `romance=${romance} 最后一场是火车站`);
    assert(totalDistance(resolved) > 25000, `romance=${romance} 时间轴完整（${totalDistance(resolved)}px）`);
  }
}

console.log('\n=== 卧谈入口与理想型 ===');
{
  const state = baseState();
  choose(state, 'crush_talk', 'active');
  assert(state.romance === 'active', '选择主动后 romance=active');
  assert(state.flags.includes('crush_enabled'), '卧谈设置 crush_enabled');

  choose(state, 'crush_style', 'male');
  assert(state.flags.includes('crush_male'), '选择小帅后立绘 / 名字标记为小帅');
  choose(state, 'crush_ideal', 'gentle');
  assert(state.idealType === 'gentle', '理想型写入 idealType');

  const selfState = baseState();
  choose(selfState, 'crush_talk', 'self');
  assert(selfState.romance === 'self', '专注自己后 romance=self');
  assert(!selfState.flags.includes('crush_enabled'), 'self 不进入相遇候选');

  const match = byId.get('crush_note_match')!;
  const mismatch = byId.get('crush_note_mismatch')!;
  assert(
    JSON.stringify(match.text) !== JSON.stringify(mismatch.text),
    '理想型一致 / 不一致的提示文字不同',
  );

  const progressState = baseState('active');
  progressState.flags.push('crushA_met');
  progressState.idealType = 'progress';
  assert(check(match.require!, progressState), '理想型一致时命中「心跳」');
  assert(!check(mismatch.require!, progressState), '理想型一致时不出现「差一点」');

  progressState.idealType = 'fun';
  assert(!check(match.require!, progressState), '理想型不一致时不出现「心跳」');
  assert(check(mismatch.require!, progressState), '理想型不一致时出现内心 OS');
}

console.log('\n=== 连锁调度 ===');
{
  const resolved = resolveTimeline(timeline, baseState('active'));
  const autumn = resolved.segments[0];
  const sceneOf = (id: string) => autumn.scenes.find((scene) => scene.scene === id)!;

  const state = baseState('active');
  choose(state, 'crush_talk', 'active');

  state.sceneId = 'playground';
  const playground = scheduleScene({
    scene: sceneOf('playground'),
    sceneStart: 0,
    state,
    rng: new RNG(11),
    events,
  });
  assert(
    playground.some((item) => item.eventId === 'crush_style'),
    '卧谈后下一个有空位的场景出现「喜欢谁」',
  );

  choose(state, 'crush_style', 'female');
  state.sceneId = 'club_center';
  const club = scheduleScene({
    scene: sceneOf('club_center'),
    sceneStart: 0,
    state,
    rng: new RNG(12),
    events,
  });
  assert(club.some((item) => item.eventId === 'crush_ideal'), '回答「喜欢谁」后出现理想型选择');

  choose(state, 'crush_ideal', 'progress');
  state.sceneId = 'library';
  const library = scheduleScene({
    scene: sceneOf('library'),
    sceneStart: 0,
    state,
    rng: new RNG(13),
    events,
  });
  assert(
    library.some((item) => item.eventId === 'crush_meet_library'),
    '理想型确定后图书馆相遇进入候选',
  );

  const selfState = baseState('self');
  choose(selfState, 'crush_talk', 'self');
  selfState.sceneId = 'playground';
  const selfSchedule = scheduleScene({
    scene: sceneOf('playground'),
    sceneStart: 0,
    state: selfState,
    rng: new RNG(14),
    events,
  });
  assert(
    !selfSchedule.some((item) => item.eventId === 'crush_style'),
    'romance=self 时不出现恋爱相遇',
  );

  selfState.sceneId = 'library';
  const selfLibrary = scheduleScene({
    scene: sceneOf('library'),
    sceneStart: 0,
    state: selfState,
    rng: new RNG(15),
    events,
  });
  assert(
    selfLibrary.some((item) => item.eventId === 'crush_meet_library_friend'),
    'romance=self 在图书馆只作为朋友相遇',
  );
  assert(
    !selfLibrary.some((item) => item.eventId === 'crush_meet_library'),
    'romance=self 不会进入恋爱相遇事件',
  );
}

console.log('\n=== romance 影响相遇权重 ===');
{
  const encounter: GameEvent = {
    id: 'test_encounter',
    type: 'chain',
    category: '测试',
    title: '相遇',
    text: '测试',
    weight: 1,
    romanceWeight: { active: 3, open: 1, self: 0 },
    options: [{ id: 'ok', text: '好' }],
  };
  const other: GameEvent = {
    id: 'test_other',
    type: 'chain',
    category: '测试二',
    title: '其他',
    text: '测试',
    weight: 1,
    options: [{ id: 'ok', text: '好' }],
  };
  const scene = { scene: 'dorm', length: 900, fixed: [], slots: 1 };

  const countEncounter = (romance: Romance) => {
    let count = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const state = baseState(romance);
      const scheduled = scheduleScene({ scene, sceneStart: 0, state, rng: new RNG(seed), events: [encounter, other] });
      if (scheduled.some((item) => item.eventId === 'test_encounter')) count += 1;
    }
    return count;
  };

  assert(countEncounter('self') === 0, 'romance=self 时相遇权重为 0，不会被抽到');
  assert(countEncounter('open') > 0, 'romance=open 时相遇事件正常出现');
  assert(countEncounter('active') >= countEncounter('open'), 'romance=active 时相遇权重更高');
}

console.log('\n=== 分岔点三条分支 ===');
{
  const good = pursuingPath('good');
  const bad = pursuingPath('bad');
  const mismatch = pursuingPath('mismatch');

  const goodReq = requireOf('crush_fork_good');
  const badReq = requireOf('crush_fork_bad');
  const mismatchReq = requireOf('crush_fork_mismatch');

  assert(check(goodReq, good) && !check(badReq, good) && !check(mismatchReq, good), '认真经营 → 正式在一起');
  assert(check(badReq, bad) && !check(goodReq, bad) && !check(mismatchReq, bad), '过度讨好 → 道心破碎');
  assert(check(mismatchReq, mismatch) && !check(goodReq, mismatch) && !check(badReq, mismatch), '温度不够 → 发现不合适');

  // 穷举关系值与 simp，确认三条分支互斥且覆盖
  let uncovered = 0;
  for (let rel = 0; rel <= 40; rel++) {
    for (let simp = 0; simp <= 12; simp++) {
      const probe = baseState('active');
      probe.flags.push('crushA_pursuing', 'crushA_birthday_done');
      probe.rel.crushA = rel;
      probe.counters.simp = simp;
      const matched = [goodReq, badReq, mismatchReq].filter((cond) => check(cond, probe)).length;
      if (matched !== 1) uncovered += 1;
    }
  }
  assert(uncovered === 0, '任意 rel / simp 组合都只命中一条分岔分支');

  const moodBefore = good.attrs.mood;
  const studyBefore = good.attrs.study;
  choose(good, 'crush_fork_good', 'together');
  assert(good.flags.includes('crushA_together'), '正式在一起写入 crushA_together');
  assert(good.attrs.mood > moodBefore && good.attrs.study < studyBefore, '在一起后心态上升、学业略降');

  const badMood = bad.attrs.mood;
  const badChanges = choose(bad, 'crush_fork_bad', 'freeze');
  assert(bad.attrs.mood === Math.max(0, badMood - 30), '道心破碎心态 −30');
  assert(bad.flags.includes('heartbroken') && bad.flags.includes('crushA_lost'), '记录 heartbroken / crushA_lost');
  assert(
    bad.pending.some((item) => item.event === 'crush_recover_bbq'),
    '道心破碎后安排恢复事件（烧烤）',
  );
  assert(
    badChanges.some((change) => change.key === 'fx' && change.value === 'heartbreak'),
    '记录 heartbreak 特效，留给阶段 11',
  );

  const mismatchMood = mismatch.attrs.mood;
  choose(mismatch, 'crush_fork_mismatch', 'talk');
  assert(mismatch.attrs.mood >= mismatchMood, '和平分开不扣心态');
  assert(mismatch.flags.includes('crushA_split'), '和平分开写入 crushA_split');
}

console.log('\n=== 恢复与毕业去向 ===');
{
  const state = pursuingPath('bad');
  choose(state, 'crush_fork_bad', 'freeze');
  choose(state, 'crush_recover_bbq', 'eat');
  assert(state.titles.includes('破而后立'), '烧烤恢复后获得称号「破而后立」');
  assert(state.flags.includes('recovered'), '恢复标记写入');

  const couple = pursuingPath('good');
  choose(couple, 'crush_fork_good', 'together');
  const finalEvent = byId.get('crush_final')!;
  assert(check(finalEvent.require!, couple), '在一起后大四出现毕业去向');
  const sameMood = couple.attrs.mood;
  choose(couple, 'crush_final', 'same');
  assert(couple.attrs.mood > sameMood, '选择去同一座城市，心态上升');
}

console.log('\n=== 单身路线称号 ===');
{
  const selfState = baseState('self');
  choose(selfState, 'crush_talk', 'self');
  selfState.year = 4;
  selfState.term = 'spring';
  selfState.sceneId = 'auditorium';
  const solo = byId.get('title_solo')!;
  assert(check(solo.when!, selfState), 'romance=self 毕业时出现「自由的灵魂」');
  choose(selfState, 'title_solo', 'shoot');
  assert(selfState.titles.includes('自由的灵魂'), '获得称号「自由的灵魂」');

  const friendState = baseState('open');
  choose(friendState, 'crush_talk', 'open');
  choose(friendState, 'crush_style', 'female');
  choose(friendState, 'crush_ideal', 'progress');
  choose(friendState, 'crush_meet_library', 'talk');
  choose(friendState, 'crush_ask', 'friend');
  friendState.year = 4;
  friendState.term = 'spring';
  friendState.sceneId = 'auditorium';
  assert(check(byId.get('title_ningque')!.require!, friendState), '一直先做朋友时出现「宁缺毋滥」');
  choose(friendState, 'title_ningque', 'sure');
  assert(friendState.titles.includes('宁缺毋滥'), '获得称号「宁缺毋滥」');
}

console.log('\n=== 错过的人只在 active 且从不行动时出现 ===');
{
  const missed = byId.get('title_missed')!;
  const build = (romance: Romance) => {
    const state = baseState(romance);
    state.year = 4;
    state.term = 'spring';
    state.sceneId = 'auditorium';
    return state;
  };

  const activeIgnore = build('active');
  activeIgnore.flags.push('crushA_ignored', 'crushA_passed');
  assert(check(missed.when!, activeIgnore) && check(missed.require!, activeIgnore), 'active 且始终没行动 → 触发');

  const openIgnore = build('open');
  openIgnore.flags.push('crushA_ignored', 'crushA_passed');
  assert(!check(missed.when!, openIgnore), 'romance=open 不会触发');

  const activeMet = build('active');
  activeMet.flags.push('crushA_met', 'crushA_passed');
  assert(!check(missed.require!, activeMet), '主动认识过的人不会再是「错过」');

  const activePursuing = build('active');
  activePursuing.flags.push('crushA_ignored', 'crushA_passed', 'crushA_pursuing');
  assert(!check(missed.require!, activePursuing), '已经追求过时不触发');

  const activeTogether = build('active');
  activeTogether.flags.push('crushA_ignored', 'crushA_passed', 'crushA_together');
  assert(!check(missed.require!, activeTogether), '已经在一起时不触发');
}

console.log('\n=== 定时相遇 ===');
{
  const meet = byId.get('crush_meet_library')!;
  assert(meet.timeLimit === 5, '图书馆相遇限时 5 秒');
  assert(
    meet.timeoutOption !== undefined && meet.options.some((option) => option.id === meet.timeoutOption),
    '超时选项存在',
  );
}

console.log('\n=== 恋爱与单身不影响去向结局 ===');
{
  const highAttrs = { study: 60, skill: 70, exp: 50, social: 30, mood: 60 };
  const ids = new Set<string>();
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    state.attrs = { ...highAttrs };
    ids.add(resolveEnding(state, endings).id);
  }
  assert(ids.size === 1, '三种感情态度下高属性结局一致');

  const lowIds = new Set<string>();
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    state.attrs = { study: 10, skill: 10, exp: 10, social: 10, mood: 10 };
    lowIds.add(resolveEnding(state, endings).id);
  }
  assert(lowIds.size === 1, '三种感情态度下低属性结局一致');
}

console.log('\n=== 整局模拟：从宿舍卧谈到毕业 ===');
{
  type Route = 'active_good' | 'active_bad' | 'open_friend' | 'self';

  const romanceOf = (route: Route): Romance =>
    route === 'self' ? 'self' : route === 'open_friend' ? 'open' : 'active';

  /** 按路线挑选选项；未特别指定的走第一个选项 */
  const choiceFor = (route: Route, event: GameEvent): string => {
    switch (event.id) {
      case 'crush_talk':
        return route === 'self' ? 'self' : route === 'open_friend' ? 'open' : 'active';
      case 'crush_style':
        return 'female';
      case 'crush_ideal':
        return 'progress';
      case 'crush_meet_library':
        return 'talk';
      case 'crush_meet_library_friend':
        return 'help';
      case 'crush_note_match':
        return 'chat';
      case 'crush_note_mismatch':
        return 'more';
      case 'crush_ask':
        return route === 'open_friend' ? 'friend' : 'pursue';
      case 'crush_milktea':
        return route === 'active_bad' ? 'buy' : 'together';
      case 'crush_errand':
        return route === 'active_bad' ? 'help' : 'study';
      case 'crush_birthday':
        return route === 'active_bad' ? 'spend' : 'handmake';
      case 'crush_fork_good':
        return 'together';
      case 'crush_fork_bad':
        return 'freeze';
      case 'crush_recover_bbq':
        return 'eat';
      case 'crush_recover_cat':
        return 'pet';
      case 'crush_final':
        return 'same';
      case 'solo_relatives':
      case 'solo_roommate':
        return 'fine';
      case 'solo_valentine':
        return 'buy';
      case 'title_solo':
        return 'shoot';
      case 'title_ningque':
        return 'sure';
      case 'choose_path':
        return 'job';
      default:
        return event.options[0].id;
    }
  };

  const simulate = (route: Route) => {
    const state = baseState(romanceOf(route));
    const resolved = resolveTimeline(timeline, state);
    const seen = new Set<string>();
    let seed = 500;

    for (const segment of resolved.segments) {
      for (const scene of segment.scenes) {
        state.year = segment.year;
        state.term = segment.term;
        state.sceneId = scene.scene;
        const scheduled = scheduleScene({
          scene,
          sceneStart: 0,
          state,
          rng: new RNG(seed++),
          events,
        });
        for (const item of scheduled) {
          const event = byId.get(item.eventId);
          if (!event) continue;
          const optionId = choiceFor(route, event);
          const option = event.options.find((candidate) => candidate.id === optionId) ?? event.options[0];
          apply(option.effect ?? {}, state);
          seen.add(event.id);
        }
      }
    }
    return { state, seen };
  };

  const good = simulate('active_good');
  assert(good.seen.has('crush_meet_library'), '主动路线遇到图书馆的 TA');
  assert(good.seen.has('crush_milktea') && good.seen.has('crush_errand') && good.seen.has('crush_birthday'), '主动路线走完奶茶→代劳→生日');
  assert(good.seen.has('crush_fork_good') && good.state.flags.includes('crushA_together'), '主动且用心 → 正式在一起');
  assert(good.seen.has('crush_final'), '在一起后大四谈毕业去向');

  const bad = simulate('active_bad');
  assert(bad.seen.has('crush_fork_bad'), '过度讨好 → 道心破碎');
  assert(bad.seen.has('crush_recover_bbq') && bad.seen.has('crush_recover_cat'), '道心破碎后连续出现恢复事件');
  assert(bad.state.titles.includes('破而后立'), '恢复后拿到「破而后立」');

  const friend = simulate('open_friend');
  assert(friend.seen.has('crush_ask') && friend.state.flags.includes('crushA_friend'), '随缘路线停在朋友');
  assert(friend.seen.has('title_ningque') && friend.state.titles.includes('宁缺毋滥'), '随缘路线毕业拿到「宁缺毋滥」');

  const self = simulate('self');
  assert(self.seen.has('crush_meet_library_friend'), '专注自己也会遇到候选人，但只做朋友');
  assert(self.seen.has('solo_relatives') && self.seen.has('solo_valentine') && self.seen.has('solo_roommate'), '单身压力事件全部出现');
  assert(self.seen.has('title_solo') && self.state.titles.includes('自由的灵魂'), '专注自己毕业拿到「自由的灵魂」');
  assert(!self.seen.has('crush_meet_library') && !self.seen.has('crush_ask'), '专注自己不进入恋爱推进节点');

  for (const route of ['active_good', 'active_bad', 'open_friend', 'self'] as Route[]) {
    const result = route === 'active_good' ? good : route === 'active_bad' ? bad : route === 'open_friend' ? friend : self;
    const ending = resolveEnding(result.state, endings);
    assert(Boolean(ending.id), `${route} 走到毕业并得到结局：${ending.name}`);
  }
}

if (failures === 0) {
  console.log('\n🎉 心动线测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
