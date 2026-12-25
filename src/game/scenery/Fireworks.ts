import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../../config';

/** 三种花：牡丹 / 圆环 / 金柳。 */
export type FlowerKind = 'peony' | 'ring' | 'willow';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  drag: number;
  gravity: number;
  color: number;
  trailX: number[];
  trailY: number[];
  trailLen: number;
}

interface Rocket {
  x: number;
  y: number;
  startY: number;
  targetY: number;
  age: number;
  rise: number;
  kind: FlowerKind;
  radius: number;
  colors: [number, number];
}

interface Glow {
  image: Phaser.GameObjects.Image;
  age: number;
}

interface Flash {
  rect: Phaser.GameObjects.Rectangle;
  alpha: number;
}

interface TextDot {
  tx: number;
  ty: number;
  ox: number;
  oy: number;
  color: number;
}

/** 颜色成对使用：外圈用前一个，里面用后一个。 */
const COLOR_PAIRS: Array<[number, number]> = [
  [0xff5a4a, 0xffd76a],
  [0x6fd8ff, 0xffffff],
  [0xff7ab8, 0xffe0a0],
  [0x8cf0a0, 0xfff2b0],
  [0xffa03c, 0xff5a4a],
  [0xb79bff, 0xffd0f0],
];
const WILLOW_COLORS: [number, number] = [0xffc65a, 0xfff0c0];

const GLOW_LIFE = 1.25;
const FLASH_DECAY = 0.28;
const FINALE_TOTAL = 6;
const TEXT_HOLD = 0.9;
const TEXT_FALL = 1.1;
const TEXT_FALL_G = 160;

/** 5×7 点阵数字。 */
const DIGITS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};

type FinaleAction =
  | { t: number; kind: FlowerKind; x: number; y: number; radius: number }
  | { t: number; kind: 'text' };

/** 压轴时间表（秒）。 */
const FINALE_ACTIONS: FinaleAction[] = [
  { t: 0, kind: 'peony', x: 300, y: 92, radius: 74 },
  { t: 0.35, kind: 'ring', x: 470, y: 74, radius: 66 },
  { t: 0.7, kind: 'peony', x: 390, y: 58, radius: 84 },
  { t: 1.5, kind: 'text' },
  { t: 3.2, kind: 'willow', x: 250, y: 78, radius: 78 },
  { t: 3.4, kind: 'willow', x: 400, y: 60, radius: 92 },
  { t: 3.6, kind: 'willow', x: 545, y: 82, radius: 78 },
  { t: 4.6, kind: 'peony', x: 320, y: 86, radius: 70 },
  { t: 4.9, kind: 'ring', x: 465, y: 70, radius: 64 },
];

/** 烟花：只用一个 Graphics（深度 -70，在楼后面）每帧重画全部火星。 */
export class Fireworks {
  private readonly scene: Phaser.Scene;
  private readonly glowKey: string;
  private readonly onBoom: (strength: number) => void;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private sparks: Spark[] = [];
  private rockets: Rocket[] = [];
  private glows: Glow[] = [];
  private flashes: Flash[] = [];
  private textDots: TextDot[] | null = null;
  private textAge = 0;
  private time = 0;
  private nextLaunch = 0.35;
  private finaleActive = false;
  private finaleTime = 0;
  private finaleStep = 0;
  private textYear = '';

  constructor(scene: Phaser.Scene, glowKey: string, onBoom: (strength: number) => void) {
    this.scene = scene;
    this.glowKey = glowKey;
    this.onBoom = onBoom;
    this.gfx = scene.add.graphics().setDepth(-70).setScrollFactor(0);
  }

  /** 压轴：玩家站定 0.35 秒后调用一次，平时的烟花先停，6 秒后恢复。 */
  finale(yearText: string): void {
    if (this.finaleActive) return;
    this.finaleActive = true;
    this.finaleTime = 0;
    this.finaleStep = 0;
    this.textYear = yearText;
    this.textDots = null;
    this.textAge = 0;
    this.rockets = [];
  }

  update(dt: number): void {
    this.time += dt;
    if (this.finaleActive) {
      this.finaleTime += dt;
      while (this.finaleStep < FINALE_ACTIONS.length && this.finaleTime >= FINALE_ACTIONS[this.finaleStep].t) {
        const action = FINALE_ACTIONS[this.finaleStep++];
        if (action.kind === 'text') this.spawnText(this.textYear);
        else this.explode(action.x, action.y, action.kind, action.radius);
      }
      if (this.finaleTime >= FINALE_TOTAL) {
        this.finaleActive = false;
        this.nextLaunch = this.time + 0.2;
      }
    } else if (this.time >= this.nextLaunch) {
      this.launchNormal();
      this.nextLaunch = this.time + 0.7 + Math.random() * 0.5;
    }

    this.updateRockets(dt);
    this.updateSparks(dt);
    this.updateEffects(dt);
    this.redraw();
  }

