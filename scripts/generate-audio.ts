/**
 * T14：只保留仍在使用的合成音效。
 * 音乐和环境音改为外部素材（见 docs/audio-direction.md），不再由本脚本生成。
 *
 * 运行：npm run art:sfx
 * 依赖：本机 ffmpeg（可用 FFMPEG_PATH 指定）。
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SFX_KEYS } from '../src/core/audio';

const SR = 22050;
const OUT = new URL('../public/assets/audio/', import.meta.url);
const outDir = OUT.pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sfxDir = join(outDir, 'sfx');
const tempDir = join(tmpdir(), `dkey-audio-${process.pid}`);
mkdirSync(sfxDir, { recursive: true });
mkdirSync(tempDir, { recursive: true });

function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'ffmpeg';
  throw new Error('未找到 ffmpeg；请安装或设置 FFMPEG_PATH。');
}
const FFMPEG = ffmpegPath();

class PcmBuffer {
  data: Float32Array;
  constructor(readonly seconds: number) {
    this.data = new Float32Array(Math.round(seconds * SR));
  }
  add(i: number, value: number, gain = 1): void {
    if (i >= 0 && i < this.data.length) this.data[i] += value * gain;
  }
  normalize(peak = 0.86): void {
    let max = 0;
    for (const sample of this.data) max = Math.max(max, Math.abs(sample));
    if (max > 0) for (let i = 0; i < this.data.length; i++) this.data[i] *= peak / max;
  }
  fadeInOut(seconds = 0.02): void {
    const n = Math.floor(seconds * SR);
    for (let i = 0; i < n; i++) {
      const g = i / n;
      this.data[i] *= g;
      this.data[this.data.length - 1 - i] *= g;
    }
  }
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midi(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

interface ToneOptions {
  type?: 'sine' | 'triangle' | 'square' | 'saw';
  gain?: number;
  attack?: number;
  release?: number;
  slideTo?: number;
  harmonics?: number;
}

function tone(buffer: PcmBuffer, start: number, duration: number, freq: number, options: ToneOptions = {}): void {
  const { type = 'sine', gain = 0.2, attack = 0.01, release = 0.08, slideTo, harmonics = 1 } = options;
  const from = Math.round(start * SR);
  const length = Math.round(duration * SR);
  const a = Math.max(1, Math.round(attack * SR));
  const r = Math.max(1, Math.round(release * SR));
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    const f = slideTo ? freq + (slideTo - freq) * (i / length) : freq;
    const phase = 2 * Math.PI * f * t;
    let value = 0;
    if (type === 'sine') value = Math.sin(phase);
    else if (type === 'triangle') value = 2 / Math.PI * Math.asin(Math.sin(phase));
    else if (type === 'square') value = Math.sign(Math.sin(phase)) * 0.6;
    else value = ((f * t) % 1) * 2 - 1;
    if (harmonics > 1) {
      for (let h = 2; h <= harmonics; h++) value += Math.sin(phase * h) / (h * 2);
      value /= 1.4;
    }
    let envelope = 1;
    if (i < a) envelope = i / a;
    if (i > length - r) envelope = Math.max(0, (length - i) / r);
    buffer.add(from + i, value * envelope, gain);
  }
}

function noise(buffer: PcmBuffer, start: number, duration: number, gain: number, seed: number, filter = 0.3): void {
  const random = rng(seed);
  const from = Math.round(start * SR);
  const length = Math.round(duration * SR);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = random() * 2 - 1;
    last = last * (1 - filter) + white * filter;
    const envelope = Math.min(1, i / (0.02 * SR), (length - i) / (0.08 * SR));
    buffer.add(from + i, last, gain * Math.max(0, envelope));
  }
}

function sfx(key: string): PcmBuffer {
  const recipes: Record<string, () => PcmBuffer> = {
    step_concrete: () => { const b = new PcmBuffer(0.16); noise(b, 0, 0.09, 0.28, 11, 0.55); return b; },
    step_grass: () => { const b = new PcmBuffer(0.18); noise(b, 0, 0.13, 0.2, 12, 0.2); return b; },
    step_wood: () => { const b = new PcmBuffer(0.16); tone(b, 0, 0.08, 180, { type: 'triangle', gain: 0.18, release: 0.06 }); noise(b, 0, 0.06, 0.14, 13, 0.4); return b; },
    step_snow: () => { const b = new PcmBuffer(0.2); noise(b, 0, 0.14, 0.22, 14, 0.12); return b; },
    type: () => { const b = new PcmBuffer(0.05); tone(b, 0, 0.035, 1100, { type: 'square', gain: 0.05, release: 0.02 }); return b; },
    choice_hover: () => { const b = new PcmBuffer(0.08); tone(b, 0, 0.06, 660, { gain: 0.08, release: 0.04 }); return b; },
    choice_confirm: () => { const b = new PcmBuffer(0.16); tone(b, 0, 0.08, 523, { type: 'triangle', gain: 0.14 }); tone(b, 0.07, 0.1, 784, { type: 'triangle', gain: 0.12 }); return b; },
    stat_up: () => { const b = new PcmBuffer(0.28); [523, 659, 784].forEach((f, i) => tone(b, i * 0.07, 0.14, f, { type: 'sine', gain: 0.12 })); return b; },
    stat_down: () => { const b = new PcmBuffer(0.3); [392, 330, 262].forEach((f, i) => tone(b, i * 0.08, 0.16, f, { type: 'triangle', gain: 0.11 })); return b; },
    title_unlock: () => { const b = new PcmBuffer(0.65); [523, 659, 784, 1047].forEach((f, i) => tone(b, i * 0.09, 0.35, f, { gain: 0.13, release: 0.25 })); return b; },
    course_click: () => { const b = new PcmBuffer(0.09); tone(b, 0, 0.05, 880, { type: 'square', gain: 0.09 }); return b; },
    system_stuck: () => { const b = new PcmBuffer(0.5); tone(b, 0, 0.4, 220, { type: 'saw', gain: 0.1, slideTo: 110 }); noise(b, 0.05, 0.3, 0.08, 21, 0.4); return b; },
    wind_final: () => { const b = new PcmBuffer(1.2); noise(b, 0, 1.1, 0.22, 22, 0.08); return b; },
    sleepy: () => { const b = new PcmBuffer(0.7); tone(b, 0, 0.55, 330, { type: 'sine', gain: 0.08, slideTo: 196, release: 0.3 }); return b; },
    hr_pass: () => { const b = new PcmBuffer(0.45); [392, 523, 659].forEach((f, i) => tone(b, i * 0.1, 0.25, f, { type: 'triangle', gain: 0.12 })); return b; },
    hr_fail: () => { const b = new PcmBuffer(0.5); [330, 262, 196].forEach((f, i) => tone(b, i * 0.12, 0.25, f, { type: 'triangle', gain: 0.11 })); return b; },
    interview_tension: () => { const b = new PcmBuffer(0.22); tone(b, 0, 0.18, 196, { type: 'sine', gain: 0.1, slideTo: 233 }); return b; },
    door: () => { const b = new PcmBuffer(0.32); noise(b, 0, 0.18, 0.16, 31, 0.3); tone(b, 0.12, 0.14, 140, { type: 'triangle', gain: 0.12 }); return b; },
    train_arrive: () => { const b = new PcmBuffer(1.6); noise(b, 0, 1.4, 0.18, 32, 0.18); tone(b, 0.2, 0.7, 440, { gain: 0.07, attack: 0.1, release: 0.3 }); return b; },
    subway_close: () => { const b = new PcmBuffer(0.7); noise(b, 0, 0.45, 0.16, 33, 0.45); tone(b, 0.4, 0.25, 660, { type: 'square', gain: 0.06 }); return b; },
    bike_bell: () => { const b = new PcmBuffer(0.45); tone(b, 0, 0.18, 1760, { gain: 0.1 }); tone(b, 0.16, 0.22, 1980, { gain: 0.08 }); return b; },
    cat_meow: () => { const b = new PcmBuffer(0.55); tone(b, 0.05, 0.4, 620, { type: 'triangle', gain: 0.12, slideTo: 880, attack: 0.08, release: 0.2 }); tone(b, 0.28, 0.22, 760, { type: 'triangle', gain: 0.07, slideTo: 520 }); return b; },
    share_card: () => { const b = new PcmBuffer(0.35); [659, 880, 1175].forEach((f, i) => tone(b, i * 0.06, 0.18, f, { gain: 0.1 })); return b; },
    page_flip: () => { const b = new PcmBuffer(0.28); noise(b, 0.02, 0.22, 0.13, 34, 0.16); return b; },
    success: () => { const b = new PcmBuffer(0.5); [523, 659, 784, 1047].forEach((f, i) => tone(b, i * 0.08, 0.25, f, { type: 'square', gain: 0.08 })); return b; },
    fail: () => { const b = new PcmBuffer(0.55); [330, 294, 220].forEach((f, i) => tone(b, i * 0.12, 0.25, f, { type: 'saw', gain: 0.07 })); return b; },
  };
  return (recipes[key] ?? recipes.choice_confirm)();
}

function writeWav(path: string, buffer: PcmBuffer): void {
  const samples = buffer.data;
  const dataSize = samples.length * 2;
  const out = Buffer.alloc(44 + dataSize);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    out.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  writeFileSync(path, out);
}

function encode(wav: string, baseNoExt: string): void {
  const ogg = `${baseNoExt}.ogg`;
  const mp3 = `${baseNoExt}.mp3`;
  const result = spawnSync(FFMPEG, [
    '-y', '-loglevel', 'error', '-i', wav,
    '-map_metadata', '-1',
    '-c:a', 'libvorbis', '-q:a', '4', ogg,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`ogg 编码失败：${result.stderr}`);
  const mp3Result = spawnSync(FFMPEG, [
    '-y', '-loglevel', 'error', '-i', wav,
    '-map_metadata', '-1',
    '-c:a', 'libmp3lame', '-b:a', '96k', '-ac', '1', mp3,
  ], { encoding: 'utf8' });
  if (mp3Result.status !== 0) throw new Error(`mp3 编码失败：${mp3Result.stderr}`);
}

const manifest: Record<string, unknown> = { version: 1, sampleRate: SR, sfx: {} };

for (const key of SFX_KEYS) {
  const buffer = sfx(key);
  buffer.fadeInOut(0.008);
  const wav = join(tempDir, `sfx-${key}.wav`);
  writeWav(wav, buffer);
  const base = join(sfxDir, key);
  encode(wav, base);
  (manifest.sfx as Record<string, unknown>)[key] = {
    ogg: `sfx/${key}.ogg`, mp3: `sfx/${key}.mp3`, seconds: Number(buffer.seconds.toFixed(2)),
    hash: createHash('sha1').update(buffer.data).digest('hex').slice(0, 12),
  };
  console.log(`♪ sfx/${key} ${buffer.seconds.toFixed(2)}s`);
}

// 合并进已有 manifest（music / ambience 由外部素材提供，不覆盖）
const manifestPath = join(outDir, 'manifest.json');
let combined: Record<string, unknown> = { version: 1, music: {}, ambience: {}, sfx: {} };
try {
  const existing = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  combined = { version: existing.version ?? 1, music: existing.music ?? {}, ambience: existing.ambience ?? {}, sfx: {} };
} catch { /* 新建 */ }
combined.sfx = manifest.sfx;
writeFileSync(manifestPath, `${JSON.stringify(combined, null, 2)}\n`);

try { rmSync(tempDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch { /* 忽略 */ }
console.log(`\n✅ 音效合成完成：${SFX_KEYS.length} 个音效（音乐 & 环境音由外部素材提供，见 docs/audio-direction.md）`);
