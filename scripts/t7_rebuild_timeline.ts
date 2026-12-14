/**
 * T7 迁移脚本 v7：精确平衡时长 (均值 ≤250s, P90 ≤280s) 和节奏
 * 时长达标优先；纯行走 gap 尽量过 2.5s+（加上事件对话框 ≈ 过 4s 阅读点间隔）
 *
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

// 精确手工调过的 length / at：每场景纯行走 ≈ 4-6s，事件 at 让前后 gap 均匀
const S = (scene: string, length: number, fixed: FixedEvent[], opts: Partial<TimelineScene> = {}): TimelineScene => ({
  scene, length, fixed, slots: 0, pool: [], ...opts,
});

const timeline = {
  mode: 'quick',
  segments: [
    // ══ 大一上：总长 2430px ≈ 24.3s 纯行走 ══
    { year: 1, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      S('train_station', 480, [], { time: 'dusk', link: 'train' }),                 // 纯走 4.8s
      S('school_gate', 420, [{ at: 210, event: 'report_arrival' }], { link: 'walk' }),      // 2.1s + 2.1s
      S('dorm', 500, [{ at: 250, event: 'meet_roommates' }], { link: 'walk' }),             // 2.5s + 2.5s
      S('playground', 400, [], { link: 'walk' }),                 // 纯走 4.0s
      S('library', 630, [{ at: 315, event: 'first_final' }], { link: 'walk' }),            // 3.2s + 3.1s
    ]},
    // ══ 大一下：总长 1540px ≈ 15.4s ══
    { year: 1, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      S('hometown', 500, [{ at: 240, event: 'spring_festival' }], { time: 'dusk', link: 'train' }),
      S('teaching_building', 560, [{ at: 300, event: 'cet_exam' }], { link: 'walk' }),
      S('canteen', 480, [], { link: 'walk' }),
    ]},
    // ══ 大二上：总长 1040px ≈ 10.4s ══
    { year: 2, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      S('major_building', 560, [], { link: 'walk' }),
      S('canteen', 480, [], { link: 'walk' }),
    ]},
    // ══ 大二下：总长 580px ≈ 5.8s ══
    { year: 2, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      S('major_building', 580, [{ at: 290, event: 'choose_path' }], { link: 'walk', transitionLength: 500 }),
    ]},
    // ══ 大三上（路线分流）：每路线 ≈ 23s 纯行走 ══
    { year: 3, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      S('study_room', 560, [{ at: 280, event: 'first_prep_study' }], { when: { path: ['study'] }, link: 'timeskip', transitionLength: 300 }),
      S('study_room', 560, [{ at: 280, event: 'first_prep_study' }], { when: { path: ['civil'] }, link: 'timeskip', transitionLength: 300 }),
      S('office', 560, [{ at: 280, event: 'first_internship_job' }], { when: { path: ['job'] }, link: 'timeskip', transitionLength: 300 }),
      S('shopping_street', 560, [], { when: { path: ['free'] }, link: 'timeskip', transitionLength: 300 }),
    ]},
    // ══ 大三下（招聘会 + 路线机会）：每路线 ≈ 26s 纯行走 ══
    { year: 3, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      S('job_fair', 620, [{ at: 280, event: 'summer_internship_fair' }, { at: 450, event: 'hr_six_seconds' }], { when: { path: ['study', 'job', 'civil', 'free'] }, link: 'timeskip', transitionLength: 300 }),
      S('study_room', 480, [], { when: { path: ['study'] }, link: 'walk' }),
      S('study_room', 480, [], { when: { path: ['civil'] }, link: 'walk' }),
      S('office', 480, [], { when: { path: ['job'] }, link: 'walk' }),
      S('shopping_street', 480, [], { when: { path: ['free'] }, link: 'walk' }),
    ]},
    // ══ 大四上（考场 / 面试 / 工作室）：每路线 ≈ 24s 纯行走 ══
    { year: 4, term: 'autumn', speed: 1, season: 'autumn', time: 'day', scenes: [
      S('exam_hall', 620, [{ at: 310, event: 'graduate_exam' }], { when: { path: ['study'] }, link: 'timeskip' }),
      S('exam_hall', 620, [{ at: 310, event: 'civil_exam' }], { when: { path: ['civil'] }, link: 'timeskip' }),
      S('interview_building', 620, [{ at: 250, event: 'autumn_interview' }], { when: { path: ['job'] }, link: 'timeskip' }),
      S('shopping_street', 620, [], { when: { path: ['free'] }, link: 'timeskip' }),
    ]},
    // ══ 大四下（毕业 + 送别）：总长 1560px ≈ 15.6s ══
    { year: 4, term: 'spring', speed: 1, season: 'spring', time: 'day', scenes: [
      S('dorm', 480, [], { link: 'walk' }),
      S('auditorium', 500, [{ at: 250, event: 'graduation' }], { link: 'walk' }),
      S('train_station', 580, [{ at: 290, event: 'departure' }], { time: 'dusk', link: 'walk' }),
    ]},
  ],
};

const outPath = resolve(process.cwd(), 'src/data/timeline_quick.json');
writeFileSync(outPath, JSON.stringify(timeline, null, 4) + '\n', 'utf8');

let totalLen = 0, totalFixed = 0;
for (const seg of timeline.segments) {
  let f = 0, l = 0;
  const paths = new Set<string>();
  for (const sc of seg.scenes) { l += sc.length; f += sc.fixed.length; if (sc.when?.path) for (const p of sc.when.path) paths.add(p); }
  totalLen += l; totalFixed += f;
  const p = paths.size > 0 ? `[${[...paths].join(',')}]` : '[all]';
  console.log(`  ${seg.year}-${seg.term.padEnd(7)} scenes=${seg.scenes.length} length=${l}px fixed=${f} paths=${p}`);
}
console.log(`\n共 ${timeline.segments.length} 段 · 总长 ${totalLen}px ≈ ${(totalLen/100).toFixed(0)}s 纯行走 · 固定事件 ${totalFixed}`);
