/**
 * 统一音频管理：音乐 / 环境音 / 音效三总线、交叉淡化、对话 ducking、
 * 手势解锁与按需加载。其他模块只调用 playSfx / unlock / setSettings。
 *
 * 使用 HTMLAudioElement 的 volume 实现总线音量，避免把媒体接入 WebAudio
 * 后还要处理跨域与 Safari 兼容性；AudioContext 只用于解锁/resume。
 */
import { bus, BUS } from '../bus';
import {
  AUDIO_SETTINGS_KEY,
  DEFAULT_SFX_INTERVALS,
  mergeAudioSettings,
  resolveMusicCue,
  shouldPlaySfx,
} from '../core/audio';
import type { AudioSettings, MusicCue, SfxKey } from '../core/audio';
import audioData from '../data/audio.json';
import { audioUrl } from '../core/assetUrl';

type AudioElement = HTMLAudioElement;
const FADE_MS = audioData.crossfadeMs;
const DUCK = audioData.ducking;

export class AudioManager {
  private context: AudioContext | null = null;
  private settings: AudioSettings;
  private unlocked = false;
  private music: AudioElement | null = null;
  private musicBase = 0;
  private ambience: AudioElement | null = null;
  private ambienceBase = 0;
  private weatherEl: AudioElement | null = null;
  private weatherBase = 0;
  private currentCue: MusicCue | null = null;
  private vistaCue: MusicCue | null = null;
  private currentAmbience = '';
  private currentWeather = '';
  private weather = 'clear';
  private year = 1;
  private sceneId = '';
  private time = 'day';
  private vista: string | null = null;
  private musicCue: string | null = null;
  private screen = 'title';
  private state: (NonNullable<Parameters<typeof resolveMusicCue>[0]['state']> & { titles?: string[] }) | null = null;
  private ended = false;
  private ducked = false;
  private readonly lastSfx = new Map<string, number>();
  private readonly cache = new Map<string, AudioElement>();
  private unlockPrompt: HTMLDivElement | null = null;
  private readonly offs: Array<() => void> = [];

  constructor() {
    this.settings = this.loadSettings();
    this.bindBus();
    this.bindLifecycle();
    // F1 I10：autotest 模式自动解锁 —— headless Edge 下没有 pointerdown/keydown
    // 触发 unlock，必须在 AudioManager 构造函数里强制解锁才能让音乐/环境音启动。
    if ((import.meta.env as any).MODE === 'autotest') {
      void this.autoUnlock();
    }
  }

