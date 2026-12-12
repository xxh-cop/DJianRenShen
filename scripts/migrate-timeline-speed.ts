#!/usr/bin/env node
/**
 * F4 timeline 迁移脚本 —— 可复现、可回退。
 *
 * 用途：WALK_SPEED / YEAR_SPEED / walkSpeedMul 改了 → 地面速度变了 →
 * timeline 里场景的 length（像素）和 fixed event 的 at（像素）必须等比缩放，
 * 才能保持"走完整个路线"的总时长不变。
 *
 * 公式：
 *   ratio = old_walk_speed_for_year / new_walk_speed_for_year
 *   new_length = old_length × ratio
 *   new_at     = old_at × ratio
 *
 * 用法：
 *   node scripts/migrate-timeline-speed.js --mode both --apply
 *   node scripts/migrate-timeline-speed.js --mode quick --dry-run
 *   node scripts/migrate-timeline-speed.js --restore both
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const VISTA_SPEED = 0.8; // vista 名场面的 speed 常量，与 validate-scenery.ts 一致

// === 旧参数 ===
const OLD_WALK_SPEED = 250;
const OLD_YEAR_SPEED = { 1: 1, 2: 1.15, 3: 1.3, 4: 1.5 };
const OLD_MODE_MUL = { full: 1, quick: 1.3 };

// === 新参数（与 src/config.ts / src/core/mode.ts 一致） ===
const NEW_WALK_SPEED = 300;
const NEW_YEAR_SPEED = { 1: 1, 2: 1.08, 3: 1.12, 4: 1.15 };
const NEW_MODE_MUL = { full: 1, quick: 1.2 };

function oldSpeed(year, mode) {
  return OLD_WALK_SPEED * (OLD_YEAR_SPEED[year] ?? 1) * OLD_MODE_MUL[mode];
}
function newSpeed(year, mode) {
  return NEW_WALK_SPEED * (NEW_YEAR_SPEED[year] ?? 1) * NEW_MODE_MUL[mode];
}
/** ratio < 1 → 场景缩短；ratio > 1 → 场景拉长 */
function ratioFor(year, mode) {
  return oldSpeed(year, mode) / newSpeed(year, mode);
}

const FILES = {
  quick: path.join(ROOT, 'src', 'data', 'timeline_quick.json'),
  full: path.join(ROOT, 'src', 'data', 'timeline.json'), // full 模式用 timeline.json
};

function migrate(filePath, mode, apply) {
  if (!fs.existsSync(filePath)) {
    console.log(`  ⚠ 跳过：${path.basename(filePath)} 不存在`);
    return { changed: 0, scenes: 0 };
  }
  const bakPath = filePath + '.bak-f4';
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  const ratioByYear = {};
  for (let y = 1; y <= 4; y++) ratioByYear[y] = ratioFor(y, mode);

  let changed = 0;
  let scenes = 0;

  for (const segment of data.segments) {
    const year = segment.year;
    const ratio = ratioByYear[year];
    if (ratio === 1) continue;

    for (const scene of segment.scenes) {
      scenes++;

      // === Vista 场景（speed=0.8 放慢名场面）===
      // 它们的 length 也要迁！因为 speed 是相对 WALK_SPEED 的绝对系数。
      // WALK_SPEED 从 250→300，speed=0.8 实际就从 200→240 快了 20%。
      // 公式：newLength = oldLength × (newWALK_SPEED × newYearMul) / (oldWALK_SPEED × oldYearMul)
      if (scene.speed === VISTA_SPEED) {
        const vistaRatio = (NEW_WALK_SPEED * (NEW_YEAR_SPEED[year] ?? 1))
                         / (OLD_WALK_SPEED * (OLD_YEAR_SPEED[year] ?? 1));
        const oldLen = scene.length;
        const newLen = Math.round(oldLen * vistaRatio);
        if (oldLen !== newLen) {
          scene.length = newLen;
          changed++;
        }
        continue;
      }

      // === 普通 walking 场景（speed 默认 1）===
      // 按 ground speed ratio 等比缩放
      if ((scene.speed ?? 1) !== 1) continue;

      const oldLen = scene.length;
      const newLen = Math.round(oldLen * ratio);
      if (oldLen !== newLen) {
        scene.length = newLen;
        changed++;
      }
      if (Array.isArray(scene.fixed)) {
        for (const fix of scene.fixed) {
          if (typeof fix.at === 'number') {
            const oldAt = fix.at;
            const newAt = Math.round(oldAt * ratio);
            if (oldAt !== newAt) {
              fix.at = newAt;
              changed++;
            }
          }
        }
      }
    }
  }

  if (apply) {
    // 先备份（首次）；如果 .bak-f4 已经存在就不再覆盖
    if (!fs.existsSync(bakPath)) {
      fs.copyFileSync(filePath, bakPath);
      console.log(`  已备份 → ${path.basename(bakPath)}`);
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 4) + '\n');
    console.log(`  ✓ 迁移 ${path.basename(filePath)}`);
  } else {
    console.log(`  🔍 dry-run: ${path.basename(filePath)} — ${scenes} scenes, ${changed} 处变更`);
  }
  return { changed, scenes };
}

function restore(mode) {
  const filePath = FILES[mode];
  const bakPath = filePath + '.bak-f4';
  if (!fs.existsSync(bakPath)) {
    console.log(`  ⚠ 没有备份可恢复：${path.basename(bakPath)}`);
    return;
  }
  fs.copyFileSync(bakPath, filePath);
  console.log(`  ✓ 已从 .bak-f4 恢复 ${path.basename(filePath)}`);
}

// === CLI ===
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const restoreMode = args.includes('--restore');
const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'both';

if (restoreMode) {
  for (const m of modeArg === 'both' ? ['quick', 'full'] : [modeArg]) restore(m);
  process.exit(0);
}

console.log(`F4 timeline 迁移：${modeArg} ${apply ? '--apply' : '--dry-run'}`);
console.log('='.repeat(48));
console.log();
for (const year of [1, 2, 3, 4]) {
  for (const m of ['full', 'quick']) {
    const r = ratioFor(year, m);
    const s1 = oldSpeed(year, m);
    const s2 = newSpeed(year, m);
    console.log(`  year=${year} mode=${m.padEnd(5)}: old=${s1}px/s → new=${s2}px/s, ratio=${r.toFixed(4)} (${(r * 100).toFixed(1)}%)`);
  }
}
console.log();

const modes = modeArg === 'both' ? ['quick', 'full'] : [modeArg];
let totalChanged = 0;
for (const m of modes) {
  const r = migrate(FILES[m], m, apply);
  totalChanged += r.changed;
}
console.log();
console.log(`共变更 ${totalChanged} 处。${apply ? '' : '加 --apply 写回文件。'}`);
