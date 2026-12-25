import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';
import { characterAssetId } from '../../core/characters';
import { VIEW_STAY_SECONDS, type RoadView } from '../../core/views';
import { audio } from '../Audio';
import { createCharacterSprite } from '../characters/NpcView';
import { Fireworks } from './Fireworks';

export interface RoadViewSceneOptions {
  length: number;
  gender: string;
  year: number;
  yearText: string;
}

/** 天空贴图高度：盖到地面线附近。 */
const SKY_HEIGHT = 292;
/** 天空渐变深度：在 Scenery 云层（-97）之上、天际线（-80）之下。 */
const SKY_DEPTH = -96;
const STAR_COUNT = 90;
/** 站定超过这个时间开始高潮。 */
const CLIMAX_DELAY = 0.35;

/** 跟着路走的物件：每帧 x = Math.round(baseX - distance * factor)。 */
interface Mover {
  target: { x: number };
  factor: number;
  baseX: number;
}

interface LanternBob {
  obj: Phaser.GameObjects.Container;
  baseY: number;
  phase: number;
}

interface HousesPalette {
  tag: string;
  wall: string;
  eave: string;
  dark: string;
  litPercent: number;
  litA: string;
  litB: string;
}

interface CrowdPerson {
  baseX: number;
  y: number;
  head: number;
  color: number;
  factor: number;
  phase: number;
  dir: number;
  hasPhone: boolean;
}

/** 白天风景（樱花 / 银杏）配色与密度。 */
interface DayTheme {
  hills: [string, string];
  /** 树冠五档颜色：从暗到亮 */
  canopy: [string, string, string, string, string];
  trunk: string;
  /** 飘落花瓣 / 叶子的颜色（Graphics 用数值色） */
  petals: number[];
  /** 地上落层的总密度（每 px 颗数） */
  fallDensity: number;
  /** 每棵树脚额外堆多少片 */
  footPile: number;
}

const hexColor = (hex: string): number => Number.parseInt(hex.slice(1), 16);

const DAY_THEMES: Record<'cherry' | 'ginkgo', DayTheme> = {
  cherry: {
    hills: ['#d9bfd6', '#b7cfa6'],
    canopy: ['#b9506c', '#dd7f9c', '#f2a6bd', '#ffcfdc', '#fff0f4'],
    trunk: '#4a2f33',
    petals: ['#dd7f9c', '#f2a6bd', '#ffcfdc', '#fff0f4'].map(hexColor),
    fallDensity: 0.22,
    footPile: 7,
  },
  ginkgo: {
    hills: ['#e0ac74', '#c98d52'],
    canopy: ['#9c5f16', '#cf8a24', '#efb63c', '#ffd76a', '#fff0b4'],
    trunk: '#5a4128',
    petals: ['#cf8a24', '#efb63c', '#ffd76a', '#fff0b4'].map(hexColor),
    fallDensity: 0.62,
    footPile: 20,
  },
};

/** 一片飘落的花瓣 / 叶子 */
interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  phase: number;
  spin: number;
}

const PETAL_COUNT = 46;
const WIND_MAX = 300;
/** 停下后起风持续到第 6 秒 */
const WIND_STOP_SECONDS = 6;

function makeRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 风景路段渲染层：固定屏幕组 + 随路滚动组（每个物件带自己的 factor）。 */
export class RoadViewLayer {
  readonly view: RoadView;
  readonly length: number;
  readonly gender: string;
  readonly year: number;
  readonly yearText: string;
  private readonly scene: Phaser.Scene;
  /** 固定在屏幕上的东西 */
  private readonly fixed: Phaser.GameObjects.Container;
  /** 其余自己创建、需要在 destroy 时清理的对象 */
  private readonly owned: Phaser.GameObjects.GameObject[] = [];
  /** 跟着路走的东西（凡是看得见脚的——树、人、墙、灯笼杆——factor 一律为 1） */
  private readonly movers: Mover[] = [];
  private readonly textureKeys: string[] = [];
  private readonly lanterns: LanternBob[] = [];
  private fireworks: Fireworks | null = null;
  private glowKey = '';
  // 灯海（graduation lights）
  private stageGlow: Phaser.GameObjects.Image | null = null;
  private stageLights: Phaser.GameObjects.Graphics | null = null;
  private beamGfx: Phaser.GameObjects.Graphics | null = null;
  private readonly roommateGlows: Phaser.GameObjects.Image[] = [];
  private readonly backCrowd: CrowdPerson[] = [];
  private readonly frontCrowd: CrowdPerson[] = [];
  private backCrowdGfx: Phaser.GameObjects.Graphics | null = null;
  private frontCrowdGfx: Phaser.GameObjects.Graphics | null = null;
  private lightBoost = 0;
  // 樱花 / 银杏（白天）
  private dayTheme: DayTheme | null = null;
  private petalGfx: Phaser.GameObjects.Graphics | null = null;
  private petals: Petal[] = [];
  private wind: Petal[] = [];
  private windAccum = 0;
  private fxRng: () => number = makeRng(0x1b873593);
  private kite: Phaser.GameObjects.Image | null = null;
  private kiteBaseY = 40;
  private elapsed = 0;
  private stay = 0;
  private climax = false;
  private done = false;
  private destroyed = false;

  constructor(scene: Phaser.Scene, view: RoadView, options: RoadViewSceneOptions) {
    this.scene = scene;
    this.view = view;
    this.length = options.length;
    this.gender = options.gender;
    this.year = options.year;
    this.yearText = options.yearText;

    this.fixed = scene.add.container(0, 0).setScrollFactor(0).setDepth(SKY_DEPTH);
    this.drawSky();
    this.glowKey = this.createGlowTexture();
    if (view.kind === 'fireworks') this.buildFireworksNight();
    else if (view.kind === 'lights') this.buildLightsNight();
    else if (view.kind === 'cherry' || view.kind === 'ginkgo') this.buildDayView(view.kind);
  }

