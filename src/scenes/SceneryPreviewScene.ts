import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { resolveSceneArt } from '../core/scenery';
import { parsePreviewParams, PREVIEW_OPTIONS } from '../core/preview';
import type { ScenerySeason, SceneryTime, SceneryWeather } from '../core/sceneryTypes';
import { sceneArtData, sceneDefs } from '../game/loadStory';
import { preloadScenery } from '../game/scenery/assets';
import { Scenery } from '../game/scenery/Scenery';
import { preloadCharacters } from '../game/characters/characterAssets';
import { NpcView } from '../game/characters/NpcView';
import { buildNpcSpawns } from '../core/characters';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

/** 独立预览：不读档、不调度事件、不修改 GameState。 */
export class SceneryPreviewScene extends Phaser.Scene {
  private scenery: Scenery | null = null;
  private distance = 200;
  private timeOfDay: SceneryTime = 'day';
  private season: ScenerySeason = 'autumn';
  private weather: SceneryWeather = 'clear';
  private sceneId = 'dorm';
  private vistaId = '';
  private info!: Phaser.GameObjects.Text;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private currentYear = 1;
  private npcViews: NpcView[] = [];
  private showNpcs = true;
  private portraitCheck = '';
  private portraitMood: 'calm' | 'smile' | 'awkward' | 'sad' = 'calm';

  constructor() {
    super('SceneryPreviewScene');
  }

  preload(): void {
    // 预览可遍历 24 场景与 1～4 学年，因此显式加载全部学年；
    // 正式游戏仍按学年懒加载，不在此处复用预览策略。
    for (let year = 1; year <= 4; year++) preloadScenery(this, year);
    preloadCharacters(this);
  }

  create(): void {
    const parsed = parsePreviewParams(location.search, Object.keys(sceneArtData.scenes));
    this.sceneId = parsed.sceneId;
    this.timeOfDay = parsed.time;
    this.season = parsed.season;
    this.weather = parsed.weather;
    const vistaParam = new URLSearchParams(location.search).get('vista') ?? '';
    this.vistaId = sceneArtData.vistas && vistaParam in sceneArtData.vistas ? vistaParam : '';
    this.cursors = this.input.keyboard!.createCursorKeys();

    // 角色 / 头像验收：?preview=characters&portrait=juan&mood=smile
    const params = new URLSearchParams(location.search);
    this.portraitCheck = params.get('portrait') ?? '';
    const moodParam = params.get('mood') ?? 'calm';
    this.portraitMood = (['calm', 'smile', 'awkward', 'sad'].includes(moodParam) ? moodParam : 'calm') as 'calm' | 'smile' | 'awkward' | 'sad';
    if (this.portraitCheck) this.showPortraitCheck();

    // 截图模式下不叠加调试文字，保证导出的是干净画面。
    const captureMode = params.get('capture');
    this.info = this.add.text(10, 8, '', { fontFamily: 'monospace', fontSize: '11px', color: '#f7f9ff', backgroundColor: '#1a1a24cc', padding: { x: 7, y: 5 } }).setDepth(100);
    if (captureMode) this.info.setVisible(false);
    else {
      this.add.text(10, GAME_HEIGHT - 48, '←/→ 平移 · T 时段 · S 季节 · W 天气 · [ ] 场景 · Y 学年 · N 路人', { fontFamily: FONT, fontSize: '11px', color: '#e6e9f2', backgroundColor: '#1a1a24cc', padding: { x: 6, y: 4 } }).setDepth(100);
    }
    if (parsed.invalid.length > 0) {
      this.add.text(GAME_WIDTH / 2, 54, `未知参数已回退：${parsed.invalid.join('，')}`, { fontFamily: FONT, fontSize: '11px', color: '#ffd76a', backgroundColor: '#252533cc' }).setOrigin(0.5).setDepth(100);
    }
    this.input.keyboard!.on('keydown-T', () => this.cycle('time', PREVIEW_OPTIONS.times));
    this.input.keyboard!.on('keydown-S', () => this.cycle('season', PREVIEW_OPTIONS.seasons));
    this.input.keyboard!.on('keydown-W', () => this.cycle('weather', PREVIEW_OPTIONS.weathers));
    this.input.keyboard!.on('keydown-LEFT', () => { this.distance = Math.max(0, this.distance - 100); });
    this.input.keyboard!.on('keydown-RIGHT', () => { this.distance += 100; });
    this.input.keyboard!.on('keydown-[', () => this.cycleScene(-1));
    this.input.keyboard!.on('keydown-]', () => this.cycleScene(1));
    this.input.keyboard!.on('keydown-Y', () => {
      this.currentYear = this.currentYear === 4 ? 1 : this.currentYear + 1;
      this.mount();
    });
    this.input.keyboard!.on('keydown-N', () => {
      this.showNpcs = !this.showNpcs;
      for (const view of this.npcViews) view.container.setVisible(this.showNpcs);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scenery?.destroy();
      for (const view of this.npcViews) view.destroy();
      this.npcViews = [];
    });
    this.mount();

    // 截图导出：?capture=1 导出当前画面；?capture=all 批量导出全部场景 × 四时段 + 六个名场面。
    const capture = captureMode;
    if (capture === 'all') void this.captureAll();
    else if (capture === '1') this.captureCurrent('current');
  }

