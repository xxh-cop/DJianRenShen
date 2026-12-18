/**
 * T14 响度标准化 & 检查脚本。
 * - music/   → −16 LUFS（EBU R128），峰值 ≤ −1 dBTP
 * - ambience/ → −24 LUFS，峰值 ≤ −3 dBTP
 * - sfx/     → 不限 LUFS，峰值 ≤ −3 dBFS（只做 peak check，不用 loudnorm）
 *
 * 用法：
 *   npx tsx scripts/loudness-check.ts            # 扫描不改
 *   npx tsx scripts/loudness-check.ts --fix      # 自动标准化
 *
 * 依赖：本机 ffmpeg + ffprobe（用 ffprobe 拿 stream 信息）。
 */
import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUDIO_ROOT = join(__dirname, '..', 'public', 'assets', 'audio');

const TARGETS: Record<string, { i: number; lra: number; tp: number; peakDbfs: number; sfxPeakOnly?: boolean }> = {
  music:    { i: -16, lra: 11, tp: -1.5, peakDbfs: -1 },
  ambience: { i: -24, lra: 7,  tp: -2.0, peakDbfs: -3 },
  sfx:      { i: 0,   lra: 0,  tp: 0,    peakDbfs: -3, sfxPeakOnly: true },
};

function ffmpeg(): string {
  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'ffmpeg';
  throw new Error('未找到 ffmpeg；请安装或设置 FFMPEG_PATH。');
}
function ffprobe(): string {
  const probe = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'ffprobe';
  return ffmpeg(); // 兜底
}
const FFMPEG = ffmpeg();
const FFPROBE = ffprobe();

interface Metrics { i: number; tp: number; peakDbfs: number; }

function parseLoudnormJson(stderr: string): Record<string, unknown> | null {
  // ffmpeg loudnorm 在 stderr 末尾输出一个 JSON 块，后面跟着 ffmpeg 自己的日志
  // 只截取从第一个 { 到最后一个 } 的闭合括号
  const firstBrace = stderr.indexOf('{');
  const lastBrace = stderr.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;
  const jsonText = stderr.slice(firstBrace, lastBrace + 1);
  try { return JSON.parse(jsonText); } catch { return null; }
}

/** 用 ffmpeg loudnorm 第一遍拿 input_i / input_tp，ffmpeg astats 拿 peak dBFS。 */
function probe(ogg: string, targetI: number, targetTp: number): Metrics {
  const first = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', ogg,
    '-af', `loudnorm=I=${targetI}:LRA=7:TP=${targetTp}:print_format=json`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const loudnorm = parseLoudnormJson(first.stderr ?? '');
  if (!loudnorm) return { i: 0, tp: 0, peakDbfs: 0 };

  const i = parseFloat(String(loudnorm.input_i ?? '0'));
  const tp = parseFloat(String(loudnorm.input_tp ?? '0'));

  // astats 抓 peak dBFS
  const ast = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', ogg,
    '-af', 'astats=metadata=0:reset=1',
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const m = (ast.stderr ?? '').match(/Peak level dB:\s*(-?[\d.]+|inf)/);
  let peakDbfs = tp;
  if (m && m[1] !== 'inf') peakDbfs = parseFloat(m[1]);

  return {
    i: Number.isFinite(i) ? i : 0,
    tp: Number.isFinite(tp) ? tp : 0,
    peakDbfs: Number.isFinite(peakDbfs) ? peakDbfs : 0,
  };
}

/** 两遍法 loudnorm：第一遍拿 measured_I/LRA/TP/thresh，第二遍 apply + offset。 */
function normalizeLoudnorm(oggPath: string, t: typeof TARGETS.music | typeof TARGETS.ambience): boolean {
  const first = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', oggPath,
    '-af', `loudnorm=I=${t.i}:LRA=${t.lra}:TP=${t.tp}:print_format=json`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const p = parseLoudnormJson(first.stderr ?? '');
  if (!p) { console.error(`  ✗ loudnorm 第一遍无 JSON: ${oggPath}`); return false; }

  const num = (v: unknown, d = 0): number => {
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : d;
  };
  const loudness = [
    `loudnorm=I=${t.i}:LRA=${t.lra}:TP=${t.tp}`,
    `measured_I=${num(p.input_i)}`,
    `measured_LRA=${num(p.input_lra)}`,
    `measured_TP=${num(p.input_tp)}`,
    `measured_thresh=${num(p.input_thresh)}`,
    `offset=${num(p.target_offset).toFixed(2)}`,
    'linear=true:print_format=summary',
  ].join(':');

  // 不能输出到跟输入同一个文件（ffmpeg 会拒绝 "Output same as Input #0"），
  // 先写到临时文件，再 rename 覆盖
  const tmpOut = join(tmpdir(), `loudnorm-${process.pid}-${Date.now()}.ogg`);
  const second = spawnSync(FFMPEG, [
    '-hide_banner', '-y', '-loglevel', 'error', '-i', oggPath,
    '-af', loudness,
    '-c:a', 'libvorbis', '-q:a', t.i === -16 ? '5' : '3',
    tmpOut,
  ], { encoding: 'utf8' });
  if (second.status !== 0) {
    console.error(`  ✗ loudnorm 第二遍 ${oggPath}: ${second.stderr?.slice(0, 200)}`);
    return false;
  }
  try { renameSync(tmpOut, oggPath); } catch { return false; }
  return true;
}

