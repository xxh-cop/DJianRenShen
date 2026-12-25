/**
 * 事件触发时条件替换（准考证）测试：纯 core，不依赖 Phaser / DOM。
 */
import { readFileSync } from 'node:fs';
import { applyPicks, pickableItems, visibleItems } from '../src/core/checklist';
import { resolveAtTrigger } from '../src/core/eventSwap';
import {
  HEADWIND,
  createHeadwindRun,
  createHeadwindSpec,
  headwindSleepyCount,
  headwindStartProgress,
  headwindWind,
} from '../src/core/minigames';
import { RNG } from '../src/core/rng';
import { enrollYearOf, nextDate } from '../src/core/reminders';
import { allOpportunities } from '../src/core/opportunities';
import { recordMiss, stubsOfYear, ticketStubs } from '../src/core/ticket';
import { createBaseState } from '../src/core/state';
import { keyNodes } from '../src/game/loadStory';
import { recordView, seenViews } from '../src/core/views';
import type { GameEvent } from '../src/core/types';

interface RequiredEventsFile {
  events: GameEvent[];
}

const data = JSON.parse(
  readFileSync(new URL('../src/data/events/required.json', import.meta.url), 'utf8'),
) as RequiredEventsFile;
const eventsById = new Map(data.events.map((event) => [event.id, event]));

let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.error(`✗ ${name}`);
  }
}

function freshState(flags: string[] = []) {
  const state = createBaseState('computer', '', 'male', '林川', 1);
  state.flags.push(...flags);
  return state;
}

function trigger(id: string, flags: string[] = []): string {
  const event = eventsById.get(id);
  if (!event) throw new Error(`找不到事件：${id}`);
  return resolveAtTrigger(event, freshState(flags), eventsById).id;
}

check('没报四级 → 触发四级缺考', trigger('cet_exam') === 'cet_missed');
check('报了四级 → 触发四级考前一周', trigger('cet_exam', ['opt_cet4_taken']) === 'cet_exam');
check('没报考研 → 触发考研缺考', trigger('graduate_exam') === 'graduate_missed');
check('没报国考 → 触发国考缺考', trigger('civil_exam') === 'civil_missed');
check('秋招和提前批都没投 → 触发秋招缺考', trigger('autumn_interview') === 'autumn_missed');
check('投了提前批 → 触发秋招面试', trigger('autumn_interview', ['early_batch']) === 'autumn_interview');
check('投了秋招 → 触发秋招面试', trigger('autumn_interview', ['autumn_applied']) === 'autumn_interview');

// ── 限选待办 ──
const finalEvent = eventsById.get('first_final');
if (!finalEvent) throw new Error('找不到事件：first_final');

{
  const state = freshState();
  const studyBefore = state.attrs.study;
  const moodBefore = state.attrs.mood;
  applyPicks(finalEvent, ['errors', 'sleep'], state);
  check(
    '选两件，效果都生效',
    state.flags.includes('final_prep_errors') &&
      state.flags.includes('final_prep_sleep') &&
      state.attrs.study === studyBefore + 1 &&
      state.attrs.mood === moodBefore + 2,
  );
}
{
  const state = freshState();
  applyPicks(finalEvent, ['errors', 'focus', 'sleep'], state);
  check(
    '传 3 个 id，只生效 2 个',
    state.flags.includes('final_prep_errors') &&
      state.flags.includes('final_prep_focus') &&
      !state.flags.includes('final_prep_sleep'),
  );
}
{
  const state = freshState();
  const studyBefore = state.attrs.study;
  applyPicks(finalEvent, ['not-exist', 'errors'], state);
  check(
    '传不存在的 id 会被忽略',
    state.flags.includes('final_prep_errors') && state.attrs.study === studyBefore + 1,
  );
}
{
  const withoutGroup = visibleItems(finalEvent, freshState());
  const withGroup = visibleItems(finalEvent, freshState(['opt_study_group_taken']));
  check('没去过互助小组，看不到那一行', withoutGroup.length === 3 && withoutGroup.every((item) => !item.done));
  check(
    '去过互助小组，看得到互助那一行',
    withGroup.length === 4 && withGroup.some((item) => item.done && item.text.includes('互助')),
  );
  check('done 项不可勾选', pickableItems(finalEvent, freshState(['opt_study_group_taken'])).length === 3);
}