  /** F1 I10：autotest 自动解锁，完整走通 context.resume + refreshMusic + refreshAmbience。 */
  private async autoUnlock(): Promise<void> {
    try {
      const AudioContextCtor = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        if (!this.context) this.context = new AudioContextCtor();
        await this.context.resume();
      }
      this.unlocked = true;
      this.refreshMusic(true);
      this.refreshAmbience(true);
      if (import.meta.env.DEV) console.log('[AudioManager] autotest autoUnlock 完成');
    } catch (err) {
      if (import.meta.env.DEV) console.warn('[AudioManager] autotest autoUnlock 失败：', err);
    }
  }

  /* ------------------------------ 设置 ------------------------------ */

  private loadSettings(): AudioSettings {
    try {
      return mergeAudioSettings(JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY) ?? 'null'));
    } catch {
      return { ...mergeAudioSettings(null) };
    }
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setSettings(patch: Partial<AudioSettings>): void {
    this.settings = mergeAudioSettings({ ...this.settings, ...patch });
    try {
      localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // 隐私模式 / 存储满时仅本次会话生效。
    }
    this.applyVolumes();
  }

  private volume(channel: number, base: number): number {
    if (this.settings.muted) return 0;
    return this.settings.master * channel * base;
  }

  private applyVolumes(): void {
    if (this.music) {
      this.music.volume = this.volume(this.settings.music, this.musicBase) * (this.ducked ? DUCK.retain : 1);
    }
    if (this.ambience) this.ambience.volume = this.volume(this.settings.ambience, this.ambienceBase);
    if (this.weatherEl) this.weatherEl.volume = this.volume(this.settings.ambience, this.weatherBase);
  }

  /* ------------------------------ 解锁 ------------------------------ */

  /** F0A：无论 unlocked 是否为 true，都 resume AudioContext + 重试 play 当前应播放的声道 + 关提示。 */
  async unlock(): Promise<void> {
    // 同步"先播一下"：在用户手势同步栈里，直接创建一个临时 Audio 元素调用 play()
    // 用来真正解除浏览器的自动播放策略拦截。必须同步触发，不能 await 任何东西。
    const poke = (): void => {
      try {
        const tmp = new Audio();
        tmp.src = audioUrl('sfx/choice_confirm', 'ogg');
        tmp.muted = true;
        void tmp.play().catch(() => { /* 忽略 */ });
        setTimeout(() => { tmp.pause(); tmp.src = ''; }, 500);
      } catch { /* 忽略 */ }
    };
    poke();

    try {
      const AudioContextCtor = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        if (!this.context) this.context = new AudioContextCtor();
        await this.context.resume();
      }
      this.unlocked = true;
      // F0A：无论之前有没有解锁，都尝试重新 play 当前声道
      void this.music?.play().catch(() => undefined);
      void this.ambience?.play().catch(() => undefined);
      void this.weatherEl?.play().catch(() => undefined);
      // 关提示
      this.hideUnlockPrompt();
      // 触发 refreshMusic / refreshAmbience（unlocked 状态变了）
      this.refreshMusic(true);
      this.refreshAmbience(true);
      // 移除 once 监听（我们手动管理，确认成功后再移除）
      window.removeEventListener('pointerdown', this.boundUnlock);
      window.removeEventListener('keydown', this.boundUnlock);
    } catch (err) {
      if (import.meta.env.DEV) console.warn(`[AudioManager.unlock] 失败：${err}`);
      this.showUnlockPrompt();
    }
  }

  private boundUnlock = (): void => { void this.unlock(); };

  private showUnlockPrompt(): void {
    if (this.unlockPrompt) return;
    const wrap = document.createElement('div');
    wrap.className = 'audio-unlock';
    wrap.innerHTML = `<span>🔇 浏览器拦截声音</span>`;
    const enableBtn = document.createElement('button');
    enableBtn.type = 'button';
    enableBtn.className = 'audio-unlock-action';
    enableBtn.textContent = '点击启用';
    enableBtn.addEventListener('click', () => void this.unlock());
    wrap.appendChild(enableBtn);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'audio-unlock-close';
    closeBtn.textContent = '×';
    closeBtn.title = '关闭提示（可到"更多 → 声音与手感"开声音）';
    closeBtn.addEventListener('click', () => this.hideUnlockPrompt());
    wrap.appendChild(closeBtn);
    document.getElementById('ui')?.appendChild(wrap);
    this.unlockPrompt = wrap;

    // B12：3 秒后自动收起为右上角小图标，避免遮挡标题页/开局设定面板
    window.setTimeout(() => {
      if (this.unlockPrompt?.isConnected && !this.unlocked) {
        this.unlockPrompt.classList.add('collapsed');
        // collapsed 状态下整点击启用声音
        this.unlockPrompt.addEventListener('click', () => void this.unlock(), { once: true });
      }
    }, 3000);
  }

  private hideUnlockPrompt(): void {
    // C8-3：hide 不再需要清 timer（timer 机制已移除）
    this.unlockPrompt?.remove();
    this.unlockPrompt = null;
  }

  private bindLifecycle(): void {
    // F0A：不用 once，用我们手动管理的 boundUnlock。
    // 成功解锁后在 unlock() 里手动 removeEventListener；
    // 失败则继续监听，下次手势再试。
    window.addEventListener('pointerdown', this.boundUnlock);
    window.addEventListener('keydown', this.boundUnlock);
    document.addEventListener('WeixinJSBridgeReady', this.boundUnlock, false);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.music?.pause();
        this.ambience?.pause();
        this.weatherEl?.pause();
      } else if (this.unlocked) {
        void this.music?.play().catch(() => undefined);
        void this.ambience?.play().catch(() => undefined);
        void this.weatherEl?.play().catch(() => undefined);
      }
    });
  }

  /* ------------------------------ 总线 ------------------------------ */

  private subscribe<K extends keyof typeof BUS>(key: K, handler: (payload: never) => void): void {
    const eventName = BUS[key];
    const wrapped = handler as (payload: unknown) => void;
    bus.on(eventName as never, wrapped as never);
    this.offs.push(() => bus.off(eventName as never, wrapped as never));
  }

  private bindBus(): void {
    this.subscribe('UI_SCREEN', (payload: { screen: string }) => {
      this.screen = payload.screen;
      this.ended = payload.screen === 'ending';
      this.refreshMusic();
    });
    this.subscribe('SCENE_START', (payload: { sceneId: string; year: number }) => {
      this.sceneId = payload.sceneId;
      this.year = payload.year;
      this.vista = null;
      this.musicCue = null;
      this.vistaCue = null;
      this.refreshMusic();
      this.refreshAmbience();
      this.playSceneOneShot(payload.sceneId);
    });
    this.subscribe('STATE_CHANGED', (payload: {
      state: NonNullable<AudioManager['state']>;
      changes: Array<{ key: string; delta: number }>;
    }) => {
      const prevTitles = this.state?.titles?.length ?? 0;
      this.state = payload.state;
      if (payload.changes.some((change) => change.delta > 0)) this.playSfx('stat_up');
      if (payload.changes.some((change) => change.delta < 0)) this.playSfx('stat_down');
      if ((payload.state.titles?.length ?? 0) > prevTitles) this.playSfx('title_unlock');
      this.refreshMusic();
    });
    this.subscribe('EVENT_START', () => this.setDucked(true));
    this.subscribe('EVENT_FEEDBACK', () => this.setDucked(true));
    this.subscribe('EVENT_END', () => this.setDucked(false));
    this.subscribe('MINIGAME_START', () => {
      this.setDucked(false);
      this.playSfx('page_flip');
    });
    this.subscribe('MINIGAME_END', (payload: { result: { outcome: string } }) => {
      const success = ['good', 'easy', 'pass'].includes(payload.result.outcome);
      this.playSfx(success ? 'success' : 'fail');
      this.vibrate(success ? 18 : [12, 30, 12]);
    });
    this.subscribe('HR_START', () => this.setDucked(false));
    this.subscribe('INTERVIEW_START', () => this.setDucked(false));
    this.subscribe('INTERVIEW_RESULT', (payload: { outcome: { passed?: boolean } | string }) => {
      const passed = typeof payload.outcome === 'object'
        ? payload.outcome.passed !== false
        : String(payload.outcome).includes('pass');
      this.playSfx(passed ? 'hr_pass' : 'hr_fail');
    });
    this.subscribe('GAME_ENDED', () => {
      this.ended = true;
      this.setDucked(false);
      this.refreshMusic(true);
    });
    this.subscribe('GAME_RESTART', () => {
      this.ended = false;
      this.vista = null;
      this.musicCue = null;
    });
  }

  /** RoadScene 在 mountScenery 时调用，补充时段 / 名场面 / 天气。 */
  setSceneContext(context: { time?: string; weather?: string; vista?: string | null; musicCue?: string | null }): void {
    if (context.time) this.time = context.time;
    if (context.weather) this.weather = context.weather;
    if (context.vista !== undefined) this.vista = context.vista;
    if (context.musicCue !== undefined && context.musicCue) {
      this.musicCue = context.musicCue;
      this.vistaCue = resolveMusicCue({
        screen: this.screen, year: this.year, vista: this.vista, musicCue: context.musicCue, state: this.state,
      });
    } else if (context.vista) {
      this.musicCue = null;
      this.vistaCue = 'vista';
    } else {
      this.musicCue = null;
      this.vistaCue = null;
    }
    this.refreshMusic();
    this.refreshAmbience();
  }

  /* ------------------------------ 音乐 ------------------------------ */

  private refreshMusic(immediate = false): void {
    const cue = resolveMusicCue({
      screen: this.screen,
      year: this.year,
      vista: this.vista,
      musicCue: this.musicCue,
      state: this.state,
      ...(this.vistaCue ? { musicCue: this.vistaCue, vista: 'active' } : {}),
      ended: this.ended,
    });
    if (cue === this.currentCue && this.music) return;
    this.currentCue = cue;
    if (!this.unlocked) return;
    const config = audioData.music[cue as keyof typeof audioData.music];
    if (config) void this.crossfadeMusic(cue, config.volume, immediate ? 0 : FADE_MS);
  }

  private async crossfadeMusic(cue: MusicCue, baseVolume: number, duration: number): Promise<void> {
    // 同一首正在播放时不重复加载，避免淡入淡出叠加。
    if (this.music?.dataset.cue === cue) return;
    const next = await this.load(`music/${cue}.ogg`, `music/${cue}.mp3`, true);
    if (!next || this.currentCue !== cue) return;
    next.dataset.cue = cue;
    const previous = this.music;
    next.loop = true;
    // T14：不再按 year 加速（musicRateForYear 已删），播放速度由音频本身决定
    next.volume = 0;
    this.music = next;
    this.musicBase = baseVolume;
    try {
      await next.play();
    } catch (err) {
      // F0A：只有 NotAllowedError 才是"浏览器自动播放策略"，才显示解锁提示
      // NotSupportedError / MediaError / 网络错误都是加载失败，静默降级
      const name = (err as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError') {
        this.showUnlockPrompt();
      } else if (import.meta.env.DEV) {
        console.warn(`[AudioManager.crossfadeMusic] play() 失败：${name || err}`);
      }
      return;
    }
    const target = this.volume(this.settings.music, baseVolume) * (this.ducked ? DUCK.retain : 1);
    const started = performance.now();
    const step = (): void => {
      const p = duration <= 0 ? 1 : Math.min(1, (performance.now() - started) / duration);
      if (this.music === next) next.volume = target * p;
      if (previous && previous !== next) previous.volume = target * (1 - p);
      if (p < 1) requestAnimationFrame(step);
      else if (previous && previous !== next) this.fadeOutElement(previous, 250);
    };
    requestAnimationFrame(step);
  }

  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    if (this.music) {
      const target = this.volume(this.settings.music, this.musicBase) * (ducked ? DUCK.retain : 1);
      this.fadeElement(this.music, target, ducked ? DUCK.fadeMs : DUCK.releaseMs);
    }
  }

  /* ------------------------------ 环境音 ------------------------------ */

  private refreshAmbience(immediate = false): void {
    if (!this.unlocked) return;
    const config = audioData.ambience[this.sceneId as keyof typeof audioData.ambience];
    const cue = config?.cue ?? 'campus';
    this.ambienceBase = (config?.volume ?? 0.35) * (this.time === 'night' ? 0.55 : 1);
    if (cue !== this.currentAmbience || immediate) {
      this.currentAmbience = cue;
      const previous = this.ambience;
      if (previous?.dataset.cue === cue) return;
      void this.crossfadeAmbience(cue, this.ambienceBase, previous, 'scene');
    } else if (this.ambience) {
      this.ambience.volume = this.volume(this.settings.ambience, this.ambienceBase);
    }

    const weatherConfig = audioData.weather[this.weather as 'rain' | 'snow'];
    const weatherCue = weatherConfig?.cue ?? '';
    if (weatherCue !== this.currentWeather) {
      const previous = this.weatherEl;
      this.currentWeather = weatherCue;
      if (weatherCue && weatherConfig) {
        this.weatherBase = weatherConfig.volume;
        void this.crossfadeAmbience(weatherCue, weatherConfig.volume, previous, 'weather');
      } else {
        this.weatherBase = 0;
        this.weatherEl = null;
        if (previous) this.fadeOutElement(previous);
      }
    }
  }

  private async crossfadeAmbience(
    cue: string,
    baseVolume: number,
    previous: AudioElement | null,
    kind: 'scene' | 'weather',
  ): Promise<void> {
    const audio = await this.load(`ambience/${cue}.ogg`, `ambience/${cue}.mp3`, true);
    if (!audio) return;
    if (audio.dataset.active === '1') return;
    audio.dataset.cue = cue;
    audio.loop = true;
    audio.volume = 0;
    try {
      // F0A：play() 成功后才标记 active，失败时不设，允许下次重试
      await audio.play();
      audio.dataset.active = '1';
    } catch (err) {
      const name = (err as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError') this.showUnlockPrompt();
      else if (import.meta.env.DEV) console.warn(`[AudioManager.crossfadeAmbience] play() 失败：${name || err}`);
      return;
    }
    if (kind === 'scene') {
      this.ambience = audio;
      this.ambienceBase = baseVolume;
    } else {
      this.weatherEl = audio;
      this.weatherBase = baseVolume;
    }
    const target = this.volume(this.settings.ambience, baseVolume);
    const started = performance.now();
    const step = (): void => {
      const p = Math.min(1, (performance.now() - started) / FADE_MS);
      audio.volume = target * p;
      if (previous) previous.volume = target * (1 - p);
      if (p < 1) requestAnimationFrame(step);
      else if (previous && previous !== audio) this.fadeOutElement(previous, 250);
    };
    requestAnimationFrame(step);
  }

  private fadeElement(audio: AudioElement, target: number, duration: number): void {
    const from = audio.volume;
    const started = performance.now();
    const step = (): void => {
      const p = Math.min(1, (performance.now() - started) / Math.max(1, duration));
      audio.volume = from + (target - from) * p;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private fadeOutElement(audio: AudioElement, duration = 500): void {
    const from = audio.volume;
    const started = performance.now();
    const step = (): void => {
      const p = Math.min(1, (performance.now() - started) / duration);
      audio.volume = from * (1 - p);
      if (p < 1) requestAnimationFrame(step);
      else { audio.pause(); audio.currentTime = 0; audio.dataset.active = '0'; }
    };
    requestAnimationFrame(step);
  }

  private playSceneOneShot(sceneId: string): void {
    const cues = audioData.sceneSfx[sceneId as keyof typeof audioData.sceneSfx];
    if (!cues || cues.length === 0) return;
    const cue = cues[Math.floor(Math.random() * cues.length)] as SfxKey;
    window.setTimeout(() => this.playSfx(cue), 500);
  }

  /* ------------------------------ 音效 ------------------------------ */

  /** F0A：用 assetUrl 拼正确地址；ogg 优先，失败自动重试 mp3；错误类型区分。 */
  private async load(ogg: string, mp3: string, loop = false): Promise<AudioElement | null> {
    const cached = this.cache.get(ogg);
    if (cached) return cached;

    const candidates = [
      { ext: 'ogg' as const, src: audioUrl(ogg.replace(/\.(ogg|mp3)$/, ''), 'ogg') },
      { ext: 'mp3' as const, src: audioUrl(mp3.replace(/\.(ogg|mp3)$/, ''), 'mp3') },
    ];

    for (let i = 0; i < candidates.length; i++) {
      const { src } = candidates[i];
      const audio = new Audio();
      audio.preload = 'auto';
      audio.loop = loop;
      try {
        await new Promise<void>((resolve, reject) => {
          const onCanPlay = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error(`MediaError ${audio.error?.code ?? '?'}`)); };
          const onTimeout = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, 8000);
          const cleanup = () => {
            audio.removeEventListener('canplaythrough', onCanPlay);
            audio.removeEventListener('error', onError);
            clearTimeout(onTimeout);
          };
          audio.addEventListener('canplaythrough', onCanPlay);
          audio.addEventListener('error', onError);
          audio.src = src;
          audio.load();
        });
        this.cache.set(ogg, audio);
        return audio;
      } catch (err) {
        const last = i === candidates.length - 1;
        // 开发模式下打印原因；正式构建静默降级
        if (import.meta.env.DEV) {
          console.warn(`[AudioManager.load] 加载失败：${src}，${err instanceof Error ? err.message : err}${last ? '（已尝试 ogg + mp3 都失败）' : ''}`);
        }
        if (last) return null;
      }
    }
    return null;
  }

  playSfx(key: SfxKey | string): void {
    if (!this.unlocked || this.settings.muted) return;
    const now = performance.now();
    const interval = DEFAULT_SFX_INTERVALS[key as SfxKey] ?? 45;
    if (!shouldPlaySfx(this.lastSfx.get(key) ?? -1e9, now, interval)) return;
    this.lastSfx.set(key, now);
    const config = audioData.sfx[key as keyof typeof audioData.sfx];
    if (!config) return;
    void this.load(`${config.file}.ogg`, `${config.file}.mp3`).then((audio) => {
      if (!audio) return;
      const clone = audio.cloneNode(true) as AudioElement;
      clone.volume = this.volume(this.settings.sfx, 'volume' in config ? config.volume ?? 0.7 : 0.7);
      clone.currentTime = 0;
      void clone.play().catch(() => undefined);
      clone.addEventListener('ended', () => { clone.src = ''; }, { once: true });
    });
  }

  playStep(surface: 'concrete' | 'grass' | 'wood' | 'snow'): void {
    this.playSfx(`step_${surface}`);
  }

  /**
   * 风景烟花：现场合成一声远远的闷响。
   * 0.9 秒白噪声，按 (1 - t)^3 衰减，低通从 420Hz 降到 90Hz；比光晚 0.12 秒；
   * 音量跟音效滑块走，静音 / 未解锁时不响。
   */
  playBoom(strength = 1): void {
    if (!this.unlocked || this.settings.muted) return;
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') return;
    const delay = 0.12;
    const duration = 0.9;
    const start = ctx.currentTime + delay;
    const frames = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, start);
    filter.frequency.exponentialRampToValueAtTime(90, start + duration);
    const gain = ctx.createGain();
    const peak = this.volume(this.settings.sfx, 0.55) * Math.max(0.15, Math.min(1.5, strength));
    const points = 64;
    const curve = new Float32Array(points);
    for (let i = 0; i < points; i++) {
      const t = i / (points - 1);
      curve[i] = peak * Math.pow(1 - t, 3);
    }
    gain.gain.setValueCurveAtTime(curve, start, duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  vibrate(pattern: number | number[]): void {
    if (!this.settings.vibration || this.settings.muted) return;
    try { navigator.vibrate?.(pattern); } catch { /* 不支持时忽略 */ }
  }

  destroy(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.music?.pause();
    this.ambience?.pause();
    this.weatherEl?.pause();
  }

  /** F1 I10：暴露调试状态供 playthrough/testHooks 检查音频是否真在播放。 */
  getDebugStatus(): {
    unlocked: boolean;
    muted: boolean;
    currentCue: MusicCue | null;
    music: { playing: boolean; paused: boolean; readyState: number; volume: number; src: string };
    ambience: { playing: boolean; paused: boolean; readyState: number; volume: number; src: string } | null;
    weather: { playing: boolean; paused: boolean; readyState: number; volume: number; src: string } | null;
    cacheSize: number;
  } {
    const snapshot = (el: AudioElement | null) => el
      ? { playing: !el.paused && !!(el.currentTime > 0), paused: el.paused, readyState: el.readyState, volume: el.volume, src: el.currentSrc || el.src }
      : { playing: false, paused: true, readyState: 0, volume: 0, src: '' };
    return {
      unlocked: this.unlocked,
      muted: this.settings.muted,
      currentCue: this.currentCue,
      music: snapshot(this.music),
      ambience: this.ambience ? snapshot(this.ambience) : null,
      weather: this.weatherEl ? snapshot(this.weatherEl) : null,
      cacheSize: this.cache.size,
    };
  }
}

export const audio = new AudioManager();

// F1 I10：autotest 模式下挂 AudioManager 到 window，供 testHooks / playthrough 检查音频状态
if ((import.meta.env as any).MODE === 'autotest') {
  (window as any).__dkeyAudio = audio;
}
