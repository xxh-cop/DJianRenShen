/**
 * 开局签与结局判定测试：npm run test:ending
 */
import { readFileSync } from 'node:fs';
import { resolveEnding } from '../src/core/endings';
import type { EndingDef } from '../src/core/endings';
import { drawTrait, createSetupState } from '../src/core/setup';
import type { MajorDef, TraitDef } from '../src/core/setup';
import { createBaseState } from '../src/core/state';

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

const majors = load<{ majors: MajorDef[] }>('../src/data/majors.json').majors;
const traits = load<{ traits: TraitDef[] }>('../src/data/traits.json').traits;
const endings = load<{ endings: EndingDef[] }>('../src/data/endings.json').endings;

console.log('\n=== 开局签 ===');
{
  const a = drawTrait(traits, 12345);
  const b = drawTrait(traits, 12345);
  assert(a.id === b.id, '同一种子抽到同一支签');
  assert(traits.length === 6, '共 6 支签');

  const firstgen = traits.find((trait) => trait.id === 'firstgen')!;
  const state = createSetupState({
    major: majors.find((major) => major.id === 'computer')!,
    trait: firstgen,
    gender: 'female',
    name: '测试',
    seed: 1,
  });
  assert(state.flags.includes('first_gen'), '第一代大学生写入专属 flag');
  assert(state.money <= 0, '第一代大学生金钱较少');
  assert(
    state.attrs.study === 25 && state.attrs.skill === 35,
    `专业与签的修正已叠加（学业 ${state.attrs.study}，能力 ${state.attrs.skill}）`,
  );
}

console.log('\n=== 结局判定 ===');
{
  const build = (
    attrs: Partial<Record<'study' | 'skill' | 'exp' | 'social' | 'mood', number>>,
    flags: string[] = [],
  ) => {
    const state = createBaseState('computer', '', '', '', 1);
    Object.assign(state.attrs, attrs);
    state.flags.push(...flags);
    return state;
  };

  assert(
    resolveEnding(
      build({ study: 45, skill: 60, exp: 45 }, ['path_job', 'internship_done', 'interview_B']),
      endings,
    ).id === 'ideal_offer',
    '就业 + 实习 + 面试 B 档以上 → 理想 Offer',
  );
  assert(
    resolveEnding(build({ study: 45, skill: 60, exp: 45 }, ['path_job', 'internship_done']), endings).id !==
      'ideal_offer',
    '没有面试评级时不进理想 Offer',
  );
  assert(
    resolveEnding(build({ study: 45, skill: 60, exp: 45 }, ['path_job', 'autumn_applied']), endings).id ===
      'first_job',
    '就业 + 秋招投递 → 先就业再择业',
  );
  assert(
    resolveEnding(build({ study: 45, skill: 60, exp: 45 }, ['path_job', 'spring_applied']), endings).id ===
      'spring_patch',
    '错过秋招、参加春招 → 春招补录',
  );
  assert(
    resolveEnding(build({ study: 60, skill: 20, exp: 20 }, ['path_study', 'camp', 'baoyan_ready']), endings)
      .id === 'baoyan',
    '深造 + 夏令营 + 预推免 + 学业达标 → 推免上岸',
  );
  assert(
    resolveEnding(
      build({ study: 45, skill: 20, exp: 20 }, ['path_study', 'kaoyan', 'graduate_exam_pass']),
      endings,
    ).id === 'kaoyan_pass',
    '深造 + 考研报名 + 考场达标 → 考研上岸',
  );
  assert(
    resolveEnding(build({ study: 20, skill: 20, exp: 20 }, ['path_study', 'kaoyan']), endings).id ===
      'study_retry',
    '考研报名但考场未达标 → 再战一年',
  );
  assert(
    resolveEnding(build({ study: 20, skill: 20, exp: 20 }, ['path_civil', 'guokao', 'civil_exam_pass']), endings)
      .id === 'civil_pass',
    '考公 + 国考报名 + 笔试达标 → 上岸',
  );
  assert(
    resolveEnding(build({ study: 20, skill: 45, exp: 20 }, ['path_free', 'portfolio', 'studio']), endings)
      .id === 'free_seen',
    '自由 + 作品集 + 工作室邀约 → 作品被看见',
  );
  assert(
    resolveEnding(build({ study: 10, skill: 10, exp: 10, social: 10, mood: 10 }), endings).id ===
      'road_long',
    '没有路线时 → 兜底结局路还长',
  );

  const sorted = [...endings].sort((a, b) => a.priority - b.priority);
  assert(sorted[0].id === 'baoyan', 'priority 最小的结局优先检查');
}

if (failures === 0) {
  console.log('\n🎉 开局签与结局测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
