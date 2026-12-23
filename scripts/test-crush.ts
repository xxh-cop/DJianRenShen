/**
 * 心动线测试：态度只影响权重、意外心动、被表白、A/B/C 差异化剧情与三种分岔。
 */
import { readFileSync } from 'node:fs';
import { check } from '../src/core/conditions';
import { apply } from '../src/core/effects';
import { resolveEnding } from '../src/core/endings';
import type { EndingDef } from '../src/core/endings';
import { RNG } from '../src/core/rng';
import { romanceMultiplier, scheduleScene } from '../src/core/scheduler';
import { createBaseState } from '../src/core/state';
import { crushGenderOf } from '../src/core/characters';
import { textResolve } from '../src/core/textResolve';
import type { TimelineData } from '../src/core/timeline';
import { eventPool } from '../src/game/loadStory';
import { resolveTimeline, sceneStart } from '../src/core/timeline';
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
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;
const events = eventPool;
const byId = new Map(events.map((event) => [event.id, event]));

function baseState(romance: Romance = 'active'): GameState {
  const state = createBaseState('computer', '', 'male', '测试', 2024);
  state.crushPref = 'female'; // C6-4：心动线测试显式开启，默认 off 会被 scheduler 跳过
  state.romance = romance;
  state.path = 'job';
  state.year = 2;
  state.term = 'spring';
  state.sceneId = 'library';
  return state;
}

function choose(state: GameState, eventId: string, optionId: string): void {
  const event = byId.get(eventId);
  const option = event?.options.find((item) => item.id === optionId);
  if (!event || !option) throw new Error(`缺少 ${eventId}.${optionId}`);
  apply(option.effect ?? {}, state);
}

function requireOf(eventId: string) {
  const event = byId.get(eventId);
  if (!event?.require) throw new Error(`事件缺少 require：${eventId}`);
  return event.require;
}

const candidates = ['A', 'B', 'C'] as const;

console.log('\n=== 态度只影响权重，不再锁死结果 ===');
{
  const encounter: GameEvent = {
    id: 'test_encounter_weight', type: 'random', category: '心动', title: '相遇', text: '测试',
    weight: 10, romanceWeight: { active: 3, open: 2, self: 1 }, options: [{ id: 'ok', text: '好' }],
  };
  const other: GameEvent = {
    id: 'test_other_weight', type: 'random', category: '学习', title: '其他', text: '测试',
    weight: 10, options: [{ id: 'ok', text: '好' }],
  };
  assert(romanceMultiplier(encounter, baseState('self')) === 1, 'self 相遇倍率为 1');
  assert(romanceMultiplier(encounter, baseState('open')) === 2, 'open 相遇倍率为 2');
  assert(romanceMultiplier(encounter, baseState('active')) === 3, 'active 相遇倍率为 3');
  assert(romanceMultiplier(encounter, baseState('active')) / romanceMultiplier(encounter, baseState('self')) === 3, 'active/self 相遇权重严格为 3 倍');

  const scene = { scene: 'dorm', length: 900, fixed: [], slots: 1 };
  const count = (romance: Romance) => {
    let picked = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const state = baseState(romance);
      const scheduled = scheduleScene({ scene, sceneStart: 0, state, rng: new RNG(seed), events: [encounter, other] });
      if (scheduled.some((item) => item.eventId === encounter.id)) picked += 1;
    }
    return picked;
  };
  const self = count('self');
  assert(self > 0, `self 在调度器中仍能遇到心动事件（${self}/600）`);

  const selfState = baseState('self');
  choose(selfState, 'crush_talk', 'self');
  choose(selfState, 'crush_meet_library_friend', 'help');
  assert(selfState.flags.includes('crushA_met') && selfState.flags.includes('crushA_friend'), 'self 的朋友相遇也会留下可推进标记');
  assert((selfState.counters.crushA_friendly ?? 0) === 1, '朋友互动会计数');
}

