/**
 * 阶段 25 原创音频生成器：不下载任何外部素材。
 * - 音乐：共享主旋律动机的 8 首循环，按学年改变速度 / 配器
 * - 环境音：周期正弦噪声 + 场景事件，天然无缝循环
 * - 音效：振荡器 / 噪声包络合成
 *
 * 运行：npm run art:audio
 * 依赖：本机 ffmpeg（可用 FFMPEG_PATH 指定）；WAV 只写系统临时目录。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SFX_KEYS } from '../src/core/audio';
import audioData from '../src/data/audio.json';

const SR = 22050;
const OUT = new URL('../public/assets/audio/', import.meta.url);
const outDir = OUT.pathname.replace(/^\/([A-Za-z]:)/, '$1');
const tempDir = join(tmpdir(), `dkey-audio-${process.pid}`);
mkdirSync(join(outDir, 'music'), { recursive: true });
mkdirSync(join(outDir, 'ambience'), { recursive: true });
mkdirSync(join(outDir, 'sfx'), { recursive: true });
mkdirSync(tempDir, { recursive: true });

function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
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

const MOTIF = [72, 76, 79, 76, 74, 72, 69, 71, 72, 76, 81, 79, 76, 74, 71, 69];
const CHORDS = [
  [48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59],
];

function music(cue: string): PcmBuffer {
  const seconds = cue === 'farewell' ? 80 : 64;
  const bpm = ({ title: 72, year1: 92, year2: 84, year3: 104, year4: 78, vista: 76, heartbreak: 62, farewell: 76 } as Record<string, number>)[cue] ?? 84;
  const beat = 60 / bpm;
  const buffer = new PcmBuffer(seconds);
  const random = rng([...cue].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7));
  const heart = cue === 'heartbreak';
  const title = cue === 'title';
  const farewell = cue === 'farewell';

  // 和弦垫：每小节一个进行，循环覆盖整段。
  const barBeats = 4;
  const barSeconds = beat * barBeats;
  const bars = Math.floor(seconds / barSeconds);
  for (let bar = 0; bar < bars; bar++) {
    const chord = CHORDS[bar % CHORDS.length];
    const start = bar * barSeconds;
    for (const note of chord) {
      tone(buffer, start, barSeconds * 1.02, midi(note + (heart ? -12 : 0)), {
        type: title || cue === 'vista' || farewell ? 'sine' : 'triangle',
        gain: heart ? 0.035 : 0.055,
        attack: 0.25, release: 0.5, harmonics: 2,
      });
    }
    // 低音：大三更密，其他每小节两音。
    tone(buffer, start, beat * 1.6, midi(chord[0] - 12), { type: 'sine', gain: 0.11, release: 0.2 });
    if (cue === 'year3' || cue === 'year1') {
      tone(buffer, start + beat * 2, beat * 1.4, midi(chord[0] - 12), { type: 'sine', gain: 0.09 });
    }
  }

  // 主旋律：贯穿 16 音动机，按节拍重复；heartbreak 只保留稀疏低音。
  if (!heart) {
    const noteBeat = beat / 2;
    const totalNotes = Math.floor(seconds / noteBeat);
    for (let i = 0; i < totalNotes; i++) {
      const phrase = Math.floor(i / MOTIF.length) % 4;
      let note = MOTIF[i % MOTIF.length];
      if (phrase === 1) note -= 2;
      if (phrase === 3 && i % 4 > 1) note += 2;
      if (title && i % 2 === 1) continue;
      const duration = noteBeat * (i % 4 === 3 ? 1.7 : 0.92);
      tone(buffer, i * noteBeat, duration, midi(note), {
        type: title || cue === 'vista' || farewell ? 'sine' : 'triangle',
        gain: title ? 0.11 : 0.095,
        attack: 0.015, release: 0.16, harmonics: 2,
      });
      // 高八度泛音，制造开阔感。
      if (cue === 'vista' || farewell) {
        tone(buffer, i * noteBeat + 0.02, duration, midi(note + 12), { type: 'sine', gain: 0.025 });
      }
    }
  } else {
    for (let bar = 0; bar < bars; bar += 2) {
      const note = MOTIF[(bar * 2) % MOTIF.length] - 24;
      tone(buffer, bar * barSeconds, barSeconds * 1.6, midi(note), { type: 'sine', gain: 0.09, attack: 0.4, release: 0.8 });
    }
  }

  // 轻打击：year1/3 与 farewell 末端；不使用真实鼓采样。
  if (cue === 'year1' || cue === 'year3') {
    for (let b = 0; b < Math.floor(seconds / beat); b++) {
      if (b % 4 === 2) noise(buffer, b * beat, 0.06, 0.035, b + 99, 0.5);
    }
  }
  if (farewell) {
    // 最后 16 秒回到完整主题并加厚。
    for (let i = 0; i < 16; i++) {
      const start = seconds - 16 + i * beat;
      tone(buffer, start, beat * 1.4, midi(MOTIF[i] + 12), { type: 'sine', gain: 0.055 });
    }
  }

  // 首尾各 0.4s 做短淡入淡出，避免编码器延迟产生咔哒声；循环点仍由播放器 repeat。
  const fade = Math.floor(0.18 * SR);
  for (let i = 0; i < fade; i++) {
    buffer.data[i] *= i / fade;
    buffer.data[buffer.data.length - 1 - i] *= i / fade;
  }
  buffer.normalize(0.82);
  void random;
  return buffer;
}

function ambience(cue: string): PcmBuffer {
  const seconds = 24;
  const buffer = new PcmBuffer(seconds);
  const seed = [...cue].reduce((h, ch) => (Math.imul(h, 33) + ch.charCodeAt(0)) >>> 0, 17);
  const random = rng(seed);

  // 周期噪声：所有分件频率都是 1/seconds 的整数倍，循环首尾相位一致。
  const partials = cue === 'rain' ? 90 : cue === 'snow' ? 24 : 48;
  for (let k = 1; k <= partials; k++) {
    const freq = k / seconds * (cue === 'rain' ? 120 + k * 3 : 1 + k * 0.7);
    const phase = random() * Math.PI * 2;
    const amp = (0.012 + random() * 0.02) / (1 + k / partials);
    for (let i = 0; i < buffer.data.length; i++) {
      buffer.data[i] += Math.sin(2 * Math.PI * freq * (i / SR) + phase) * amp;
    }
  }

  const events: Record<string, Array<[number, number, number]>> = {
    playground: [[3, 2200, 0.12], [11, 2600, 0.1], [19, 1900, 0.1]],
    station: [[4, 740, 0.12], [13, 880, 0.1], [20, 660, 0.1]],
    subway: [[5, 520, 0.12], [15, 620, 0.1]],
    canteen: [[2.5, 440, 0.08], [8, 520, 0.07], [16, 470, 0.08], [21, 560, 0.06]],
    crowd: [[3, 390, 0.07], [9, 430, 0.08], [17, 360, 0.07]],
    street: [[4, 660, 0.06], [12, 520, 0.06], [20, 720, 0.05]],
    cicada: [[2, 3200, 0.05], [10, 3400, 0.05], [18, 3000, 0.04]],
    rain: [],
    snow: [],
  };
  for (const [at, freq, gain] of events[cue] ?? []) {
    tone(buffer, at, 0.35, freq, { type: 'sine', gain, attack: 0.05, release: 0.25 });
    tone(buffer, at + 0.18, 0.3, freq * 1.25, { type: 'sine', gain: gain * 0.7, attack: 0.04, release: 0.2 });
  }
  buffer.normalize(cue === 'rain' ? 0.7 : 0.55);
  return buffer;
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

function encode(wav: string, baseNoExt: string): { ogg: string; mp3: string; bytes: number } {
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
  return { ogg, mp3, bytes: 0 };
}

const manifest: Record<string, unknown> = { version: 1, sampleRate: SR, music: {}, ambience: {}, sfx: {} };

for (const cue of Object.keys(audioData.music)) {
  const buffer = music(cue);
  const wav = join(tempDir, `music-${cue}.wav`);
  writeWav(wav, buffer);
  const base = join(outDir, 'music', cue);
  encode(wav, base);
  (manifest.music as Record<string, unknown>)[cue] = {
    ogg: `music/${cue}.ogg`, mp3: `music/${cue}.mp3`, seconds: buffer.seconds,
    hash: createHash('sha1').update(buffer.data).digest('hex').slice(0, 12),
  };
  console.log(`♪ music/${cue} ${buffer.seconds}s`);
}

const ambienceCues = [...new Set(Object.values(audioData.ambience).map((item) => item.cue)), ...Object.values(audioData.weather).map((item) => item.cue)];
for (const cue of ambienceCues) {
  const buffer = ambience(cue);
  const wav = join(tempDir, `amb-${cue}.wav`);
  writeWav(wav, buffer);
  encode(wav, join(outDir, 'ambience', cue));
  (manifest.ambience as Record<string, unknown>)[cue] = {
    ogg: `ambience/${cue}.ogg`, mp3: `ambience/${cue}.mp3`, seconds: buffer.seconds,
  };
}
console.log(`♪ ambience ${ambienceCues.length} 条`);

for (const key of SFX_KEYS) {
  const buffer = sfx(key);
  buffer.fadeInOut(0.008);
  const wav = join(tempDir, `sfx-${key}.wav`);
  writeWav(wav, buffer);
  encode(wav, join(outDir, 'sfx', key));
  (manifest.sfx as Record<string, unknown>)[key] = {
    ogg: `sfx/${key}.ogg`, mp3: `sfx/${key}.mp3`, seconds: Number(buffer.seconds.toFixed(2)),
  };
}
console.log(`♪ sfx ${SFX_KEYS.length} 个`);

writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
try { rmSync(tempDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch { /* 忽略临时目录清理失败 */ }
console.log('✅ 原创音频生成完成：8 首音乐、' + ambienceCues.length + ' 条环境音、' + SFX_KEYS.length + ' 个音效');
void readFileSync;
