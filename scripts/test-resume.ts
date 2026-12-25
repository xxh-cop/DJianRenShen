/**
 * 简历生成与 HR 过筛测试：纯 core，不依赖 Phaser / DOM。
 */
import { readFileSync } from 'node:fs';
import { apply } from '../src/core/effects';
import { hrSixResult, simulateMinigame } from '../src/core/minigames';
import {
  buildOwnResume,
  hasInternship,
  isResumePassed,
  resumeScore,
} from '../src/core/resume';
import type { ResumeData } from '../src/core/resume';
import { RNG } from '../src/core/rng';
import { createBaseState } from '../src/core/state';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

let failed = 0;

function check(name: string, condition: boolean): void {
  if (condition) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.error(`✗ ${name}`);
  }
}

const resumes = load<ResumeData>('../src/data/resumes.json');

// 四份虚构简历的结论与解析
check('虚构简历 4 份', resumes.fictional.length === 4);
check(
  '每份虚构简历都有通过 / 淘汰结论',
  resumes.fictional.every((resume) => resume.verdict === 'pass' || resume.verdict === 'reject'),
);
check(
  '每份虚构简历都有可用的解析',
  resumes.fictional.every((resume) => [...resume.analysis].length >= 20),
);

function strongState() {
  const state = createBaseState('computer', '', 'male', '林川', 42);
  state.year = 3;
  state.term = 'spring';
  state.path = 'job';
  Object.assign(state.attrs, { study: 75, skill: 75, exp: 70, social: 60, mood: 60 });
  state.flags.push('internship_done', 'project_done', 'joined_club', 'club_leader', 'opt_comp_team_taken');
  state.seenEvents.push('first_internship', 'cet_exam', 'campus_group_project');
  return state;
}

function weakState() {
  const state = createBaseState('art', '', 'female', '小满', 7);
  state.year = 3;
  state.term = 'spring';
  Object.assign(state.attrs, { study: 22, skill: 20, exp: 18, social: 25, mood: 30 });
  return state;
}

const strongResume = buildOwnResume(strongState(), resumes);
const weakResume = buildOwnResume(weakState(), resumes);

check('经历丰富的简历有多段内容', strongResume.entryCount >= 4);
check('经历丰富的简历过筛', strongResume.passed);
check('经历丰富时给出的是通过建议', strongResume.advice === resumes.own.advice.pass);
check('经历很少的简历是空白', weakResume.empty && weakResume.entryCount === 0);
check('空白简历不过筛', !weakResume.passed);
check('空白简历给出补实习建议', weakResume.advice === resumes.own.advice.noInternship);
check(
  '不同玩法生成的简历明显不同',
  strongResume.entryCount !== weakResume.entryCount &&
    strongResume.sections.length !== weakResume.sections.length,
);
check(
  '空白简历会展示空白提示',
  weakResume.emptyHint === resumes.own.emptyHint && weakResume.emptyHint.length > 0,
);

// 学历 / 专业会出现在抬头里
const csResume = buildOwnResume(strongState(), resumes);
check('简历抬头包含专业名', csResume.headline.includes('计算机科学与技术'));
check('简历有教育背景', csResume.education.includes('江州大学'));

// 实习只在就业 / 自由方向算数
const studyState = strongState();
studyState.path = 'study';
check('考研方向不把实习写进简历', !hasInternship(studyState));
check(
  '考研方向的简历没有实习条目',
  !buildOwnResume(studyState, resumes).sections.some((section) => section.title === '实习经历'),
);

// 六级证书需要真的考过
const noCet = strongState();
noCet.seenEvents = noCet.seenEvents.filter((id) => id !== 'cet_exam');
check(
  '没考六级就没有证书条目',
  !buildOwnResume(noCet, resumes).sections.some((section) => section.title === '技能证书'),
);

// 过筛规则来自数据：改阈值就能改变结论
const strictRule = { ...resumes.own.rule, threshold: 999 };
check('提高门槛后强简历也不过筛', !isResumePassed(strongState(), strictRule));
const weakRule = { ...resumes.own.rule, threshold: 1, minExp: 0 };
check('降低门槛后弱简历也能过筛', isResumePassed(weakState(), weakRule));
check(
  '加权分按数据里的权重计算',
  resumeScore(strongState(), resumes.own.rule) >= resumes.own.rule.threshold,
);

// 过筛 / 未过筛的效果
const passResult = hrSixResult(strongState(), resumes);
check('HR 通过结果写入面试标记', passResult.outcome === 'pass');
const passState = strongState();
const passChanges = apply(passResult.effect, passState);
check(
  '过筛获得经历加成',
  passChanges.some((change) => change.key === 'exp' && (change.delta ?? 0) > 0),
);
check('过筛设置 hr_interview', passState.flags.includes('hr_interview'));

const failState = weakState();
const failResult = hrSixResult(weakState(), resumes);
apply(failResult.effect, failState);
check('未过筛设置 resume_rejected', failState.flags.includes('resume_rejected'));

// 模拟脚本可以直接复用 HR 判定
const simulated = simulateMinigame('hr_six', weakState(), new RNG(1), resumes);
check('模拟复用同一套简历判定', simulated.outcome === 'fail' && simulated.id === 'hr_six');

console.log(failed === 0 ? '\n全部简历测试通过' : `\n${failed} 个简历测试失败`);
if (failed > 0) process.exit(1);