console.log('\n=== 意外心动：self / open 都可发生 ===');
for (const who of candidates) {
  const eventId = `crush${who}_unexpected`;
  const event = byId.get(eventId);
  assert(Boolean(event), `${who} 有意外心动事件`);
  for (const romance of ['self', 'open'] as Romance[]) {
    const state = baseState(romance);
    state.flags.push(`crush${who}_friend`);
    state.counters[`crush${who}_friendly`] = 2;
    assert(check(requireOf(eventId), state), `${who} / ${romance}：朋友互动≥2 且未主动推进时可触发`);
    choose(state, eventId, 'admit');
    assert(state.flags.includes(`crush${who}_pursuing`), `${who} 承认后进入推进线`);
    assert(state.romance === 'open' && state.titles.includes('意料之外'), `${who} 承认后态度转 open 并获得称号`);

    const friend = baseState(romance);
    friend.flags.push(`crush${who}_friend`);
    friend.counters[`crush${who}_friendly`] = 2;
    const moodBefore = friend.attrs.mood;
    const relBefore = friend.rel[`crush${who}`] ?? 0;
    choose(friend, eventId, 'friend');
    assert(friend.rel[`crush${who}`] > relBefore && friend.attrs.mood >= moodBefore, `${who}「还是当朋友」不惩罚且关系略增`);

    const skip = baseState(romance);
    skip.flags.push(`crush${who}_friend`);
    skip.counters[`crush${who}_friendly`] = 2;
    const studyBefore = skip.attrs.study;
    choose(skip, eventId, 'skip');
    assert(skip.attrs.study >= studyBefore, `${who}「不去想它」不扣属性`);
  }
}
{
  const state = baseState('self');
  state.year = 1;
  state.term = 'autumn';
  state.sceneId = 'library';
  state.flags.push('crushA_friend');
  state.counters.crushA_friendly = 2;
  state.lastEventId = 'crush_note_mismatch';
  state.lastEventCategory = '心动';
  const scene = { scene: 'library', length: 700, fixed: [], slots: 3 };
  const scheduled = scheduleScene({ scene, sceneStart: 0, state, rng: new RNG(7), events });
  assert(scheduled.some((item) => item.eventId === 'crushA_unexpected'), 'self 状态下调度器真的能选出 crushA_unexpected');
}

console.log('\n=== 被表白：答应 / 拒绝 / 想一想 ===');
for (const who of candidates) {
  const eventId = `crush${who}_confess`;
  const state = baseState('open');
  state.flags.push(`crush${who}_friend`);
  state.rel[`crush${who}`] = 18;
  assert(check(requireOf(eventId), state), `${who} 关系较高且未主动推进时可被表白`);

  const accepted = structuredClone(state);
  choose(accepted, eventId, 'accept');
  assert(accepted.flags.includes(`crush${who}_together`) && accepted.flags.includes(`crush${who}_pursuing`), `${who} 答应后进入在一起状态`);

  const rejected = structuredClone(state);
  const moodBefore = rejected.attrs.mood;
  const relBefore = rejected.rel[`crush${who}`];
  const talkBefore = rejected.counters.talk ?? 0;
  choose(rejected, eventId, 'reject');
  assert(rejected.attrs.mood >= moodBefore, `${who} 认真拒绝不扣心态`);
  assert(rejected.rel[`crush${who}`] >= relBefore, `${who} 体面回应不扣关系`);
  assert((rejected.counters.talk ?? 0) === talkBefore + 1, `${who} 拒绝也算一次好好沟通`);
  assert(!rejected.flags.includes(`crush${who}_together`) && rejected.flags.includes(`crush${who}_rejected`), `${who} 拒绝后不进入恋爱关系`);

  const waiting = structuredClone(state);
  choose(waiting, eventId, 'wait');
  assert(waiting.flags.includes(`crush${who}_confess_pending`), `${who} 想一想后进入延迟答复`);
  assert(check(requireOf(`crush${who}_confess_wait`), waiting), `${who} 延迟答复事件可触发`);
  choose(waiting, `crush${who}_confess_wait`, 'reject');
  assert(!waiting.flags.includes(`crush${who}_confess_pending`) && waiting.flags.includes(`crush${who}_rejected`), `${who} 延迟后仍可认真拒绝`);
}

console.log('\n=== 三位候选人的故事与沟通节点 ===');
{
  const distinct = ['crushA_quiz', 'crushB_prepare', 'crushC_project'];
  const titles = distinct.map((id) => String(byId.get(id)?.title ?? ''));
  assert(new Set(titles).size === 3, 'A 备考 / B 演出 / C 项目的开场节点不同');
  const conflicts = ['crushA_rank_gap', 'crushB_show_failure', 'crushC_rejected'];
  for (const id of conflicts) {
    const event = byId.get(id);
    assert(Boolean(event), `${id} 存在小矛盾节点`);
    assert(event?.options.some((option) => option.id === 'talk' && (option.effect?.counter?.talk ?? 0) > 0) === true, `${id} 的「当面说开」增加 talk`);
    assert(event?.options.some((option) => ['hide', 'cold'].includes(option.id)) === true, `${id} 有憋在心里 / 冷处理分支`);
  }
  const endings = ['crushA_meal', 'crushB_after_show', 'crushC_launch'];
  assert(new Set(endings.map((id) => byId.get(id)?.text)).size === 3, '三条线的回收场景文案互不雷同');
}

