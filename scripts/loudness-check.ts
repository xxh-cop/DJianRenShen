/**
 * T14 响度标准化 & 检查脚本。
 * - music/  → −16 LUFS（EBU R128），峰值 ≤ −1 dBTP
 * - ambience/ → −24 LUFS，峰值 ≤ −3 dBTP
 * - sfx/    → 不限 LUFS，峰值 ≤ −3 dBFS
 *
 * 用法：
 *   npx tsx scripts/loudness-check.ts            # 先检查所有文件（不改）
 *   npx tsx scripts/loudness-check.ts --fix      # 自动标准化后覆盖原文件
 *
 * 依赖本机 ffmpeg（loudnorm + astats）。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUDIO_ROOT = join(__dirname, '..', 'public', 'assets', 'audio');

const TARGETS: Record<string, { i: number; lra: number; tp: number; peakDbfs: number }> = {
  music:    { i: -16, lra: 11, tp: -1.5, peakDbfs: -1 },
  ambience: { i: -24, lra: 7,  tp: -2.0, peakDbfs: -3 },
  sfx:      { i: 0,   lra: 0,  tp: 0,    peakDbfs: -3 },
};

function ffmpeg(): string {
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'ffmpeg';
  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  throw new Error('未找到 ffmpeg；请安装或设置 FFMPEG_PATH。');
}
const FFMPEG = ffmpeg();
const FFprobe = ((): string => {
  const probe = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  return probe.status === 0 ? 'ffprobe' : FFMPEG;
})();

interface LoudnessReport {
  file: string;
  category: 'music' | 'ambience' | 'sfx';
  inputI?: number;
  inputTp?: number;
  inputPeakDbfs?: number;
  outputI?: number;
  outputTp?: number;
  outputPeakDbfs?: number;
  needFix: boolean;
  fixed: boolean;
}

function probeLoudness(ogg: string): { i: number; tp: number; peakDbfs: number } {
  // ffmpeg -i file -af astats=metadata=1:reset=1 -f null - 然后从 stderr 读
  const res = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', ogg,
    '-af', 'astats=metadata=0:reset=1',
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  const stderr = res.stderr ?? '';

  // 简化：用 ffmpeg loudnorm 第一遍输出拿到 I 和 TP
  const first = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', ogg,
    '-af', `loudnorm=I=-30:LRA=7:TP=-3:print_format=json`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  let jsonText = first.stderr ?? '';
  const brace = jsonText.lastIndexOf('{');
  if (brace >= 0) jsonText = jsonText.slice(brace);
  try {
    const parsed = JSON.parse(jsonText);
    const meanI = typeof parsed.input_i === 'string' ? parseFloat(parsed.input_i) : parsed.input_i;
    const peak = typeof parsed.input_tp === 'string' ? parseFloat(parsed.input_tp) : parsed.input_tp;
    // 额外用 astats 拿 peak dBFS
    let peakDbfs = peak;
    const peakMatch = stderr.match(/Peak level dB:\s*(-?[\d.]+)/);
    if (peakMatch) peakDbfs = parseFloat(peakMatch[1]);
    return {
      i: Number.isFinite(meanI) ? meanI : 0,
      tp: Number.isFinite(peak) ? peak : 0,
      peakDbfs: Number.isFinite(peakDbfs) ? peakDbfs : 0,
    };
  } catch {
    return { i: 0, tp: 0, peakDbfs: 0 };
  }
}

function normalizeOne(oggPath: string, cat: keyof typeof TARGETS): boolean {
  const t = TARGETS[cat];
  // 两遍法：第一遍拿参数
  const first = spawnSync(FFMPEG, [
    '-hide_banner', '-nostats', '-i', oggPath,
    '-af', `loudnorm=I=${t.i}:LRA=${t.lra}:TP=${t.tp}:print_format=json`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' });
  let jsonText = first.stderr ?? '';
  const brace = jsonText.lastIndexOf('{');
  if (brace < 0) { console.error(`  ✗ 无法解析 loudnorm: ${oggPath}`); return false; }
  jsonText = jsonText.slice(brace);
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(jsonText); } catch { return false; }

  const secondArgs = [
    '-hide_banner', '-y', '-loglevel', 'error', '-i', oggPath,
    '-af', [
      `loudnorm=I=${t.i}:LRA=${t.lra}:TP=${t.tp}`,
      `measured_I=${parsed.input_i}`,
      `measured_LRA=${parsed.input_lra}`,
      `measured_TP=${parsed.input_tp}`,
      `measured_thresh=${parsed.input_thresh}`,
      'offset=' + ((parsed.target_offset as number) ?? 0).toFixed(2),
      'linear=true:print_format=summary',
    ].join(':'),
    '-c:a', 'libvorbis', '-q:a', cat === 'music' ? '5' : '3',
    oggPath,
  ];
  const result = spawnSync(FFMPEG, secondArgs, { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(`  ✗ ffmpeg 失败 ${oggPath}: ${result.stderr}`);
    return false;
  }
  return true;
}

function scanFiles(): Array<{ path: string; category: keyof typeof TARGETS }> {
  const files: Array<{ path: string; category: keyof typeof TARGETS }> = [];
  for (const cat of ['music', 'ambience', 'sfx'] as const) {
    const dir = join(AUDIO_ROOT, cat);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.ogg')) files.push({ path: join(dir, name), category: cat });
    }
  }
  return files;
}

function main(): void {
  const fix = process.argv.includes('--fix');
  const files = scanFiles();
  const reports: LoudnessReport[] = [];

  console.log(`扫描 ${files.length} 个 OGG 文件...`);
  console.log(`目标: music −16 LUFS / ambience −24 LUFS / sfx 峰值 −3 dBFS\n`);

  for (const { path, category } of files) {
    const rel = relative(AUDIO_ROOT, path);
    const input = probeLoudness(path);
    const t = TARGETS[category];

    let needFix = false;
    if (category === 'sfx') {
      needFix = input.peakDbfs > t.peakDbfs;
    } else {
      const iOk = Math.abs(input.i - t.i) > 1.5;
      const tpOk = input.tp > t.tp;
      needFix = iOk || tpOk;
    }

    const rep: LoudnessReport = {
      file: rel, category,
      inputI: input.i, inputTp: input.tp, inputPeakDbfs: input.peakDbfs,
      needFix, fixed: false,
    };

    if (fix && needFix) {
      console.log(`  ⚙  标准化 ${rel} (I ${input.i.toFixed(1)} LUFS, TP ${input.tp.toFixed(1)} dBTP)`);
      const ok = normalizeOne(path, category);
      if (ok) {
        rep.fixed = true;
        const out = probeLoudness(path);
        rep.outputI = out.i; rep.outputTp = out.tp; rep.outputPeakDbfs = out.peakDbfs;
      }
    }
    reports.push(rep);
  }

  // 打印表格
  console.log('\n' + '─'.repeat(90));
  console.log('文件'.padEnd(42) + '类别'.padEnd(10) + '输入I'.padEnd(10) + '输入TP'.padEnd(10) + '峰值dBFS'.padEnd(10) + '状态');
  console.log('─'.repeat(90));
  for (const r of reports) {
    const status = r.needFix
      ? (r.fixed ? '✓ 已标准化' : '⚠ 需标准化')
      : '✓ OK';
    console.log(
      r.file.padEnd(42) +
      r.category.padEnd(10) +
      (r.inputI !== undefined ? r.inputI.toFixed(1) : '?').padEnd(10) +
      (r.inputTp !== undefined ? r.inputTp.toFixed(1) : '?').padEnd(10) +
      (r.inputPeakDbfs !== undefined ? r.inputPeakDbfs.toFixed(1) : '?').padEnd(10) +
      status,
    );
  }

  // 写 devlog 报告
  const need = reports.filter((r) => r.needFix).length;
  const ok = reports.length - need;
  console.log(`\n合计 ${reports.length} 个文件：${ok} OK，${need} 需标准化${fix ? `（已处理 ${reports.filter((r) => r.fixed).length}）` : ''}`);

  // 保存一份 JSON 报告到临时目录（不污染仓库）
  const reportPath = join(tmpdir(), 't14-loudness-report.json');
  writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), reports }, null, 2));
  console.log(`详细报告: ${reportPath}`);
}

main();
