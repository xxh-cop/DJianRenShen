/**
 * T7 迁移脚本 v3：按 story-v2 节拍表重排 timeline_quick.json
 * slots=0，pool=[]——机会由 opportunities.json 自动分配，不触发随机事件。
 * 运行：npx.cmd tsx scripts/t7_rebuild_timeline.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface FixedEvent { at: number; event: string; }
interface SceneWhen { path?: string[]; flag?: string; not?: { flag?: string }; }
interface TimelineScene {
  scene: string; length: number; fixed: FixedEvent[];
  slots?: number; pool?: string[]; when?: SceneWhen;
  link?: string; transitionLength?: number; time?: string;
}
interface TimelineSegment {
  year: number; term: 'autumn' | 'spring' | 'summer' | 'winter';
  speed?: number; season?: string; time?: string; scenes: TimelineScene[];
}

// 只用 required.json 里存在的事件 id（20 个）
const timeline = {
  mode: 'quick',
  segments: [
    // ══ 大一上 ══
    { year: 1, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      { scene: 'train_station', length: 240, time: 'dusk', fixed: [], link: 'train', slots: 0, pool: [] },
      { scene: 'school_gate', length: 280, fixed: [{ at: 140, event: 'report_arrival' }], link: 'walk', slots: 0, pool: [] },
      { scene: 'dorm', length: 380, fixed: [{ at: 160, event: 'meet_roommates' }], link: 'walk', slots: 0, pool: [] },
      { scene: 'playground', length: 360, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'library', length: 420, fixed: [{ at: 300, event: 'first_final' }], link: 'walk', slots: 0, pool: [] },
    ]},
    // ══ 大一下 ══
    { year: 1, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      { scene: 'hometown', length: 280, time: 'dusk', fixed: [{ at: 150, event: 'spring_festival' }], link: 'train', slots: 0, pool: [] },
      { scene: 'teaching_building', length: 420, fixed: [{ at: 240, event: 'cet_exam' }], link: 'walk', slots: 0, pool: [] },
      { scene: 'canteen', length: 300, fixed: [], link: 'walk', slots: 0, pool: [] },
    ]},
    // ══ 大二上 ══
    { year: 2, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      { scene: 'major_building', length: 420, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'canteen', length: 300, fixed: [], link: 'walk', slots: 0, pool: [] },
    ]},
    // ══ 大二下（岔路口） ══
    { year: 2, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      { scene: 'major_building', length: 420, fixed: [{ at: 200, event: 'choose_path' }], link: 'walk', transitionLength: 500, slots: 0, pool: [] },
    ]},
    // ══ 大三上（路线分流） ══
    { year: 3, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      { scene: 'study_room', length: 420, when: { path: ['study'] }, fixed: [{ at: 200, event: 'first_prep_study' }], link: 'timeskip', transitionLength: 300, slots: 0, pool: [] },
      { scene: 'study_room', length: 420, when: { path: ['civil'] }, fixed: [{ at: 200, event: 'first_prep_study' }], link: 'timeskip', transitionLength: 300, slots: 0, pool: [] },
      { scene: 'office', length: 440, when: { path: ['job'] }, fixed: [{ at: 220, event: 'first_internship_job' }], link: 'timeskip', transitionLength: 300, slots: 0, pool: [] },
      { scene: 'shopping_street', length: 440, when: { path: ['free'] }, fixed: [], link: 'timeskip', transitionLength: 300, slots: 0, pool: [] },
    ]},
    // ══ 大三下（招聘会 + 路线机会） ══
    { year: 3, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      { scene: 'job_fair', length: 440, when: { path: ['study', 'job', 'civil', 'free'] }, fixed: [{ at: 220, event: 'summer_internship_fair' }, { at: 320, event: 'hr_six_seconds' }], link: 'timeskip', transitionLength: 300, slots: 0, pool: [] },
      { scene: 'study_room', length: 420, when: { path: ['study'] }, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'study_room', length: 420, when: { path: ['civil'] }, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'office', length: 420, when: { path: ['job'] }, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'shopping_street', length: 420, when: { path: ['free'] }, fixed: [], link: 'walk', slots: 0, pool: [] },
    ]},
    // ══ 大四上（考场 / 面试 / 工作室） ══
    { year: 4, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      { scene: 'exam_hall', length: 560, when: { path: ['study'] }, fixed: [{ at: 280, event: 'graduate_exam' }], link: 'timeskip', slots: 0, pool: [] },
      { scene: 'exam_hall', length: 560, when: { path: ['civil'] }, fixed: [{ at: 280, event: 'civil_exam' }], link: 'timeskip', slots: 0, pool: [] },
      { scene: 'interview_building', length: 560, when: { path: ['job'] }, fixed: [{ at: 200, event: 'autumn_interview' }], link: 'timeskip', slots: 0, pool: [] },
      { scene: 'shopping_street', length: 560, when: { path: ['free'] }, fixed: [], link: 'timeskip', slots: 0, pool: [] },
    ]},
    // ══ 大四下（毕业 + 送别） ══
    { year: 4, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      { scene: 'dorm', length: 360, fixed: [], link: 'walk', slots: 0, pool: [] },
      { scene: 'auditorium', length: 400, fixed: [{ at: 200, event: 'graduation' }], link: 'walk', slots: 0, pool: [] },
      { scene: 'train_station', length: 340, time: 'dusk', fixed: [{ at: 180, event: 'departure' }], link: 'walk', slots: 0, pool: [] },
    ]},
  ],
};

const outPath = resolve(process.cwd(), 'src/data/timeline_quick.json');
writeFileSync(outPath, JSON.stringify(timeline, null, 4) + '\n', 'utf8');

let totalFixed = 0;
for (const seg of timeline.segments) {
  let f = 0;
  const paths = new Set<string>();
  for (const sc of seg.scenes) { f += sc.fixed.length; if (sc.when?.path) for (const p of sc.when.path) paths.add(p); }
  totalFixed += f;
  const p = paths.size > 0 ? `[${[...paths].join(',')}]` : '[all]';
  console.log(`  ${seg.year}-${seg.term.padEnd(7)} scenes=${seg.scenes.length} fixed=${f} paths=${p}`);
}
console.log(`\n共 ${timeline.segments.length} 段 · 固定事件 ${totalFixed}`);