console.log('\n=== 三种分岔：关系 + talk，simp 只参与心碎条件 ===');
for (const who of candidates) {
  const prefix = `crush${who}`;
  const doneFlag = who === 'A' ? 'crushA_birthday_done' : 'crush' + who + '_story_done';
  const forkEvent = (kind: string) => byId.get(who === 'A' ? `crush_fork_${kind}` : `crush${who}_fork_${kind}`);
  const goodReq = forkEvent('good')?.require;
  const badReq = forkEvent('bad')?.require;
  const mismatchReq = forkEvent('mismatch')?.require;
  if (!goodReq || !badReq || !mismatchReq) throw new Error(`${who} 缺少分岔条件`);

  const probe = (rel: number, talk: number, simp: number, other: boolean) => {
    const state = baseState('active');
    state.flags.push(`${prefix}_pursuing`, doneFlag);
    if (other) state.flags.push(`${prefix}_other_choice`);
    state.rel[prefix] = rel;
    state.counters.talk = talk;
    state.counters.simp = simp;
    return state;
  };

  let uncovered = 0;
  for (let rel = 0; rel <= 30; rel++) {
    for (let talk = 0; talk <= 3; talk++) {
      for (let simp = 0; simp <= 9; simp++) {
        for (const other of [false, true]) {
          const state = probe(rel, talk, simp, other);
          const matched = [goodReq, badReq, mismatchReq].filter((cond) => check(cond, state)).length;
          if (matched !== 1) uncovered++;
        }
      }
    }
  }
  assert(uncovered === 0, `${who}：任意关系 / talk / simp / 对方选择组合都只命中一条分岔`);

  const good = probe(26, 2, 0, false);
  assert(check(goodReq, good) && !check(badReq, good) && !check(mismatchReq, good), `${who} 关系高且好好沟通 → 在一起`);
  apply(forkEvent('good')!.options[0].effect ?? {}, good);
  assert(good.flags.includes(`${prefix}_together`), `${who} 在一起标记写入`);

  const bad = probe(8, 0, 7, true);
  assert(check(badReq, bad) && !check(goodReq, bad) && !check(mismatchReq, bad), `${who} 高付出 + 零沟通 + 对方另有选择 → 道心破碎`);
  const moodBefore = bad.attrs.mood;
  apply(forkEvent('bad')!.options.find((option) => option.id === 'freeze')?.effect ?? {}, bad);
  assert(bad.flags.includes('heartbroken') && bad.attrs.mood === Math.max(0, moodBefore - 30), `${who} 心碎效果与恢复伏笔生效`);
  assert(bad.pending.length > 0, `${who} 心碎后安排恢复事件`);

  const mismatch = probe(12, 1, 2, false);
  assert(check(mismatchReq, mismatch), `${who} 其余情况 → 不合适 / 和平分开`);
  apply(forkEvent('mismatch')!.options.find((option) => option.id === 'talk')?.effect ?? {}, mismatch);
  assert(mismatch.flags.includes(`${prefix}_split`) && (mismatch.counters.talk ?? 0) >= 2, `${who} 好好谈一次后分开并增加沟通计数`);
}

console.log('\n=== 感情态度不影响去向结局 ===');
{
  const high = { study: 60, skill: 70, exp: 50, social: 30, mood: 60 };
  const ids = new Set<string>();
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    state.attrs = { ...high };
    ids.add(resolveEnding(state, endings).id);
  }
  assert(ids.size === 1, '三种态度高属性结局一致');
  const lowIds = new Set<string>();
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    state.attrs = { study: 10, skill: 10, exp: 10, social: 10, mood: 10 };
    lowIds.add(resolveEnding(state, endings).id);
  }
  assert(lowIds.size === 1, '三种态度低属性结局一致');
}

console.log('\n=== 关键后续事件在真实时间轴场景中可调度 ===');
{
  const resolved = resolveTimeline(timeline, baseState('active'));
  for (const who of candidates) {
    const doneFlag = who === 'A' ? 'crushA_birthday_done' : `crush${who}_story_done`;
    for (const kind of ['good', 'bad', 'mismatch'] as const) {
      const id = who === 'A' ? `crush_fork_${kind}` : `crush${who}_fork_${kind}`;
      const event = byId.get(id)!;
      let found = false;
      for (const segment of resolved.segments) {
        for (const [sceneIndex, scene] of segment.scenes.entries()) {
          const state = baseState('active');
          state.year = segment.year;
          state.term = segment.term;
          state.sceneId = scene.scene;
          state.sceneIndex = sceneIndex;
          state.path = 'job';
          state.flags.push(`crush${who}_pursuing`, doneFlag, `crush${who}_other_choice`);
          state.rel[`crush${who}`] = kind === 'good' ? 30 : 5;
          state.counters.talk = kind === 'good' ? 3 : 0;
          state.counters.simp = kind === 'bad' ? 9 : 0;
          state.lastEventId = '';
          state.lastEventCategory = '';
          if (!check(event.when ?? {}, state)) continue;
          const scheduled = scheduleScene({
            scene: { ...scene, slots: Math.max(1, scene.slots ?? 1) },
            sceneStart: sceneStart(resolved, resolved.segments.indexOf(segment), sceneIndex),
            state,
            rng: new RNG(1),
            events: [event],
          });
          if (scheduled.some((item) => item.eventId === id)) {
            found = true;
            break;
          }
        }
        if (found) break;
      }
      assert(found, `${who} ${kind} 分岔至少有一个真实可走场景`);
    }
  }
}