/** sfx：只在 peak > target 时衰减。不跑 loudnorm（会引复杂行为）。 */
function normalizePeakOnly(oggPath: string, targetPeakDbfs: number): boolean {
  const m = probe(oggPath, 0, 0);
  if (m.peakDbfs <= targetPeakDbfs + 0.1) return true;
  const diff = m.peakDbfs - targetPeakDbfs;
  const tmpOut = join(tmpdir(), `sfxpeak-${process.pid}-${Date.now()}.ogg`);
  const result = spawnSync(FFMPEG, [
    '-hide_banner', '-y', '-loglevel', 'error', '-i', oggPath,
    '-af', `volume=-${diff.toFixed(2)}dB:precision=float`,
    '-c:a', 'libvorbis', '-q:a', '4',
    tmpOut,
  ], { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(`  ✗ volume fail ${oggPath}: ${result.stderr?.slice(0, 200)}`);
    return false;
  }
  try { renameSync(tmpOut, oggPath); } catch { return false; }
  return true;
}

function main(): void {
  const fix = process.argv.includes('--fix');
  const files: Array<{ path: string; cat: keyof typeof TARGETS }> = [];
  for (const cat of ['music', 'ambience', 'sfx'] as const) {
    const dir = join(AUDIO_ROOT, cat);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.ogg')) files.push({ path: join(dir, name), cat });
    }
  }

  console.log(`扫描 ${files.length} 个 OGG 文件...`);
  console.log(`目标: music −16 LUFS / ambience −24 LUFS / sfx 峰值 −3 dBFS\n`);

  const rows: Array<{ rel: string; cat: string; inI: number; inTp: number; inPeak: number; needFix: boolean; fixed: boolean }> = [];

  for (const { path, cat } of files) {
    const t = TARGETS[cat];
    const targetI = cat === 'sfx' ? -16 : t.i; // sfx 用任意合理值触发 loudnorm analyze（我们只读 peak）
    const metrics = probe(path, targetI, cat === 'sfx' ? -1.0 : t.tp);
    let needFix = false;
    if (cat === 'sfx') {
      needFix = metrics.peakDbfs > t.peakDbfs + 0.5;
    } else {
      // I 差异 ≤ 2 LU 算 OK；TP 宽容 0.5 dB（loudnorm 归一化后可能略超）
      needFix = !(Math.abs(metrics.i - t.i) <= 2.0 && metrics.tp <= t.tp + 0.5);
    }

    const row = { rel: relative(AUDIO_ROOT, path), cat, inI: metrics.i, inTp: metrics.tp, inPeak: metrics.peakDbfs, needFix, fixed: false };

    if (fix && needFix) {
      if (cat === 'sfx') {
        console.log(`  ⚙  sfx 衰减 ${row.rel} (peak ${metrics.peakDbfs.toFixed(1)} → ${t.peakDbfs} dBFS)`);
        row.fixed = normalizePeakOnly(path, t.peakDbfs);
      } else {
        console.log(`  ⚙  loudnorm ${row.rel} (I ${metrics.i.toFixed(1)} LUFS, TP ${metrics.tp.toFixed(1)} dBTP)`);
        row.fixed = normalizeLoudnorm(path, t as any);
      }
    }
    rows.push(row);
  }

  // 打印表格
  console.log('\n' + '─'.repeat(96));
  console.log('文件'.padEnd(44) + '类别'.padEnd(10) + '输入I'.padEnd(10) + '输入TP'.padEnd(10) + '输入峰值'.padEnd(10) + '状态');
  console.log('─'.repeat(96));
  for (const r of rows) {
    const status = r.needFix ? (r.fixed ? '✓ 已标准化' : '⚠ 需标准化') : '✓ OK';
    console.log(
      r.rel.padEnd(44) + r.cat.padEnd(10) +
      r.inI.toFixed(1).padEnd(10) + r.inTp.toFixed(1).padEnd(10) +
      r.inPeak.toFixed(1).padEnd(10) + status,
    );
  }

  const need = rows.filter((r) => r.needFix).length;
  const ok = rows.length - need;
  console.log(`\n合计 ${rows.length} 个文件：${ok} OK，${need} 需标准化${fix ? `（已处理 ${rows.filter((r) => r.fixed).length}）` : ''}`);

  const reportPath = join(tmpdir(), 't14-loudness-report.json');
  writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), rows }, null, 2));
  console.log(`详细报告: ${reportPath}`);
}

main();