  private static textureSeq = 0;

  /** 画一张代码贴图并登记，destroy 时一并移除。 */
  private createCanvasTexture(
    width: number,
    height: number,
    tag: string,
    draw: (ctx: CanvasRenderingContext2D) => void,
  ): string | null {
    const key = `roadview-${this.view.kind}-${tag}-${RoadViewLayer.textureSeq++}`;
    const canvas = this.scene.textures.createCanvas(key, width, height);
    if (!canvas) return null;
    draw(canvas.getContext());
    canvas.refresh();
    this.textureKeys.push(key);
    return key;
  }

  /** 随路滚动的容器：整组共用一个 factor，每帧由 update 设置 x。 */
  private addMovingGroup(depth: number, factor: number, baseX = 0): Phaser.GameObjects.Container {
    const group = this.scene.add.container(baseX, 0).setScrollFactor(0).setDepth(depth);
    this.owned.push(group);
    this.movers.push({ target: group, factor, baseX });
    return group;
  }

  /** 光晕贴图：96×96 白色径向渐变，灯与烟花共用（ADD + tint 上色）。 */
  private createGlowTexture(): string {
    return this.createCanvasTexture(96, 96, 'glow', (ctx) => {
      const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.26)');
      gradient.addColorStop(0.65, 'rgba(255, 255, 255, 0.07)');
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 96, 96);
    }) ?? '';
  }

  /** 天空：竖直渐变 + 上半部分 90 颗 1px 星星。 */
  private drawSky(): void {
    const key = this.createCanvasTexture(GAME_WIDTH, SKY_HEIGHT, 'sky', (ctx) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, SKY_HEIGHT);
      if (this.view.kind === 'lights') {
        gradient.addColorStop(0, '#060818');
        gradient.addColorStop(0.5, '#101a44');
        gradient.addColorStop(1, '#33316e');
      } else if (this.view.kind === 'cherry') {
        gradient.addColorStop(0, '#7fb4dd');
        gradient.addColorStop(0.55, '#f0cfd8');
        gradient.addColorStop(1, '#ffe6d2');
      } else if (this.view.kind === 'ginkgo') {
        gradient.addColorStop(0, '#8fb6cf');
        gradient.addColorStop(0.5, '#f6d79c');
        gradient.addColorStop(1, '#ffb45e');
      } else {
        gradient.addColorStop(0, '#070a1c');
        gradient.addColorStop(0.45, '#15163a');
        gradient.addColorStop(0.78, '#3f1f42');
        gradient.addColorStop(1, '#7c3336');
      }
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, GAME_WIDTH, SKY_HEIGHT);

      if (this.view.kind === 'cherry' || this.view.kind === 'ginkgo') return;

      let seed = 0x9e3779b1;
      for (let i = 0; i < this.view.kind.length; i++) {
        seed = Math.imul(seed ^ this.view.kind.charCodeAt(i), 0x85ebca6b) >>> 0;
      }
      const next = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed;
      };
      const upper = Math.floor(SKY_HEIGHT / 2);
      for (let i = 0; i < STAR_COUNT; i++) {
        const x = next() % GAME_WIDTH;
        const y = next() % upper;
        const alpha = 0.35 + (next() % 60) / 100;
        ctx.fillStyle = `rgba(255, 244, 214, ${alpha.toFixed(2)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    });
    if (!key) return;
    const sky = this.scene.add.image(0, 0, key).setOrigin(0, 0);
    this.fixed.add(sky);
  }

  /** 除夕夜：远房、矮墙、压暗路面、灯笼、纸屑、父母、烟花。 */
  private buildFireworksNight(): void {
    if (!this.glowKey) return;
    this.buildDistantHouses({
      tag: 'houses',
      wall: '#241a30',
      eave: '#b9bfdc',
      dark: '#1a1326',
      litPercent: 62,
      litA: '#f0b45c',
      litB: '#ffe1a0',
    });
    this.buildLowWall();
    this.buildGroundShade(0x141a3c, 0.5);
    this.buildLanterns(this.glowKey);
    this.buildConfetti();
    this.buildParents();
    this.fireworks = new Fireworks(this.scene, this.glowKey, (strength) => audio.playBoom(strength));
  }

  /** 远处一排矮房子：480×96 贴图横向铺满，y=176，factor 0.25，深度 -79。 */
  private buildDistantHouses(palette: HousesPalette): void {
    const key = this.createCanvasTexture(480, 96, palette.tag, (ctx) => {
      let seed = 0x51ed270b;
      const next = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed;
      };
      const widths = [78, 104, 70, 96, 132];
      const heights = [78, 92, 68, 86, 96];
      let x = 0;
      widths.forEach((w, i) => {
        const h = heights[i];
        const topY = 96 - h;
        ctx.fillStyle = palette.wall;
        ctx.fillRect(x, topY, w, h);
        // 屋檐 3px 积雪
        ctx.fillStyle = palette.eave;
        ctx.fillRect(x, topY, w, 3);
        // 窗 5×6
        const cols = Math.max(1, Math.floor((w - 10) / 11));
        const rows = Math.max(1, Math.floor((h - 14) / 12));
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const lit = next() % 100 < palette.litPercent;
            ctx.fillStyle = lit ? (next() % 2 === 0 ? palette.litA : palette.litB) : palette.dark;
            ctx.fillRect(x + 6 + c * 11, topY + 8 + r * 12, 5, 6);
          }
        }
        x += w;
      });
    });
    if (!key) return;
    const group = this.addMovingGroup(-79, 0.25);
    const width = GAME_WIDTH + Math.ceil(this.length * 0.25) + 16;
    const tile = this.scene.add.tileSprite(0, 176, width, 96, key).setOrigin(0, 0);
    group.add(tile);
  }

  /** 楼之间的矮墙：y=250，高 22，墙头 5px 积雪，factor 1，深度 -60。 */
  private buildLowWall(): void {
    const group = this.addMovingGroup(-60, 1);
    const g = this.scene.add.graphics();
    const width = this.length + GAME_WIDTH + 240;
    g.fillStyle(0x2c2440, 1);
    g.fillRect(0, 250, width, 22);
    g.fillStyle(0xc3c9e4, 1);
    g.fillRect(0, 250, width, 5);
    group.add(g);
  }

  /** 路面压暗：y=270 以下盖一层，深度 -8。 */
  private buildGroundShade(color: number, alpha: number): void {
    const rect = this.scene.add
      .rectangle(0, 270, GAME_WIDTH, GAME_HEIGHT - 270, color, alpha)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(-8);
    this.owned.push(rect);
  }

  /** 灯笼：每 200px 一根竹竿，杆间垂线中点低 20px，线上四个红灯笼，上下轻晃 1px。 */
  private buildLanterns(glowKey: string): void {
    const lanternKey = this.createCanvasTexture(15, 22, 'lantern', (ctx) => {
      ctx.fillStyle = '#e8c06a';
      ctx.fillRect(4, 0, 7, 2);
      ctx.fillStyle = '#c8332b';
      ctx.fillRect(1, 2, 13, 18);
      ctx.fillRect(0, 5, 15, 12);
      ctx.fillStyle = '#e05a44';
      ctx.fillRect(3, 4, 2, 14);
      ctx.fillStyle = '#e8c06a';
      ctx.fillRect(4, 20, 7, 2);
    });
    if (!lanternKey) return;
    const group = this.addMovingGroup(-4, 1);
    const poleGap = 200;
    const poleTop = 176;
    const poleHeight = 118;
    const width = this.length + GAME_WIDTH + 200;
    const poleCount = Math.floor(width / poleGap) + 1;
    const lines = this.scene.add.graphics();
    for (let i = 0; i <= poleCount; i++) {
      const px = i * poleGap;
      // 竹竿（y=176，高 118，宽 3）
      lines.fillStyle(0x4a5738, 1);
      lines.fillRect(px - 1, poleTop, 3, poleHeight);
      if (i === poleCount) break;
      // 两根之间垂一条线，中间低 20px
      lines.lineStyle(1, 0x4a3d52, 0.9);
      let prevX = px;
      let prevY = poleTop;
      for (let seg = 1; seg <= 12; seg++) {
        const t = seg / 12;
        const nx = px + poleGap * t;
        const ny = poleTop + 80 * t * (1 - t);
        lines.lineBetween(prevX, prevY, nx, ny);
        prevX = nx;
        prevY = ny;
      }
      // 线上挂四个 15×22 的红灯笼，背后一团橙红光晕
      for (const t of [0.2, 0.4, 0.6, 0.8]) {
        const lx = px + poleGap * t;
        const hangY = poleTop + 80 * t * (1 - t) + 2;
        const lantern = this.scene.add.container(lx, hangY);
        const glow = this.scene.add
          .image(0, 11, glowKey)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xff6a3a)
          .setDisplaySize(72, 72)
          .setAlpha(0.6);
        const body = this.scene.add.image(0, 0, lanternKey).setOrigin(0.5, 0);
        lantern.add([glow, body]);
        group.add(lantern);
        this.lanterns.push({ obj: lantern, baseY: hangY, phase: lx * 0.05 + (i % 2) * 1.7 });
      }
    }
    group.add(lines);
    group.sendToBack(lines);
  }

  /** 地上撒红纸屑：y 296～344，2～3px 宽、1px 高，factor 1。 */
  private buildConfetti(): void {
    const group = this.addMovingGroup(1, 1);
    const g = this.scene.add.graphics();
    const width = this.length + GAME_WIDTH + 240;
    const colors = [0xc0392b, 0xd94f3d, 0xe2684e, 0xa93226, 0xe04a3a];
    let seed = 0x1b873593;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    const count = Math.floor(width / 7);
    for (let i = 0; i < count; i++) {
      const x = next() % width;
      const y = 296 + (next() % 49);
      const w = 2 + (next() % 2);
      g.fillStyle(colors[next() % colors.length], 0.9);
      g.fillRect(x, y, w, 1);
    }
    group.add(g);
  }

  /** 父母站在 x=396 / x=424，y=320，factor 1，深度 628。 */
  private buildParents(): void {
    const group = this.addMovingGroup(628, 1);
    const father = createCharacterSprite(this.scene, characterAssetId('father', this.gender, this.year));
    father.setPosition(396, 320);
    const mother = createCharacterSprite(this.scene, characterAssetId('mother', this.gender, this.year));
    mother.setPosition(424, 320);
    group.add([father, mother]);
  }

  /** 毕业那晚的操场：远房、压暗路面、舞台、灯束、人群、室友。 */
  private buildLightsNight(): void {
    this.buildDistantHouses({
      tag: 'houses-lights',
      wall: '#131938',
      eave: '#232c58',
      dark: '#0a0f24',
      litPercent: 24,
      litA: '#f0c878',
      litB: '#7f93d8',
    });
    this.buildGroundShade(0x0a0f2a, 0.62);
    this.buildStage();
    this.buildBeams();
    this.buildRoommates();
    this.buildCrowd();
  }

  /** 舞台：factor 0.35，深度 -60，中心 x=430。 */
  private buildStage(): void {
    const group = this.addMovingGroup(-60, 0.35, 430);
    const glow = this.scene.add
      .image(0, 184, this.glowKey)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0x8a6cff)
      .setDisplaySize(430, 260)
      .setAlpha(0.5);
    group.add(glow);
    this.stageGlow = glow;

    const gfx = this.scene.add.graphics();
    // 屏幕支架
    gfx.fillStyle(0x1a2040, 1);
    gfx.fillRect(-96, 238, 5, 32);
    gfx.fillRect(91, 238, 5, 32);
    // 大屏 262×108，中心 y=184：3px 边框 0x4a5488 + 深色底
    gfx.fillStyle(0x4a5488, 1);
    gfx.fillRect(-131, 130, 262, 108);
    gfx.fillStyle(0x121735, 1);
    gfx.fillRect(-128, 133, 256, 102);
    // 上半 0x2a2370、下半 0x6a3f9c
    gfx.fillStyle(0x2a2370, 1);
    gfx.fillRect(-128, 133, 256, 51);
    gfx.fillStyle(0x6a3f9c, 1);
    gfx.fillRect(-128, 184, 256, 51);
    // 两侧灯架（x 偏 ±156）
    for (const side of [-156, 156]) {
      gfx.fillStyle(0x2a3260, 1);
      gfx.fillRect(side - 1, 136, 2, 76);
    }
    group.add(gfx);

    const title = this.scene.add
      .text(0, 172, '毕业快乐', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '34px',
        fontStyle: 'bold',
        color: '#fff3d6',
      })
      .setOrigin(0.5);
    const sub = this.scene.add
      .text(0, 212, '江州大学 2026', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '16px',
        color: '#e6dcff',
      })
      .setOrigin(0.5);
    group.add([title, sub]);

    // 灯架上的 5 盏灯每帧按亮度重画
    const lights = this.scene.add.graphics();
    group.add(lights);
    this.stageLights = lights;
  }

  /** 灯束：三道从舞台射向天空的梯形，深度 -52，ADD，左右慢慢摆 ±90px。 */
  private buildBeams(): void {
    const group = this.addMovingGroup(-52, 0.35, 430);
    const gfx = this.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    group.add(gfx);
    this.beamGfx = gfx;
  }

  /** 三个室友：lin、chen、juan 站在 x=330 / 362 / 394，y=320，背后一团淡蓝光。 */
  private buildRoommates(): void {
    const group = this.addMovingGroup(628, 1);
    const mates: Array<[string, number]> = [
      ['lin', 330],
      ['chen', 362],
      ['juan', 394],
    ];
    for (const [id, x] of mates) {
      const glow = this.scene.add
        .image(x, 296, this.glowKey)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0x9fc7ff)
        .setDisplaySize(70, 70)
        .setAlpha(0.35);
      group.add(glow);
      this.roommateGlows.push(glow);
      const sprite = createCharacterSprite(this.scene, characterAssetId(id, this.gender, this.year));
      sprite.setPosition(x, 320);
      group.add(sprite);
    }
  }

  /** 人群：只建两个 Graphics（后排深度 -7、前排深度 690），位置用固定伪随机数预计算。 */
  private buildCrowd(): void {
    let seed = 0x6d2b79f5;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const rows = [
      { y: 250, spacing: 8, head: 4, color: 0x161c3c, factor: 0.9 },
      { y: 262, spacing: 10, head: 5, color: 0x10152f, factor: 0.95 },
      { y: 277, spacing: 14, head: 7, color: 0x0b0f24, factor: 1 },
    ];
    for (const row of rows) {
      const end = this.length * row.factor + GAME_WIDTH + row.spacing;
      for (let bx = -row.spacing; bx <= end; bx += row.spacing) {
        this.backCrowd.push({
          baseX: bx + (rand() - 0.5) * row.spacing * 0.5,
          y: row.y,
          head: row.head,
          color: row.color,
          factor: row.factor,
          phase: rand() * Math.PI * 2,
          dir: rand() < 0.5 ? -1 : 1,
          hasPhone: rand() < 0.32,
        });
      }
    }
    // 最前面一排：y=338，间隔 34px，头 14px，颜色 0x05070f，factor 1.15
    const frontHead = 14;
    const frontSpacing = 34;
    const frontFactor = 1.15;
    const frontEnd = this.length * frontFactor + GAME_WIDTH + frontSpacing;
    for (let bx = -frontSpacing; bx <= frontEnd; bx += frontSpacing) {
      const baseX = bx + (rand() - 0.5) * frontSpacing * 0.3;
      // 场景 x 312～412 是室友，空出来
      if (baseX >= 312 && baseX <= 412) continue;
      this.frontCrowd.push({
        baseX,
        y: 338,
        head: frontHead,
        color: 0x05070f,
        factor: frontFactor,
        phase: rand() * Math.PI * 2,
        dir: rand() < 0.5 ? -1 : 1,
        hasPhone: rand() < 0.45,
      });
    }
    this.backCrowdGfx = this.scene.add.graphics().setDepth(-7).setScrollFactor(0);
    this.frontCrowdGfx = this.scene.add.graphics().setDepth(690).setScrollFactor(0);
    this.owned.push(this.backCrowdGfx, this.frontCrowdGfx);
  }

  /** 手机灯：白色小方块加两层淡光，随时间左右晃（停下来后更齐、更大）。 */
  private drawPhone(
    g: Phaser.GameObjects.Graphics,
    p: CrowdPerson,
    x: number,
    boost: number,
    size: number,
  ): void {
    const lit = p.hasPhone ? 1 : boost;
    if (lit <= 0.02) return;
    const alpha = lit * (0.55 + 0.45 * boost);
    const amp = 1.2 + 2.4 * boost;
    // 停下来后相位趋同 -> 晃得更齐
    const phase = p.phase * (1 - boost) + 0.6 * boost;
    const sway = Math.sin(this.elapsed * 2.4 + phase) * amp;
    const px = x + p.dir * p.head * 1.1 + sway;
    const py = p.y - p.head * 1.2;
    g.fillStyle(0xffffff, alpha * 0.12);
    g.fillCircle(px, py, size * 2.8);
    g.fillStyle(0xffffff, alpha * 0.26);
    g.fillCircle(px, py, size * 1.5);
    g.fillStyle(0xffffff, Math.min(1, alpha + 0.1));
    g.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), size, size);
  }

  /** 每帧重画整片人群（不给每个人建对象）。 */
  private drawCrowd(distance: number): void {
    const boost = this.lightBoost;
    const back = this.backCrowdGfx;
    if (back) {
      back.clear();
      for (const p of this.backCrowd) {
        const x = Math.round(p.baseX - distance * p.factor);
        if (x < -24 || x > GAME_WIDTH + 24) continue;
        back.fillStyle(p.color, 1);
        back.fillCircle(x, p.y, p.head / 2);
        back.fillRect(x - p.head * 1.1, p.y + p.head * 0.4, p.head * 2.2, p.head * 2.4);
        this.drawPhone(back, p, x, boost, p.head >= 7 ? 3 : 2);
      }
    }
    const front = this.frontCrowdGfx;
    if (front) {
      front.clear();
      for (const p of this.frontCrowd) {
        const x = Math.round(p.baseX - distance * p.factor);
        if (x < -30 || x > GAME_WIDTH + 30) continue;
        // 屏幕 x 146～226 是主角，空出来
        if (x > 146 - p.head * 0.6 && x < 226 + p.head * 0.6) continue;
        front.fillStyle(p.color, 1);
        // 只露出头和手：头 + 肩，靠画面底部裁掉下半身
        front.fillCircle(x, p.y, p.head / 2);
        front.fillRect(x - p.head * 0.95, p.y + p.head * 0.4, p.head * 1.9, 360 - (p.y + p.head * 0.4));
        // 举起的手
        const handY = p.y - p.head * 0.9;
        front.fillRect(x + p.dir * p.head * 0.5, handY, 4, 14);
        this.drawPhone(front, p, x, boost, 4);
      }
    }
  }

  /** 灯海每帧：舞台灯、灯束、室友光晕随停下进度变亮，并重画人群。 */
  private updateLights(distance: number): void {
    const boost = this.lightBoost;
    this.stageGlow?.setAlpha(0.5 + 0.3 * boost);
    if (this.stageLights) {
      const g = this.stageLights;
      g.clear();
      const alpha = 0.45 + 0.55 * boost;
      for (const side of [-156, 156]) {
        for (let i = 0; i < 5; i++) {
          const ly = 142 + i * 13;
          g.fillStyle(0xfff3d6, 0.16 * (0.4 + boost));
          g.fillCircle(side, ly, 6);
          g.fillStyle(0xfff3d6, alpha);
          g.fillRect(side - 3, ly - 3, 6, 6);
        }
      }
    }
    if (this.beamGfx) {
      const g = this.beamGfx;
      g.clear();
      const colors = [0x7ab8ff, 0xff9ad0, 0xffe0a0];
      const origins = [-90, 0, 90];
      for (let i = 0; i < 3; i++) {
        const sway = Math.sin(this.elapsed * 0.8 + i * 1.1) * 90;
        const topX = origins[i] + sway;
        g.fillStyle(colors[i], 0.1 + 0.12 * boost);
        g.fillPoints([
          { x: origins[i] - 10, y: 132 },
          { x: origins[i] + 10, y: 132 },
          { x: topX + 52, y: -16 },
          { x: topX - 52, y: -16 },
        ], true);
      }
    }
    for (const glow of this.roommateGlows) glow.setAlpha(0.3 + 0.4 * boost);
    this.drawCrowd(distance);
  }

  /* ------------------------------ 白天路边风景：樱花 / 银杏 ------------------------------ */

  private buildDayView(kind: 'cherry' | 'ginkgo'): void {
    const theme = DAY_THEMES[kind];
    this.dayTheme = theme;
    this.buildDistantHills(theme);
    this.buildTrees(theme);
    this.buildFallenLayer(theme);
    this.buildCanopyOverhang(theme);
    if (kind === 'cherry') {
      this.buildKite();
      this.buildOnlookers();
    } else {
      this.buildSunRays();
    }
    this.buildPetals(theme);
  }

  /** 两层淡淡的远山：factor 0.12，深度 -79，底边接到 y=270。 */
  private buildDistantHills(theme: DayTheme): void {
    const layers = [
      { tag: 'hill-far', color: theme.hills[0], height: 92, base: 46, amp: 22, freqB: 2, phase: 0.6, alpha: 0.8 },
      { tag: 'hill-near', color: theme.hills[1], height: 68, base: 34, amp: 15, freqB: 3, phase: 2.1, alpha: 0.88 },
    ];
    for (const layer of layers) {
      const key = this.createCanvasTexture(480, layer.height, layer.tag, (ctx) => {
        ctx.fillStyle = layer.color;
        for (let x = 0; x < 480; x += 4) {
          const t = (x / 480) * Math.PI * 2;
          const top = layer.height
            - layer.base
            - Math.sin(t + layer.phase) * layer.amp
            - Math.sin(t * layer.freqB + layer.phase * 1.7) * layer.amp * 0.45;
          const y = Math.max(0, Math.round(top));
          ctx.fillRect(x, y, 4, layer.height - y);
        }
      });
      if (!key) return;
      const group = this.addMovingGroup(-79, 0.12);
      const width = GAME_WIDTH + Math.ceil(this.length * 0.12) + 480;
      const tile = this.scene.add.tileSprite(0, 270 - layer.height, width, layer.height, key)
        .setOrigin(0, 0)
        .setAlpha(layer.alpha);
      group.add(tile);
    }
  }

  /** 种两排大树：后排 104px / 0.72 / 底 y=278，前排 148px / 1.06 / 底 y=300。 */
  private buildTrees(theme: DayTheme): void {
    const keys: string[] = [];
    for (let variant = 0; variant < 3; variant++) {
      const key = this.createCanvasTexture(180, 210, `tree-${variant}`, (ctx) => {
        this.drawTreeTexture(ctx, theme, variant);
      });
      if (key) keys.push(key);
    }
    if (keys.length === 0) return;
    const back = this.addMovingGroup(588, 1);
    const backEnd = this.length + GAME_WIDTH + 104;
    for (let i = 0, bx = -30; bx <= backEnd; bx += 104, i++) {
      const tree = this.scene.add.image(bx, 278, keys[i % keys.length])
        .setOrigin(0.5, 1)
        .setScale(0.72)
        .setAlpha(0.86);
      back.add(tree);
    }
    const front = this.addMovingGroup(610, 1);
    const frontEnd = this.length + GAME_WIDTH + 148;
    for (let i = 0, bx = 36; bx <= frontEnd; bx += 148, i++) {
      const tree = this.scene.add.image(bx, 300, keys[(i + 1) % keys.length])
        .setOrigin(0.5, 1)
        .setScale(1.06);
      front.add(tree);
    }
  }

  /** 4px 方块画 180×210 的树：树干 y=96 到底、根部变粗、两个杈、8 圆树冠左上亮右下暗。 */
  private drawTreeTexture(ctx: CanvasRenderingContext2D, theme: DayTheme, variant: number): void {
    const rng = makeRng(0xc0ffee + variant * 7919);
    const cell = 4;
    const cols = 45;
    const rows = 53;
    const layout: Array<[number, number, number]> = [
      [90, 34, 30],
      [58, 50, 30],
      [122, 50, 30],
      [44, 78, 26],
      [136, 78, 26],
      [72, 90, 27],
      [108, 90, 27],
      [90, 64, 34],
    ];
    const blobs = layout.map(([x, y, r]) => ({
      x: x + (rng() - 0.5) * 12,
      y: y + (rng() - 0.5) * 10,
      r: r + (rng() - 0.5) * 7,
    }));
    const branches: Array<[number, number, number, number]> = [
      [90, 100, 64, 62],
      [90, 100, 116, 62],
    ];
    const inBranch = (x: number, y: number): boolean => {
      for (const [x1, y1, x2, y2] of branches) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
        const halfWidth = 4.5 * (1 - t * 0.5);
        if (Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) <= halfWidth) return true;
      }
      return false;
    };
    const hash = (x: number, y: number): number => {
      const v = Math.sin(x * 12.9898 + y * 78.233 + variant * 3.17) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let row = 0; row < rows; row++) {
      const y = row * cell + cell / 2;
      for (let col = 0; col < cols; col++) {
        const x = col * cell + cell / 2;
        if ((y >= 96 && Math.abs(x - 90) <= 4 + Math.max(0, y - 186) * 0.42) || inBranch(x, y)) {
          ctx.fillStyle = theme.trunk;
          ctx.fillRect(col * cell, row * cell, cell, cell);
          continue;
        }
        let inside = false;
        for (const blob of blobs) {
          const d = Math.hypot(x - blob.x, y - blob.y);
          if (d <= blob.r - 5) {
            inside = true;
            break;
          }
          if (d <= blob.r && hash(col, row) > 0.38) {
            inside = true;
            break;
          }
        }
        if (!inside) continue;
        const nx = Math.min(1, Math.max(0, (x - 14) / 152));
        const ny = Math.min(1, Math.max(0, (y - 2) / 118));
        const light = 1 - (0.62 * nx + 0.38 * ny) + (hash(col + 7, row + 3) - 0.5) * 0.26;
        const level = Math.max(0, Math.min(4, Math.floor(light * 5)));
        ctx.fillStyle = theme.canopy[level]!;
        ctx.fillRect(col * cell, row * cell, cell, cell);
      }
    }
  }

  /** 地上已经落了一层：樱花薄、银杏厚，越靠近树脚越厚。 */
  private buildFallenLayer(theme: DayTheme): void {
    const group = this.addMovingGroup(2, 1);
    const g = this.scene.add.graphics();
    const width = this.length + GAME_WIDTH + 240;
    const rng = makeRng(theme === DAY_THEMES.cherry ? 0x51ed270b : 0x27d4eb2f);
    const pickColor = (): number => theme.petals[Math.floor(rng() * theme.petals.length)]!;
    const dot = (x: number, y: number, alpha = 0.8): void => {
      g.fillStyle(pickColor(), alpha * (0.75 + rng() * 0.25));
      g.fillRect(Math.round(x), Math.round(y), 2 + (rng() < 0.35 ? 1 : 0), 1 + (rng() < 0.25 ? 1 : 0));
    };
    const count = Math.floor(width * theme.fallDensity);
    for (let i = 0; i < count; i++) {
      const band = rng();
      const y = band < 0.3
        ? 272 + rng() * 18
        : band < 0.68
          ? 288 + rng() * 26
          : 276 + rng() * 82;
      dot(rng() * width, y);
    }
    const pile = (spacing: number, baseY: number, offset: number): void => {
      for (let bx = offset; bx <= width; bx += spacing) {
        for (let i = 0; i < theme.footPile; i++) {
          dot(bx + (rng() - 0.5) * 54, baseY - 6 + rng() * 18, 0.9);
        }
      }
    };
    pile(104, 278, -30);
    pile(148, 300, 36);
    group.add(g);
  }

  /** 画面上沿探进来的花枝：高 84，factor 1.15，深度 700。 */
  private buildCanopyOverhang(theme: DayTheme): void {
    const width = 280;
    const height = 84;
    const key = this.createCanvasTexture(width, height, 'canopy', (ctx) => {
      const rng = makeRng(theme === DAY_THEMES.cherry ? 0x7f4a7c15 : 0x2545f491);
      const cell = 4;
      const cols = width / cell;
      const rows = Math.ceil(height / cell);
      const clusters = Array.from({ length: 12 }, () => ({
        x: 20 + rng() * (width - 40),
        y: rng() * 46,
        r: 12 + rng() * 13,
        tone: 1 + Math.floor(rng() * 3),
      }));
      const branches: Array<[number, number, number, number]> = [
        [38, -4, 70, 62],
        [126, -4, 100, 54],
        [186, -4, 214, 64],
        [252, -4, 232, 44],
      ];
      const inBranch = (x: number, y: number): boolean => {
        for (const [x1, y1, x2, y2] of branches) {
          const dx = x2 - x1;
          const dy = y2 - y1;
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
          const half = 2.6 * (1 - t * 0.5);
          if (Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) <= half) return true;
        }
        return false;
      };
      const hash = (x: number, y: number): number => {
        const v = Math.sin(x * 91.7 + y * 37.3) * 43758.5453;
        return v - Math.floor(v);
      };
      for (let row = 0; row < rows; row++) {
        const y = row * cell + cell / 2;
        for (let col = 0; col < cols; col++) {
          const x = col * cell + cell / 2;
          let painted = false;
          for (const cluster of clusters) {
            const dx = (x - cluster.x) / cluster.r;
            const dy = (y - cluster.y) / cluster.r;
            const d = Math.hypot(dx, dy);
            if (d > 1) continue;
            if (d > 0.72 && hash(col, row) < 0.3) continue;
            const v = cluster.tone
              + (0.35 - (dx * 0.3 + dy * 0.3)) * 1.6
              + (hash(col + 5, row + 2) - 0.5) * 1.4;
            const level = Math.max(0, Math.min(4, Math.round(v)));
            ctx.fillStyle = theme.canopy[level]!;
            ctx.fillRect(col * cell, row * cell, cell, cell);
            painted = true;
            break;
          }
          if (painted) continue;
          if (inBranch(x, y)) {
            ctx.fillStyle = theme.trunk;
            ctx.fillRect(col * cell, row * cell, cell, cell);
          }
        }
      }
    });
    if (!key) return;
    const group = this.addMovingGroup(700, 1.15);
    const tileWidth = GAME_WIDTH + Math.ceil(this.length * 1.15) + width;
    const tile = this.scene.add.tileSprite(0, 0, tileWidth, height, key).setOrigin(0, 0);
    group.add(tile);
  }

  /** 樱花：天上慢慢晃的风筝（x=470，y=40，factor 0.08）。 */
  private buildKite(): void {
    const key = this.createCanvasTexture(36, 78, 'kite', (ctx) => {
      ctx.fillStyle = '#d9536a';
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(32, 18);
      ctx.lineTo(18, 36);
      ctx.lineTo(4, 18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(18, 6);
      ctx.lineTo(26, 18);
      ctx.lineTo(18, 30);
      ctx.lineTo(10, 18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#7a3440';
      ctx.fillRect(17, 0, 2, 36);
      ctx.fillRect(4, 17, 28, 2);
      ctx.strokeStyle = '#7a3440';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(18, 36);
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        ctx.lineTo(18 + Math.sin(t * 6.2) * 7, 36 + t * 40);
      }
      ctx.stroke();
      ctx.fillStyle = '#ffd76a';
      ctx.fillRect(10, 52, 7, 4);
      ctx.fillRect(20, 64, 7, 4);
    });
    if (!key) return;
    const group = this.addMovingGroup(-70, 0.08, 470);
    const kite = this.scene.add.image(0, 40, key).setOrigin(0.5, 18 / 78);
    group.add(kite);
    this.kite = kite;
    this.kiteBaseY = 40;
  }

  /** 樱花：老陈和小林站在 x=330 / 366，y=320。 */
  private buildOnlookers(): void {
    const group = this.addMovingGroup(628, 1);
    const chen = createCharacterSprite(this.scene, characterAssetId('chen', this.gender, this.year));
    chen.setPosition(330, 320);
    const lin = createCharacterSprite(this.scene, characterAssetId('lin', this.gender, this.year));
    lin.setPosition(366, 320);
    group.add([chen, lin]);
  }

  /** 银杏：四道斜着的阳光，0xffe2a4，ADD，很淡。 */
  private buildSunRays(): void {
    const gfx = this.scene.add.graphics().setDepth(695).setScrollFactor(0).setBlendMode(Phaser.BlendModes.ADD);
    const beams = [
      { x: 96, width: 30, slant: 150 },
      { x: 236, width: 42, slant: 170 },
      { x: 372, width: 26, slant: 130 },
      { x: 508, width: 36, slant: 160 },
    ];
    for (const beam of beams) {
      gfx.fillStyle(0xffe2a4, 0.07);
      gfx.fillPoints([
        { x: beam.x - beam.width / 2, y: -12 },
        { x: beam.x + beam.width / 2, y: -12 },
        { x: beam.x + beam.slant + beam.width / 2, y: 372 },
        { x: beam.x + beam.slant - beam.width / 2, y: 372 },
      ], true);
    }
    this.owned.push(gfx);
  }

  /** 飘落花瓣 / 叶子的 Graphics（深度 720）与初始 46 片。 */
  private buildPetals(theme: DayTheme): void {
    const g = this.scene.add.graphics().setDepth(720).setScrollFactor(0);
    this.owned.push(g);
    this.petalGfx = g;
    this.fxRng = makeRng(theme === DAY_THEMES.cherry ? 0x3c6ef372 : 0xa54ff53a);
    const rng = this.fxRng;
    for (let i = 0; i < PETAL_COUNT; i++) {
      this.petals.push({
        x: rng() * (GAME_WIDTH + 80),
        y: rng() * 360,
        vx: -(8 + rng() * 14),
        vy: 14 + rng() * 16,
        size: 2 + (rng() < 0.5 ? 1 : 0),
        color: theme.petals[Math.floor(rng() * theme.petals.length)]!,
        phase: rng() * Math.PI * 2,
        spin: 1.2 + rng() * 2.4,
      });
    }
  }

  /** 白天风景每帧：风筝慢晃、46 片常驻飘落、停下起风（最多 300 片，到第 6 秒停）。 */
  private updateDay(dt: number, windActive: boolean): void {
    if (this.kite) {
      this.kite.y = this.kiteBaseY + Math.sin(this.elapsed * 0.9) * 5;
      this.kite.x = Math.sin(this.elapsed * 0.55) * 4;
      this.kite.rotation = Math.sin(this.elapsed * 0.8) * 0.12;
    }
    const g = this.petalGfx;
    const theme = this.dayTheme;
    if (!g || !theme) return;
    g.clear();
    const colors = theme.petals;
    for (const p of this.petals) {
      p.x += (p.vx + Math.sin(this.elapsed * 1.2 + p.phase) * 10) * dt;
      p.y += (p.vy + Math.cos(this.elapsed * 0.9 + p.phase) * 4) * dt;
      if (p.y > 364 || p.x < -16) {
        p.x = this.fxRng() * (GAME_WIDTH + 80) + 20;
        p.y = -8 - this.fxRng() * 40;
        p.vx = -(8 + this.fxRng() * 14);
        p.vy = 14 + this.fxRng() * 16;
        p.color = colors[Math.floor(this.fxRng() * colors.length)]!;
      }
      this.drawPetal(g, p, 0.85);
    }
    if (windActive) {
      this.windAccum += dt * 170;
      while (this.windAccum >= 1 && this.wind.length < WIND_MAX) {
        this.windAccum -= 1;
        const rng = this.fxRng;
        this.wind.push({
          x: GAME_WIDTH + 8 + rng() * 60,
          y: rng() * 360 - 10,
          vx: -(250 + rng() * 170),
          vy: -20 + rng() * 55,
          size: 2 + (rng() < 0.5 ? 1 : 0),
          color: colors[Math.floor(rng() * colors.length)]!,
          phase: rng() * Math.PI * 2,
          spin: 3 + rng() * 4,
        });
      }
      if (this.wind.length >= WIND_MAX) this.windAccum = 0;
    }
    for (let i = this.wind.length - 1; i >= 0; i--) {
      const p = this.wind[i]!;
      p.x += p.vx * dt;
      p.y += (p.vy + Math.sin(this.elapsed * p.spin + p.phase) * 26) * dt;
      if (p.x < -24 || p.y > 384 || p.y < -30) {
        this.wind[i] = this.wind[this.wind.length - 1]!;
        this.wind.pop();
        continue;
      }
      this.drawPetal(g, p, 0.9);
    }
  }

  /** 一片花瓣：翻转时横向变薄。 */
  private drawPetal(g: Phaser.GameObjects.Graphics, p: Petal, alpha: number): void {
    const flip = Math.abs(Math.cos(this.elapsed * p.spin + p.phase));
    const w = Math.max(1, Math.round(p.size * (0.4 + 0.6 * flip) * 1.6));
    const h = Math.max(1, Math.round(p.size * (0.6 + 0.4 * flip)));
    g.fillStyle(p.color, alpha);
    g.fillRect(Math.round(p.x), Math.round(p.y), w, h);
  }

  /**
   * 每帧更新：still 时累加停留时间，超过 0.35 秒开始高潮；
   * 刚好满 VIEW_STAY_SECONDS 的那一帧返回 true，只返回一次。
   */
  update(dt: number, distance: number, still: boolean): boolean {
    this.elapsed += dt;
    for (const mover of this.movers) {
      mover.target.x = Math.round(mover.baseX - distance * mover.factor);
    }
    for (const lantern of this.lanterns) {
      lantern.obj.y = lantern.baseY + Math.round(Math.sin(this.elapsed * 2.4 + lantern.phase));
    }

    let reached = false;
    if (!still) {
      this.stay = 0;
      this.climax = false;
    } else {
      this.stay += dt;
      if (!this.climax && this.stay > CLIMAX_DELAY) {
        this.climax = true;
        this.fireworks?.finale(this.yearText);
      }
      if (!this.done && this.stay >= VIEW_STAY_SECONDS) {
        this.done = true;
        reached = true;
      }
    }

    if (this.view.kind === 'lights') {
      // 停下来后 1.2 秒内灯全部亮起来；走开则慢慢暗回去
      if (this.climax) this.lightBoost = Math.min(1, this.lightBoost + dt / 1.2);
      else this.lightBoost = Math.max(0, this.lightBoost - dt / 0.4);
      this.updateLights(distance);
    } else if (this.dayTheme) {
      // 停下来以后起风，吹到停下满 6 秒为止
      const windActive = still && this.stay > 0 && this.stay <= WIND_STOP_SECONDS;
      this.updateDay(dt, windActive);
    }
    this.fireworks?.update(dt);
    return reached;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.fireworks?.destroy();
    this.fireworks = null;
    this.stageGlow = null;
    this.stageLights = null;
    this.beamGfx = null;
    this.backCrowdGfx = null;
    this.frontCrowdGfx = null;
    this.roommateGlows.length = 0;
    this.backCrowd.length = 0;
    this.frontCrowd.length = 0;
    this.petalGfx = null;
    this.petals.length = 0;
    this.wind.length = 0;
    this.dayTheme = null;
    this.kite = null;
    this.fixed.destroy(true);
    for (const obj of this.owned) obj.destroy(true);
    this.owned.length = 0;
    this.movers.length = 0;
    this.lanterns.length = 0;
    for (const key of this.textureKeys) {
      if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    }
    this.textureKeys.length = 0;
  }
}