// ── 昨晚的选择影响考场 ──
{
  const base = freshState();
  base.attrs.study = 40;
  base.counters.stayUp = 0;
  const errors = freshState(['final_prep_errors']);
  errors.attrs.study = 40;
  errors.counters.stayUp = 0;
  check('过了错题风力 -3', headwindWind(errors, 'final') === headwindWind(base, 'final') - 3);

  const focus = freshState(['final_prep_focus']);
  focus.attrs.study = 40;
  focus.counters.stayUp = 0;
  const spec = createHeadwindSpec(focus, 'final', new RNG(1));
  check(
    '背了重点起点 +15',
    headwindStartProgress(focus, 'final') === HEADWIND.startProgress + 15 &&
      spec.startProgress === HEADWIND.startProgress + 15 &&
      createHeadwindRun(spec).progress === HEADWIND.startProgress + 15,
  );

  check(
    '选过但没睡多 2 次犯困',
    headwindSleepyCount(errors, 'final') === headwindSleepyCount(base, 'final') + 2,
  );
  const slept = freshState(['final_prep_errors', 'final_prep_sleep']);
  slept.attrs.study = 40;
  slept.counters.stayUp = 0;
  check(
    '选了睡觉不多犯困',
    headwindSleepyCount(slept, 'final') === headwindSleepyCount(base, 'final'),
  );

  const examErrors = freshState(['exam_prep_errors']);
  examErrors.attrs.study = 40;
  examErrors.counters.stayUp = 0;
  check('考场标记同样降低风力', headwindWind(examErrors, 'exam') === headwindWind(base, 'exam') - 3);
}

// ── 关键节点提醒日期 ──
const REMIND_NOW = new Date('2026-12-24T12:00:00');
const nodeById = new Map(keyNodes.map((node) => [node.id, node]));

function remindDate(id: string, grade: 0 | 1 | 2 | 3 | 4): string | null {
  const rule = nodeById.get(id)?.remind;
  if (!rule) return null;
  const next = nextDate(rule, enrollYearOf(grade, REMIND_NOW), REMIND_NOW);
  return next ? `${next.year}.${next.month}` : null;
}

check('准大学生：四级 2027.9', remindDate('c4', 0) === '2027.9');
check('准大学生：考研 2030.10', remindDate('kaoyan', 0) === '2030.10');

check('大三：四级 2027.3', remindDate('c4', 3) === '2027.3');
check('大三：夏令营 2027.5', remindDate('camp', 3) === '2027.5');
check('大三：推免 2027.9', remindDate('baoyan', 3) === '2027.9');
check('大三：考研 2027.10', remindDate('kaoyan', 3) === '2027.10');
check('大三：国考 2027.10', remindDate('gwy', 3) === '2027.10');
check('大三：省考 2027.11', remindDate('shengkao', 3) === '2027.11');
check('大三：实习 2027.3', remindDate('intern_summer', 3) === '2027.3');
check('大三：提前批 2027.7', remindDate('job_early', 3) === '2027.7');
check('大三：秋招 2027.9', remindDate('job_autumn', 3) === '2027.9');
check('大三：春招 2028.3', remindDate('job_spring', 3) === '2028.3');
check('大三：奖学金 2027.9', remindDate('scholarship', 3) === '2027.9');

check('大四：省考 2027.1', remindDate('shengkao', 4) === '2027.1');
check('大四：四级 2027.3', remindDate('c4', 4) === '2027.3');
check('大四：春招 2027.3', remindDate('job_spring', 4) === '2027.3');
check('大四：考研 2027.10', remindDate('kaoyan', 4) === '2027.10');
check('大四：国考 2027.10', remindDate('gwy', 4) === '2027.10');
check('大四：夏令营 null', remindDate('camp', 4) === null);
check('大四：推免 null', remindDate('baoyan', 4) === null);
check('大四：实习 null', remindDate('intern_summer', 4) === null);
check('大四：提前批 null', remindDate('job_early', 4) === null);
check('大四：秋招 null', remindDate('job_autumn', 4) === null);
check('大四：奖学金 null', remindDate('scholarship', 4) === null);

// ── 毕业车票 ──
const opportunityById = new Map(allOpportunities().map((opportunity) => [opportunity.id, opportunity]));