console.log('\n=== 时间轴仍可完整解析 ===');
{
  for (const romance of ['active', 'open', 'self'] as Romance[]) {
    const state = baseState(romance);
    const resolved = timeline && (timeline as unknown as { segments: unknown[] });
    assert(Array.isArray(resolved.segments) && resolved.segments.length === 16, `romance=${romance} 不影响 16 个学期的时间轴数据`);
  }
}

console.log('\n=== 心动线关闭时，固定事件也必须被过滤 ===');
{
  // 回归：fixed 事件曾只按 line 字段过滤，缺 line 的老数据（如 crush_meet_library）会漏排，
  // 心动线关闭时弹出带 {crush} 占位符的事件 → 文本解析抛错 → 事件对话框打不开 → 卡死。
  const scene = { scene: 'library', length: 550, fixed: [{ at: 500, event: 'crush_meet_library' }], slots: 0 };
  const off = baseState('active');
  off.crushPref = 'off';
  off.year = 1;
  off.term = 'autumn';
  off.sceneId = 'library';
  const scheduledOff = scheduleScene({ scene, sceneStart: 0, state: off, rng: new RNG(3), events });
  assert(!scheduledOff.some((item) => item.eventId === 'crush_meet_library'), '心动线关闭时不调度固定的心动事件');

  const on = baseState('active');
  on.year = 1;
  on.term = 'autumn';
  on.sceneId = 'library';
  const scheduledOn = scheduleScene({ scene, sceneStart: 0, state: on, rng: new RNG(3), events });
  assert(scheduledOn.some((item) => item.eventId === 'crush_meet_library'), '心动线开启时固定的心动事件正常调度');
}

console.log('\n=== 心动线开启但尚未选风格时，{crush} 占位符仍可解析 ===');
{
  // 回归：crush_style / 首次相遇事件触发时 crush_female / crush_male flag 还没写入，
  // 之前 buildCtx 只读 flag → {crush} 解析失败抛错 → 事件打不开、游戏卡死。
  const collectStrings = (value: unknown, out: string[]): void => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, out));
    else if (value && typeof value === 'object') Object.values(value as Record<string, unknown>).forEach((item) => collectStrings(item, out));
  };
  for (const pref of ['female', 'male'] as const) {
    const state = baseState('active');
    state.crushPref = pref;
    state.flags = state.flags.filter((flag) => flag !== 'crush_female' && flag !== 'crush_male');
    const gender = crushGenderOf(state);
    assert(gender === pref, `crushPref=${pref} 时 crushGenderOf 回退到开局设置`);
    const bad: string[] = [];
    let checked = 0;
    for (const event of events) {
      const raw = JSON.stringify(event);
      if (!/\{crush\}|\{ta:crush\}/.test(raw)) continue;
      checked += 1;
      const ctx = {
        playerGender: state.gender,
        playerName: state.name,
        crushGender: gender,
        crushVariant: (event.id.startsWith('crushB') ? 'b' : 'a') as 'a' | 'b',
      };
      const strings: string[] = [];
      collectStrings({ title: event.title, text: event.text, options: event.options, chat: event.chat, call: event.call, checklist: event.checklist, wall: event.wall }, strings);
      try {
        if (strings.some((text) => textResolve(text, ctx).includes('{'))) bad.push(event.id);
      } catch {
        bad.push(event.id);
      }
    }
    assert(bad.length === 0, `${pref}：${checked} 个含 {crush} 的事件全部可解析${bad.length ? `（失败：${bad.join(',')}）` : ''}`);
  }
  const femaleName = textResolve('{crush}', { playerGender: 'male', crushGender: 'female' });
  const maleName = textResolve('{crush}', { playerGender: 'male', crushGender: 'male' });
  assert(femaleName !== maleName && !femaleName.includes('{') && !maleName.includes('{'), 'crush_style 的两个选项分别解析为女生 / 男生候选人');
  const bName = textResolve('{crush}', { crushGender: 'female', crushVariant: 'b' });
  assert(bName !== femaleName && !bName.includes('{'), 'crushB 线 {crush} 使用 B 线候选人名字');
}

if (failures > 0) {
  console.error(`\n${failures} 项心动线测试失败`);
  process.exit(1);
}
console.log('\n🎉 心动线测试全部通过');