  /** 在渲染完成后同步读取画布，避免依赖 preserveDrawingBuffer。 */
  private async captureCurrent(name: string, warmMs = 0): Promise<string> {
    // 雨雪 / 落叶 / 烟花都要跑一会儿才会出现，先预热再截。
    if (warmMs > 0) await new Promise((resolve) => setTimeout(resolve, warmMs));
    return new Promise((resolve) => {
      let frames = 0;
      const handler = (): void => {
        frames += 1;
        // 等两帧，确保新挂载的场景已经完成一次完整渲染。
        if (frames < 2) return;
        this.game.events.off(Phaser.Core.Events.POST_RENDER, handler);
        const dataUrl = this.game.canvas.toDataURL('image/png');
        const store = (window as unknown as { __sceneryCaptures?: Record<string, string> }).__sceneryCaptures ??= {};
        store[name] = dataUrl;
        this.game.canvas.dataset.previewCapture = name;
        resolve(dataUrl);
      };
      this.game.events.on(Phaser.Core.Events.POST_RENDER, handler);
    });
  }

  private async captureAll(): Promise<void> {
    const scenes = Object.keys(sceneArtData.scenes);
    const times = PREVIEW_OPTIONS.times;
    try {
      for (const sceneId of scenes) {
        for (const time of times) {
          this.sceneId = sceneId;
          this.vistaId = '';
          this.timeOfDay = time as SceneryTime;
          this.distance = 0;
          this.mount();
          await this.captureCurrent(`${sceneId}-${time}`, 300);
          this.game.canvas.dataset.previewCaptureProgress = `${sceneId}:${time}`;
        }
      }
      // 角色验收：NPC 密集场景 + 9 个专属 NPC 所在场景（白天 / 夜晚各一张）。
      const npcScenes = [
        'school_gate', 'dorm', 'playground', 'library', 'canteen',
        'train_station', 'shopping_street', 'convenience_store', 'exam_hall', 'job_fair',
      ];
      for (const sceneId of npcScenes) {
        for (const time of ['day', 'night']) {
          this.sceneId = sceneId;
          this.vistaId = '';
          this.timeOfDay = time as SceneryTime;
          this.weather = 'clear';
          this.distance = 0;
          this.mount();
          await this.captureCurrent(`npc-${sceneId}-${time}`, 500);
        }
      }
      for (const [vistaId, vista] of Object.entries(sceneArtData.vistas ?? {})) {
        const base = vista.base ?? scenes[0];
        this.sceneId = base;
        this.vistaId = vistaId;
        this.timeOfDay = (vista.time ?? 'day') as SceneryTime;
        this.weather = (vista.weather ?? 'clear') as SceneryWeather;
        this.season = (vista.season ?? this.season) as ScenerySeason;
        this.distance = 0;
        this.mount();
        // 名场面要截地标：把镜头推到地标刚好出现在画面中右的位置。
        const landmark = this.scenery?.layout.instances.find((item) => item.kind === 'landmark');
        this.distance = Math.max(0, (landmark?.x ?? 0) - 400);
        this.scenery?.update(this.distance);
        await this.captureCurrent(`vista-${vistaId}-${this.timeOfDay}`, 1300);
      }
    } catch (error) {
      // 导出失败也要让脚本拿到原因，而不是一直等到超时。
      this.game.canvas.dataset.previewCaptureError = String(error);
    }
    this.game.canvas.dataset.previewCaptureDone = '1';
  }