function opportunity(id: string) {
  const found = opportunityById.get(id);
  if (!found) throw new Error(`找不到机会：${id}`);
  return found;
}

{
  const state = freshState();
  const first = recordMiss(opportunity('club_fair'), state);
  const second = recordMiss(opportunity('club_fair'), state);
  check(
    '同一块牌子记两次，只留一道',
    first?.status === 'missed' &&
      second === null &&
      ticketStubs(state).filter((stub) => stub.id === 'club_fair').length === 1,
  );
}
{
  const state = freshState();
  const result = recordMiss(opportunity('cet6'), state);
  const stubs = ticketStubs(state);
  check(
    '前置条件不满足记 locked',
    result?.status === 'locked' &&
      state.flags.includes('opt_cet6_locked') &&
      !state.flags.includes('opt_cet6_missed') &&
      stubs.length === 1 &&
      stubs[0].status === 'locked',
  );
}
{
  const state = freshState(['opt_cet4_taken']);
  const result = recordMiss(opportunity('cet4'), state);
  const stubs = ticketStubs(state);
  check(
    '已经报名的不会变成 missed',
    result === null &&
      !state.flags.includes('opt_cet4_missed') &&
      stubs.length === 1 &&
      stubs[0].status === 'caught',
  );
}
{
  const state = freshState(['opt_pre_recommend_taken']);
  const result = recordMiss(opportunity('kaoyan_signup'), state);
  check(
    '推免成功后，考研报名不记',
    result === null && !state.flags.some((flag) => flag.startsWith('opt_kaoyan_signup_')),
  );
}
{
  const state = freshState(['interview_A']);
  const result = recordMiss(opportunity('spring_recruit'), state);
  check(
    '拿到 offer 后，春招不记',
    result === null && !state.flags.some((flag) => flag.startsWith('opt_spring_recruit_')),
  );
}
{
  const state = freshState();
  const result = recordMiss(opportunity('counseling'), state);
  check(
    '心理中心不记',
    result === null &&
      ticketStubs(state).length === 0 &&
      !state.flags.some((flag) => flag.startsWith('opt_counseling_')),
  );
}
{
  const state = freshState();
  recordMiss(opportunity('cet4'), state);
  recordMiss(opportunity('study_group'), state);
  recordMiss(opportunity('club_fair'), state);
  const ids = ticketStubs(state).map((stub) => stub.id).join(',');
  check('条码顺序等于遇到的顺序', ids === 'cet4,study_group,club_fair');
}
{
  const state = freshState([
    'opt_cet4_taken',
    'opt_cet6_missed',
    'opt_club_fair_locked',
    'opt_study_group_taken',
  ]);
  const all = ticketStubs(state);
  const year1 = stubsOfYear(state, 1);
  const year2 = stubsOfYear(state, 2);
  check(
    '只列这一年的机会，顺序和状态不变',
    year1.map((stub) => `${stub.id}:${stub.status}`).join(',') === 'cet4:caught,club_fair:locked,study_group:caught' &&
      year2.map((stub) => `${stub.id}:${stub.status}`).join(',') === 'cet6:missed' &&
      year1.every((stub) => {
        const matched = all.find((item) => item.id === stub.id);
        return matched?.status === stub.status;
      }),
  );
}
{
  const missing = allOpportunities().filter(
    (opportunityItem) => opportunityItem.id !== 'counseling' && !opportunityItem.missedLater,
  );
  check('除心理中心外，每个机会都有 missedLater', missing.length === 0);
}
{
  const nodeIds = new Set(keyNodes.map((node) => node.id));
  const bad = allOpportunities().filter(
    (opportunityItem) => opportunityItem.nodeId && !nodeIds.has(opportunityItem.nodeId),
  );
  check('nodeId 都能在 keyNodes.json 里找到', bad.length === 0);
}

// ── 路上的风景 ──
{
  const state = freshState();
  const first = recordView(state, 'fireworks');
  const second = recordView(state, 'fireworks');
  check(
    '风景第一次记下，第二次不重复记',
    first === true && second === false && state.flags.filter((flag) => flag === 'view_fireworks').length === 1,
  );
  check('看过的风景能取回来', seenViews(state).map((view) => view.kind).join(',') === 'fireworks');
}

console.log(failed === 0 ? '\n全部准考证测试通过' : `\n${failed} 个准考证测试失败`);
if (failed > 0) process.exit(1);
