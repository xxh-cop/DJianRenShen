/**
 * 音频设置与选曲规则：纯逻辑，不依赖 WebAudio / DOM。
 * 资源播放与总线在 game/Audio.ts。
 */
import type { GameState } from './types';

export const MUSIC_CUES = [
  'title', 'year1', 'year2', 'year3', 'year4', 'vista', 'heartbreak', 'farewell',
] as const;
export type MusicCue = (typeof MUSIC_CUES)[number];

export const SFX_KEYS = [
  'step_concrete', 'step_grass', 'step_wood', 'step_snow',
  'type', 'choice_hover', 'choice_confirm', 'stat_up', 'stat_down', 'title_unlock',
  'course_click', 'system_stuck', 'wind_final', 'sleepy', 'hr_pass', 'hr_fail', 'interview_tension',
  'door', 'train_arrive', 'subway_close', 'bike_bell', 'cat_meow', 'share_card', 'page_flip',
  'success', 'fail',
] as const;
export type SfxKey = (typeof SFX_KEYS)[number];

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
  vibration: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.8,
  music: 0.55,
  sfx: 0.7,
  ambience: 0.45,
  muted: false,
  vibration: true,
};

export const AUDIO_SETTINGS_KEY = 'dkey-life-audio-settings';

export function clampVolume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;
}

/** 合并旧存档 / 损坏字段；范围外音量夹到 0～1。 */
export function mergeAudioSettings(raw: unknown): AudioSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<AudioSettings>;
  return {
    master: clampVolume(input.master, DEFAULT_AUDIO_SETTINGS.master),
    music: clampVolume(input.music, DEFAULT_AUDIO_SETTINGS.music),
    sfx: clampVolume(input.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    ambience: clampVolume(input.ambience, DEFAULT_AUDIO_SETTINGS.ambience),
    muted: typeof input.muted === 'boolean' ? input.muted : DEFAULT_AUDIO_SETTINGS.muted,
    vibration: typeof input.vibration === 'boolean' ? input.vibration : DEFAULT_AUDIO_SETTINGS.vibration,
  };
}

/** 学年曲逐年加速：与 YEAR_SPEED 的“时光加速”呼应，但幅度更小，避免编曲失真。 */
export function musicRateForYear(year: number): number {
  return [1, 1.04, 1.08, 1.12][Math.max(0, Math.min(3, year - 1))] ?? 1;
}

export function isHeartbreak(state: Pick<GameState, 'attrs' | 'flags'> | null): boolean {
  return Boolean(state && (state.attrs.mood < 20 || state.flags.includes('heartbroken')));
}

/** 名场面 / 心碎 / 送别优先于学年曲。 */
export function resolveMusicCue(options: {
  screen: string;
  year: number;
  vista?: string | null;
  musicCue?: string | null;
  state?: Pick<GameState, 'attrs' | 'flags'> | null;
  ended?: boolean;
}): MusicCue {
  if (options.screen === 'farewell' || options.screen === 'ending' || options.ended) return 'farewell';
  if (options.screen === 'title' || options.screen === 'setup') return 'title';
  if (isHeartbreak(options.state ?? null)) return 'heartbreak';
  if (options.vista || options.musicCue) {
    const cue = options.musicCue && MUSIC_CUES.includes(options.musicCue as MusicCue)
      ? options.musicCue as MusicCue
      : 'vista';
    return cue === 'heartbreak' ? 'heartbreak' : cue;
  }
  return (`year${Math.max(1, Math.min(4, options.year))}`) as MusicCue;
}

/** 夜间降低人声 / 商业街类环境音，风声 / 雨声保持。 */
export function ambienceVolumeForTime(base: number, time: string, nightFactor = 0.55): number {
  return base * (time === 'night' ? nightFactor : 1);
}

/** 同 key 音效最小间隔；返回 true 表示本次应播放。 */
export function shouldPlaySfx(lastPlayed: number, now: number, minIntervalMs: number): boolean {
  return now - lastPlayed >= Math.max(0, minIntervalMs);
}

export const DEFAULT_SFX_INTERVALS: Partial<Record<SfxKey, number>> = {
  type: 55,
  step_concrete: 230,
  step_grass: 250,
  step_wood: 230,
  step_snow: 260,
  interview_tension: 500,
  choice_hover: 90,
};