  update(_time: number, delta: number): void {
    const speed = 240 * delta / 1000;
    if (this.cursors.left.isDown) this.distance = Math.max(0, this.distance - speed);
    if (this.cursors.right.isDown) this.distance += speed;
    this.scenery?.update(this.distance);
    const stats = this.scenery?.getStats();
    const name = sceneDefs.find((item) => item.id === this.sceneId)?.name ?? this.sceneId;
    this.info.setText([
      `${this.sceneId} · ${name} · Y${this.currentYear} · ${this.timeOfDay} / ${this.season} / ${this.weather}`,
      `distance ${Math.round(this.distance)} · FPS ${stats?.fps ?? 0} · objects ${stats?.objects ?? 0} / 300 · chunks ${stats?.chunks ?? 0} · ${stats?.memoryMB ?? 0}MB`,
    ]);
    // 只读验收钩子：浏览器无法截图时也能核对实际渲染状态，不参与剧情或存档。
    Object.assign(this.game.canvas.dataset, {
      previewScene: this.sceneId,
      previewVista: this.vistaId,
      previewTime: this.timeOfDay,
      previewSeason: this.season,
      previewWeather: this.weather,
      previewYear: String(this.currentYear),
      previewObjects: String(stats?.objects ?? 0),
      previewChunks: String(stats?.chunks ?? 0),
      previewFps: String(stats?.fps ?? 0),
    });
  }

  /** 在预览画布上直接显示头像，便于截图核对，不经过剧情事件。 */
  private showPortraitCheck(): void {
    const key = `portrait-check-${this.portraitCheck}-${this.portraitMood}`;
    const url = `/assets/characters/portraits/${this.portraitCheck}-${this.portraitMood}.png`;
    if (this.textures.exists(key)) return;
    const image = new Image();
    image.onload = () => {
      if (!this.sys.isActive()) return;
      if (!this.textures.exists(key)) this.textures.addImage(key, image);
      this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, key).setDisplaySize(256, 256).setDepth(120);
      this.game.canvas.dataset.previewPortraitLoaded = '1';
      // 与批量截图相同：等 POST_RENDER 后再读 canvas，避免 preserveDrawingBuffer 导致黑图。
      void this.captureCurrent('portrait');
    };
    image.src = url;
  }

  private mountNpcs(config: ReturnType<typeof resolveSceneArt>): void {
    for (const view of this.npcViews) view.destroy();
    this.npcViews = [];
    if (!config.npc) return;
    const spawns = buildNpcSpawns({
      sceneId: this.sceneId,
      seed: 20261205,
      length: 4000,
      year: this.currentYear,
      season: this.season,
      weather: this.weather,
      profile: config.npc,
    });
    // 预览把 10 个不同外观直接排进可见窗口，便于逐一检查（不是正式刷怪坐标）。
    const random = spawns.filter((npc) => npc.kind === 'random').slice(0, 10);
    const fixed = spawns.filter((npc) => npc.kind === 'fixed');
    random.forEach((spawn, index) => {
      const view = new NpcView(this, spawn, 330);
      view.container.x = 54 + index * 52;
      view.container.setVisible(this.showNpcs);
      view.play(spawn.behavior === 'sit_read' || spawn.behavior === 'sit_phone' ? 'sit' : 'idle');
      this.npcViews.push(view);
    });
    for (const spawn of fixed) {
      const view = new NpcView(this, spawn, 330);
      view.container.x = 594;
      view.container.setVisible(this.showNpcs);
      view.play(spawn.behavior === 'sit_read' || spawn.behavior === 'sit_phone' ? 'sit' : 'idle');
      this.npcViews.push(view);
    }
  }

  private mount(): void {
    this.scenery?.destroy();
    this.scenery = null;
    const config = sceneArtData.scenes[this.sceneId];
    if (!config) return;
    // 预览与正式游戏一致：先按季节 / 名场面解析配置，再生成布局。
    const resolved = resolveSceneArt(config, {
      season: this.season,
      vista: this.vistaId || undefined,
      vistas: sceneArtData.vistas,
    });
    this.scenery = new Scenery(this, {
      config: resolved,
      length: 4000,
      seed: 20261205,
      year: this.currentYear,
      time: this.timeOfDay,
      weather: this.weather,
      season: this.season,
      vista: this.vistaId || undefined,
    });
    this.scenery.update(this.distance);
    this.mountNpcs(resolved);
  }

  private cycle<K extends 'time' | 'season' | 'weather'>(key: K, values: readonly string[]): void {
    const current = this[key] as string;
    const next = values[(values.indexOf(current) + 1) % values.length];
    (this[key] as string) = next;
    if (key === 'time') this.scenery?.setTime(next as SceneryTime);
    // 季节会改变树 / 地被 / 环境动态 / 天空色调，直接重新挂载。
    if (key === 'season') this.mount();
    if (key === 'weather') this.scenery?.setWeather(next as SceneryWeather);
  }

  private cycleScene(direction: number): void {
    const ids = Object.keys(sceneArtData.scenes);
    const index = ids.indexOf(this.sceneId);
    this.sceneId = ids[(index + direction + ids.length) % ids.length];
    this.mount();
  }
}
