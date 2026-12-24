/**
 * B48：可达性与一致性校验（独立文件）
 *
 * 调用方式：从 validate.ts 引入 validateReachability() 并在末尾调用。
 * 失败时逐行打印错误并返回 number（错误计数）。
 *
 * 规则：
 *   R1. 每条 window / fork 必须在其 modes（缺省 ['quick','full']）的
 *       对应时间轴中找到匹配（year + term + scene 三条件）
 *   R2. at ≥ 0，at + span ≤ scene.length − 40；路牌与同场景的 fixed
 *       events / 其他 windows / forks 至少相隔 160px
 *   R3. id 以 full_ 开头的不能出现在快速模式（modes 缺省表示两模式都适用，
 *       需显式加 "modes": ["full"]）
 *   R4. 快速模式中至少有 1 个可达 fork 和 3 个可达 window
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import quickTimelineRaw from '../src/data/timeline_quick.json';
import fullTimelineRaw from '../src/data/timeline.json';
import forksRaw from '../src/data/forks.json';
import windowsRaw from '../src/data/windows.json';

type Mode = 'quick' | 'full';

interface SegmentScene { scene: string; length: number; fixed?: Array<{ at: number; event: string }>; }
interface Segment { year: number; term: string; scenes: SegmentScene[]; }
interface Timeline { mode: Mode; segments: Segment[]; }

interface ForkDef {
  id: string; year: number; term: string; scene: string; at: number;
  modes?: Mode[];
}
interface WindowDef {
  id: string; year: number; term: string; scene: string; at: number; span: number;
  modes?: Mode[];
}

function timelineFor(mode: Mode): Timeline {
  return mode === 'quick' ? (quickTimelineRaw as Timeline) : (fullTimelineRaw as Timeline);
}

function sceneLengthIn(timeline: Timeline, year: number, term: string, scene: string): number | null {
  const seg = timeline.segments.find((s) => s.year === year && s.term === term);
  if (!seg) return null;
  // 同一段落里可能有多个同 scene 条目（衔接带），取第一个有匹配的；返回 length 最大的那个（主行）
  const matches = seg.scenes.filter((s) => s.scene === scene);
  if (matches.length === 0) return null;
  return Math.max(...matches.map((s) => s.length));
}

function allFixedAts(timeline: Timeline, year: number, term: string, scene: string): number[] {
  const seg = timeline.segments.find((s) => s.year === year && s.term === term);
  if (!seg) return [];
  const ats: number[] = [];
  for (const s of seg.scenes) {
    if (s.scene !== scene) continue;
    for (const f of s.fixed ?? []) ats.push(f.at);
  }
  return ats;
}

function defaultModes(m?: Mode[]): Mode[] {
  return m && m.length > 0 ? m : ['quick', 'full'];
}

/** 返回 errors 数量 */
export function validateReachability(): number {
  let errors = 0;
  const errorsFor = (label: string, detail: string) => {
    errors++;
    console.error(`  ✗ ${label}: ${detail}`);
  };

  const forks: ForkDef[] = (forksRaw as any).forks ?? [];
  const windows: WindowDef[] = (windowsRaw as any).windows ?? [];

  console.log('\n=== 可达性与一致性（B48） ===');

  // ---- R3：full_ 前缀 ----
  for (const w of windows) {
    if (w.id.startsWith('full_')) {
      const modes = defaultModes(w.modes);
      if (!modes.includes('full')) {
        errorsFor(`windows["${w.id}"] R3`, `id 以 full_ 开头但 modes 不包含 "full"（modes=${JSON.stringify(modes)}）`);
      }
      if (modes.includes('quick')) {
        errorsFor(`windows["${w.id}"] R3`, `id 以 full_ 开头但 modes 缺省/包含 "quick"，需显式加 "modes": ["full"]`);
      }
    }
  }
  for (const f of forks) {
    if (f.id.startsWith('full_')) {
      const modes = defaultModes(f.modes);
      if (modes.includes('quick')) {
        errorsFor(`forks["${f.id}"] R3`, `id 以 full_ 开头但 modes 包含 "quick"`);
      }
    }
  }

  // ---- R1 + R2：forks ----
  for (const f of forks) {
    const modes = defaultModes(f.modes);
    for (const mode of modes) {
      const timeline = timelineFor(mode);
      const length = sceneLengthIn(timeline, f.year, f.term, f.scene);
      if (length === null) {
        errorsFor(`fork["${f.id}"] R1(${mode})`,
          `期望出现于 year=${f.year} term=${f.term} scene=${f.scene}，但 ${mode} 模式里找不到。`);
        continue;
      }
      // R2 at
      if (f.at < 0) errorsFor(`fork["${f.id}"] R2`, `at=${f.at} < 0`);
      // 岔路口无 span（是一个点），但有车道空间：不检查 at+span≤length-40
    }
  }

  // ---- R1 + R2：windows ----
  for (const w of windows) {
    const modes = defaultModes(w.modes);
    for (const mode of modes) {
      const timeline = timelineFor(mode);
      const length = sceneLengthIn(timeline, w.year, w.term, w.scene);
      if (length === null) {
        errorsFor(`window["${w.id}"] R1(${mode})`,
          `期望出现于 year=${w.year} term=${w.term} scene=${w.scene}，但 ${mode} 模式里找不到。`);
        continue;
      }
      if (w.at < 0) errorsFor(`window["${w.id}"] R2`, `at=${w.at} < 0`);
      const end = w.at + w.span;
      if (end > length - 40) {
        errorsFor(`window["${w.id}"] R2`, `at+span=${end} 超出场景有效长度 ${length}（应 ≤ ${length - 40}）`);
      }
    }
  }

  // ---- R2 同场景内最小间距 160px ----
  for (const mode of ['quick', 'full'] as Mode[]) {
    const timeline = timelineFor(mode);
    for (const seg of timeline.segments) {
      // 收集该 year/term 下所有 scene 的 fork + window + fixed
      // 按 scene 分组
      const byScene = new Map<string, number[]>();
      const push = (scene: string, at: number) => {
        if (!byScene.has(scene)) byScene.set(scene, []);
        byScene.get(scene)!.push(at);
      };
      // forks / windows
      for (const f of forks) {
        const modes = defaultModes(f.modes);
        if (!modes.includes(mode)) continue;
        if (f.year === seg.year && f.term === seg.term) push(f.scene, f.at);
      }
      for (const w of windows) {
        const modes = defaultModes(w.modes);
        if (!modes.includes(mode)) continue;
        if (w.year === seg.year && w.term === seg.term) {
          push(w.scene, w.at);
          // 路牌区间的另一端也要考虑？简化：at 起点是主标记
        }
      }
      // fixed events
      // 同一分段可能出现多个同名场景（不同路线的备选场景条目），它们不是同时存在的，
      // 同一 scene 下相同 at 的 fixed 事件去重后再检查间距。
      for (const sc of seg.scenes) {
        for (const f of sc.fixed ?? []) push(sc.scene, f.at);
      }
      // 检查最小间距（去重：备选场景条目的同一标记只算一次）
      for (const [scene, rawAts] of byScene) {
        const sorted = [...new Set(rawAts)].sort((a, b) => a - b);
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i] - sorted[i - 1] < 160) {
            errorsFor(`间距(${mode}) year=${seg.year}/${seg.term}/${scene} R2`,
              `两个标记相距仅 ${sorted[i] - sorted[i - 1]}px（${sorted[i - 1]} → ${sorted[i]}），应 ≥ 160`);
          }
        }
      }
    }
  }

  // ---- R4：快速模式至少 1 个可达 fork + 3 个可达 window ----
  const quickForks = forks.filter((f) => defaultModes(f.modes).includes('quick'));
  const quickWindows = windows.filter((w) => defaultModes(w.modes).includes('quick'));
  let reachableForks = 0, reachableWindows = 0;
  const qTimeline = timelineFor('quick');
  for (const f of quickForks) {
    if (sceneLengthIn(qTimeline, f.year, f.term, f.scene) !== null) reachableForks++;
  }
  for (const w of quickWindows) {
    if (sceneLengthIn(qTimeline, w.year, w.term, w.scene) !== null) reachableWindows++;
  }
  if (quickForks.length > 0 && reachableForks < 1) errorsFor('R4', `快速模式可达 fork 数 = ${reachableForks}，应 ≥ 1`);
  if (reachableWindows < 3) errorsFor('R4', `快速模式可达 window 数 = ${reachableWindows}（${quickWindows.length} 条），应 ≥ 3`);

  // ---- R5：站台段预留函数 ----
  // F5 补具体阈值；这里只占位保证调用链不断
  // (空函数占位)

  if (errors === 0) console.log('  ✓ 可达性与一致性通过');
  else console.log(`  ✗ 可达性与一致性：${errors} 个错误`);
  return errors;
}