  /** 平时：x 230～610，升到 y 56～126，半径 40～60。 */
  private launchNormal(): void {
    const roll = Math.random();
    const kind: FlowerKind = roll < 0.5 ? 'peony' : roll < 0.8 ? 'ring' : 'willow';
    this.rockets.push({
      x: 230 + Math.random() * 380,
      y: 236,
      startY: 236,
      targetY: 56 + Math.random() * 70,
      age: 0,
      rise: 0.55 + Math.random() * 0.2,
      kind,
      radius: 40 + Math.random() * 20,
      colors: kind === 'willow' ? WILLOW_COLORS : COLOR_PAIRS[Math.floor(Math.random() * COLOR_PAIRS.length)],
    });
  }

  private updateRockets(dt: number): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i];
      rocket.age += dt;
      const p = Math.min(1, rocket.age / rocket.rise);
      // 先快后慢
      const eased = 1 - (1 - p) * (1 - p);
      rocket.y = rocket.startY + (rocket.targetY - rocket.startY) * eased;
      if (p >= 1) {
        this.rockets.splice(i, 1);
        this.explode(rocket.x, rocket.targetY, rocket.kind, rocket.radius, rocket.colors);
      }
    }
  }

  private updateSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.trailX.push(s.x);
      s.trailY.push(s.y);
      if (s.trailX.length > s.trailLen) {
        s.trailX.shift();
        s.trailY.shift();
      }
      const damp = Math.exp(-s.drag * dt);
      s.vx *= damp;
      s.vy = s.vy * damp + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.glows.length - 1; i >= 0; i--) {
      const glow = this.glows[i];
      glow.age += dt;
      const alpha = 1 - glow.age / GLOW_LIFE;
      if (alpha <= 0) {
        glow.image.destroy();
        this.glows.splice(i, 1);
        continue;
      }
      glow.image.setAlpha(alpha);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.alpha -= FLASH_DECAY * dt;
      if (flash.alpha <= 0) {
        flash.rect.destroy();
        this.flashes.splice(i, 1);
        continue;
      }
      flash.rect.setAlpha(flash.alpha);
    }
    if (this.textDots) {
      this.textAge += dt;
      if (this.textAge >= TEXT_HOLD + TEXT_FALL) this.textDots = null;
    }
  }

  private makeSpark(
    x: number,
    y: number,
    vx: number,
    vy: number,
    drag: number,
    gravity: number,
    life: number,
    color: number,
    trailLen: number,
  ): Spark {
    return { x, y, vx, vy, age: 0, life, drag, gravity, color, trailX: [], trailY: [], trailLen };
  }

  private explode(x: number, y: number, kind: FlowerKind, radius: number, colors?: [number, number]): void {
    const pair = colors ?? (kind === 'willow' ? WILLOW_COLORS : COLOR_PAIRS[Math.floor(Math.random() * COLOR_PAIRS.length)]);
    const [outer, inner] = pair;
    if (kind === 'peony') {
      // 牡丹：120 颗，初速 = 半径 * 2.4 * sqrt(随机数)
      for (let i = 0; i < 120; i++) {
        const angle = Math.random() * Math.PI * 2;
        const ratio = Math.sqrt(Math.random());
        const speed = radius * 2.4 * ratio;
        this.sparks.push(this.makeSpark(
          x, y,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          2.4, 26, 0.9 + Math.random() * 0.6,
          ratio > 0.62 ? outer : inner, 3,
        ));
      }
    } else if (kind === 'ring') {
      // 圆环：48 颗同一圈，里面再加 26 颗小的
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        const speed = radius * 2.4;
        this.sparks.push(this.makeSpark(
          x, y,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          2.4, 26, 0.9 + Math.random() * 0.6,
          outer, 3,
        ));
      }
      for (let i = 0; i < 26; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = radius * 2.4 * (0.2 + Math.random() * 0.25);
        this.sparks.push(this.makeSpark(
          x, y,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          2.4, 26, 0.7 + Math.random() * 0.4,
          inner, 3,
        ));
      }
    } else {
      // 金柳：64 颗，阻力 1.5，重力 46，寿命 1.7～2.5 秒，长尾
      for (let i = 0; i < 64; i++) {
        const angle = Math.random() * Math.PI * 2;
        const ratio = 0.75 + Math.random() * 0.25;
        const speed = radius * 1.5 * ratio;
        this.sparks.push(this.makeSpark(
          x, y,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          1.5, 46, 1.7 + Math.random() * 0.8,
          ratio > 0.85 ? outer : inner, 8,
        ));
      }
    }

    this.onBoom(radius / 60);
    // 原地同色光晕：放大到 半径 / 18 倍，1.25 秒淡出，深度 -75
    const glow = this.scene.add
      .image(x, y, this.glowKey)
      .setScrollFactor(0)
      .setDepth(-75)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(outer)
      .setScale(radius / 18);
    this.glows.push({ image: glow, age: 0 });
    // 全屏同色 ADD：把街道和人照亮
    const initialAlpha = 0.05 + radius / 900;
    const rect = this.scene.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, outer, 1)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(28)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(initialAlpha);
    this.flashes.push({ rect, alpha: initialAlpha });
  }

  /** 用 5×7 点阵拼出年份：从中心散开 0.55s，停到 2.4s（相对压轴），再下落淡出。 */
  private spawnText(yearText: string): void {
    const chars = [...yearText].filter((ch) => DIGITS[ch]);
    if (chars.length === 0) return;
    const cell = 6;
    const charWidth = 5 * cell;
    const gap = cell;
    const totalW = chars.length * charWidth + (chars.length - 1) * gap;
    const totalH = 7 * cell;
    const left = 390 - totalW / 2;
    const top = 84 - totalH / 2;
    const offsets: Array<[number, number, boolean]> = [
      [0, 0, false],
      [3, 0, true],
      [0, 3, true],
      [3, 3, false],
    ];
    const dots: TextDot[] = [];
    chars.forEach((ch, ci) => {
      const bitmap = DIGITS[ch];
      const baseX = left + ci * (charWidth + gap);
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (bitmap[row][col] !== '1') continue;
          const cx = baseX + col * cell;
          const cy = top + row * cell;
          for (const [dx, dy, white] of offsets) {
            const angle = Math.random() * Math.PI * 2;
            const dist = Math.random() * 26;
            dots.push({
              tx: cx + dx,
              ty: cy + dy,
              ox: Math.cos(angle) * dist,
              oy: Math.sin(angle) * dist,
              color: white ? 0xfff6e0 : 0xffd76a,
            });
          }
        }
      }
    });
    this.textDots = dots;
    this.textAge = 0;
  }

  private redraw(): void {
    const g = this.gfx;
    g.clear();

    // 升空火箭 + 6 小段尾巴
    for (const rocket of this.rockets) {
      const x = Math.round(rocket.x);
      const y = Math.round(rocket.y);
      for (let i = 1; i <= 6; i++) {
        g.fillStyle(0xfff0c0, 0.55 - i * 0.07);
        g.fillRect(x, y + i * 4, 1, 2);
      }
      g.fillStyle(0xffffff, 0.95);
      g.fillRect(x - 1, y - 1, 2, 3);
    }

    // 火星：每颗 2px，后面 3 个更淡的 1px 尾点（金柳尾巴更长）
    for (const s of this.sparks) {
      let alpha = 1;
      const fadeStart = s.life * 0.55;
      if (s.age > fadeStart) {
        const remain = Math.max(0, (s.life - s.age) / (s.life * 0.45));
        // 最后 45% 变淡并随机闪
        alpha = remain * (0.35 + 0.65 * Math.random());
      }
      const color = s.age < s.life * 0.08 ? 0xffffff : s.color;
      const count = s.trailX.length;
      for (let i = count - 1; i >= 0; i--) {
        const depth = count - i;
        const ta = alpha * Math.max(0, 0.45 - 0.35 * (depth / (count + 1)));
        if (ta <= 0.02) continue;
        g.fillStyle(color, ta);
        g.fillRect(Math.round(s.trailX[i]), Math.round(s.trailY[i]), 1, 1);
      }
      g.fillStyle(color, alpha);
      g.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
    }

    // 年份点阵
    if (this.textDots) {
      const spread = Math.min(1, this.textAge / 0.55);
      const eased = 1 - (1 - spread) * (1 - spread);
      let alpha = 1;
      let fall = 0;
      if (this.textAge > TEXT_HOLD) {
        const ft = this.textAge - TEXT_HOLD;
        fall = 0.5 * TEXT_FALL_G * ft * ft;
        alpha = Math.max(0, 1 - ft / TEXT_FALL);
      }
      const flicker = this.textAge > TEXT_HOLD ? 0.75 + 0.25 * Math.random() : 1;
      for (const dot of this.textDots) {
        const x = 390 + (dot.tx - 390) * eased + dot.ox * (1 - eased);
        const y = 84 + (dot.ty - 84) * eased + dot.oy * (1 - eased) + fall;
        g.fillStyle(dot.color, alpha * flicker);
        g.fillRect(Math.round(x), Math.round(y), 2, 2);
      }
    }
  }

  destroy(): void {
    this.gfx.destroy();
    for (const glow of this.glows) glow.image.destroy();
    for (const flash of this.flashes) flash.rect.destroy();
    this.glows = [];
    this.flashes = [];
    this.sparks = [];
    this.rockets = [];
    this.textDots = null;
  }
}
