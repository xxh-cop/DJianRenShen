/**
 * 程序化生成阶段 24 的角色素材：
 * - 路人：8 种服装 × 10 种配件槽，整人合成 32×48、12 帧（走 6 / 待机 2 / 坐 2 / 骑车 2）
 * - 重要角色 + 9 类固定 NPC：同样的 12 帧
 * - 对话头像：64×64，每人 calm / smile / awkward / sad
 * - 橘猫：walk / sit / lie / rub / follow 五组
 *
 * 运行：npm run art:characters
 * 输出：public/assets/characters/ 与 docs/art/characters/（4 倍设定图）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { encodePng, hex, scaleNearest } from './pixel-art';
import type { RGBA } from './pixel-art';
import {
  ACCESSORIES,
  CHARACTER_DEFS,
  FIXED_NPC_DEFS,
  OUTFITS,
  PORTRAIT_MOODS,
  npcPresetLook,
} from '../src/core/characters';
import type { BodyType, CharacterLook, HairStyle } from '../src/core/characters';

const W = 32;
const H = 48;
const FRAMES = 14; // walk 0-7（8帧） / idle 8-9 / sit 10-11 / bike 12-13
const PORTRAIT = 64;

const COLORS = {
  outline: hex('#1a1a24'),
  outlineSoft: hex('#2b2440'),
  skin: [hex('#f2c4a0'), hex('#d99e78')] as RGBA[],
  hair: [hex('#2b2440'), hex('#4a3d63'), hex('#8a6248')] as RGBA[],
  grayHair: [hex('#b9c2d8'), hex('#e6e9f2')] as RGBA[],
  top: [
    hex('#4d7bd1'), hex('#e6e9f2'), hex('#58b86f'), hex('#e05a76'),
    hex('#d6b85c'), hex('#5d7896'),
  ] as RGBA[],
  topShade: [
    hex('#35589c'), hex('#b9c2d8'), hex('#3d8a52'), hex('#b34862'),
    hex('#a8893f'), hex('#435a72'),
  ] as RGBA[],
  bottom: [hex('#2f3550'), hex('#4b5166'), hex('#3a3a4a')] as RGBA[],
  shoe: hex('#e8e8f0'),
  sole: hex('#b9bcc9'),
  white: hex('#f7f9ff'),
  eye: hex('#1a1a24'),
  mouth: hex('#b3615d'),
  wood: hex('#8a6248'),
  bag: hex('#4b5166'),
  bagDark: hex('#2a2f3d'),
  screen: hex('#6fd3e8'),
  rain: hex('#7fb6e8'),
  yellow: hex('#ffd76a'),
  orange: hex('#c47b5b'),
  orangeDark: hex('#8a6248'),
};

interface Metrics {
  headX: number;
  headY: number;
  headW: number;
  headH: number;
  torsoX: number;
  torsoY: number;
  torsoW: number;
  torsoH: number;
  legY: number;
  legLen: number;
  armX: number;
}

/** T1 侧视朝右：身体偏画布右侧（head ~ x=20-27, foot ~ x=22-30） */
function metrics(body: BodyType, bob: number): Metrics {
  switch (body) {
    case 'slim':
      return { headX: 20, headY: 5 + bob, headW: 7, headH: 10, torsoX: 19, torsoY: 15 + bob, torsoW: 7, torsoH: 14, legY: 29 + bob, legLen: 16, armX: 17 };
    case 'stocky':
      return { headX: 19, headY: 6 + bob, headW: 8, headH: 9, torsoX: 17, torsoY: 15 + bob, torsoW: 9, torsoH: 14, legY: 29 + bob, legLen: 16, armX: 15 };
    case 'short':
      return { headX: 19, headY: 10 + bob, headW: 8, headH: 10, torsoX: 18, torsoY: 19 + bob, torsoW: 8, torsoH: 12, legY: 31 + bob, legLen: 14, armX: 16 };
    case 'child':
      return { headX: 19, headY: 13 + bob, headW: 8, headH: 9, torsoX: 18, torsoY: 21 + bob, torsoW: 8, torsoH: 11, legY: 33 + bob, legLen: 12, armX: 16 };
    case 'elder':
      return { headX: 20, headY: 6 + bob, headW: 7, headH: 10, torsoX: 18, torsoY: 16 + bob, torsoW: 8, torsoH: 14, legY: 30 + bob, legLen: 15, armX: 16 };
    default:
      return { headX: 19, headY: 5 + bob, headW: 8, headH: 10, torsoX: 18, torsoY: 15 + bob, torsoW: 9, torsoH: 14, legY: 29 + bob, legLen: 16, armX: 16 };
  }
}

class Canvas {
  readonly data: Uint8Array;
  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8Array(width * height * 4);
  }
  pixel(x: number, y: number, color: RGBA): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || color[3] === 0) return;
    const i = (y * this.width + x) * 4;
    const a = color[3] / 255;
    this.data[i] = Math.round(color[0] * a + this.data[i] * (1 - a));
    this.data[i + 1] = Math.round(color[1] * a + this.data[i + 1] * (1 - a));
    this.data[i + 2] = Math.round(color[2] * a + this.data[i + 2] * (1 - a));
    this.data[i + 3] = Math.max(this.data[i + 3], color[3]);
  }
  rect(x: number, y: number, w: number, h: number, color: RGBA): void {
    for (let py = Math.round(y); py < Math.round(y + h); py++) {
      for (let px = Math.round(x); px < Math.round(x + w); px++) this.pixel(px, py, color);
    }
  }
  outline(x: number, y: number, w: number, h: number, color: RGBA): void {
    this.rect(x, y, w, 1, color);
    this.rect(x, y + h - 1, w, 1, color);
    this.rect(x, y, 1, h, color);
    this.rect(x + w - 1, y, 1, h, color);
  }
  blit(source: Canvas, dx: number, dy: number): void {
    for (let sy = 0; sy < source.height; sy++) {
      for (let sx = 0; sx < source.width; sx++) {
        const si = (sy * source.width + sx) * 4;
        const ti = ((dy + sy) * this.width + dx + sx) * 4;
        this.data[ti] = source.data[si];
        this.data[ti + 1] = source.data[si + 1];
        this.data[ti + 2] = source.data[si + 2];
        this.data[ti + 3] = source.data[si + 3];
      }
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, color: RGBA, thick = 1): void {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) {
      this.rect(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps, thick, thick, color);
    }
  }
  png(): Buffer {
    return encodePng(this.width, this.height, this.data);
  }
}

function poseOf(frame: number): {
  bob: number;
  rightLeg: number;  // 侧视朝右：+前伸 -后缩（-5 ~ +5）
  leftLeg: number;   // 侧视朝右：+前伸 -后缩
  rightArm: number;  // 侧视朝右：+前摆 -后摆
  leftArm: number;
  seated: boolean;
  cycling: boolean;
} {
  // 侧视 8 帧走路循环：右腿前腿 → 收回 → 左腿前腿 → 收回
  const WALK8: Array<{ bob: number; rL: number; lL: number; rA: number; lA: number }> = [
    { bob: 0, rL: +4, lL: -3, rA: -3, lA: +3 },  // 0: 右脚前伸着地
    { bob: 1, rL: +5, lL: -5, rA: -4, lA: +4 },  // 1: 右脚着地下压最深
    { bob: 0, rL: +2, lL: -2, rA: -2, lA: +2 },  // 2: 右脚离地收回，左腿跟上
    { bob: 0, rL: 0,  lL: +2, rA: 0,  lA: -2 },  // 3: 右腿中立，左腿前伸准备着地
    { bob: 0, rL: -3, lL: +4, rA: +3, lA: -3 },  // 4: 左脚前伸着地
    { bob: 1, rL: -5, lL: +5, rA: +4, lA: -4 },  // 5: 左脚着地下压最深
    { bob: 0, rL: -2, lL: +2, rA: +2, lA: -2 },  // 6: 左脚离地收回，右腿跟上
    { bob: 0, rL: +2, lL: 0,  rA: -2, lA: 0   },  // 7: 左腿中立，右腿前伸 → 回 0
  ];

  if (frame < 8) {
    const p = WALK8[frame];
    return { bob: p.bob, rightLeg: p.rL, leftLeg: p.lL, rightArm: p.rA, leftArm: p.lA, seated: false, cycling: false };
  }
  if (frame < 10) {
    // idle 8-9：微 bob
    return { bob: frame === 9 ? 1 : 0, rightLeg: 0, leftLeg: 0, rightArm: 0, leftArm: 0, seated: false, cycling: false };
  }
  if (frame < 12) {
    // sit 10-11
    return { bob: 0, rightLeg: 0, leftLeg: frame === 11 ? 1 : 0, rightArm: 0, leftArm: 0, seated: true, cycling: false };
  }
  // bike 12-13
  return { bob: 0, rightLeg: frame === 13 ? 4 : -4, leftLeg: frame === 13 ? -4 : 4, rightArm: frame === 13 ? 2 : -2, leftArm: frame === 13 ? -2 : 2, seated: true, cycling: true };
}

function outfitColors(look: CharacterLook): { top: RGBA; shade: RGBA } {
  if (look.outfit === 'gown') return { top: COLORS.bagDark, shade: COLORS.outlineSoft };
  if (look.outfit === 'intern_shirt' || look.outfit === 'shirt') {
    return { top: COLORS.white, shade: COLORS.bottom[1] };
  }
  const index = look.top % COLORS.top.length;
  return { top: COLORS.top[index], shade: COLORS.topShade[index] };
}

function drawHair(c: Canvas, m: Metrics, style: HairStyle, color: RGBA): void {
  const { headX: x, headY: y, headW: w, headH: h } = m;
  switch (style) {
    case 'bob':
      c.rect(x - 1, y - 1, w + 2, 5, color);
      c.rect(x - 1, y + 3, 2, h - 1, color);
      c.rect(x + w - 1, y + 3, 2, h - 1, color);
      c.rect(x + 1, y + 2, 6, 2, color);
      break;
    case 'long':
      c.rect(x - 1, y - 1, w + 2, 5, color);
      c.rect(x - 2, y + 3, 3, h + 7, color);
      c.rect(x + w - 1, y + 3, 3, h + 7, color);
      break;
    case 'ponytail':
      c.rect(x - 1, y - 1, w + 2, 5, color);
      c.rect(x + w - 1, y + 3, 3, 8, color);
      c.rect(x + w + 1, y + 9, 2, 6, color);
      break;
    case 'bun':
      c.rect(x - 1, y - 1, w + 2, 4, color);
      c.rect(x + 3, y - 4, 6, 4, color);
      c.rect(x - 1, y + 3, 2, 5, color);
      break;
    case 'messy':
      c.rect(x - 1, y - 1, w + 2, 4, color);
      c.rect(x + 1, y - 3, 2, 2, color);
      c.rect(x + 5, y - 4, 2, 3, color);
      c.rect(x + 9, y - 2, 2, 2, color);
      c.rect(x - 1, y + 3, 2, 4, color);
      break;
    case 'crop':
      c.rect(x - 1, y - 1, w + 2, 3, color);
      c.rect(x + 1, y + 2, w - 3, 2, color);
      break;
    case 'bald':
      c.rect(x + 2, y + 1, w - 4, 1, color);
      c.rect(x - 1, y + 4, 1, 3, color);
      c.rect(x + w, y + 4, 1, 3, color);
      break;
    default:
      c.rect(x - 1, y - 1, w + 2, 5, color);
      c.rect(x - 1, y + 3, 2, 4, color);
      c.rect(x + 1, y + 2, 6, 2, color);
  }
}

function drawHat(c: Canvas, m: Metrics, hat: NonNullable<CharacterLook['hat']>): void {
  const { headX: x, headY: y, headW: w } = m;
  if (hat === 'mortarboard') {
    c.rect(x - 3, y - 3, w + 6, 3, COLORS.outline);
    c.rect(x + 2, y - 6, w - 4, 3, COLORS.bagDark);
    c.line(x + w + 2, y - 2, x + w + 4, y + 5, COLORS.yellow);
    return;
  }
  if (hat === 'helmet') {
    c.rect(x - 1, y - 3, w + 2, 5, COLORS.yellow);
    c.rect(x + 2, y - 5, w - 4, 2, COLORS.yellow);
    c.rect(x - 2, y + 1, w + 4, 2, COLORS.bagDark);
    return;
  }
  c.rect(x - 1, y - 2, w + 2, 3, COLORS.bag);
  c.rect(x + 1, y - 4, w - 2, 3, COLORS.bag);
  c.rect(x + w - 1, y, 5, 2, COLORS.bagDark);
}

function drawAccessoryBehind(c: Canvas, m: Metrics, look: CharacterLook): void {
  if (look.accessory === 'backpack') {
    c.rect(m.torsoX - 4, m.torsoY + 2, 5, 11, COLORS.bag);
    c.rect(m.torsoX - 3, m.torsoY + 3, 3, 4, COLORS.bagDark);
    c.line(m.torsoX + 2, m.torsoY + 1, m.torsoX + 5, m.torsoY + 10, COLORS.bagDark);
  }
  if (look.accessory === 'delivery_box') {
    c.rect(m.torsoX - 5, m.torsoY, 7, 9, COLORS.wood);
    c.rect(m.torsoX - 4, m.torsoY + 1, 5, 2, COLORS.yellow);
  }
}

function drawAccessoryFront(c: Canvas, m: Metrics, look: CharacterLook, seated: boolean): void {
  const { torsoX: x, torsoY: y, torsoW: w, torsoH: h } = m;
  const handX = x + w - 1;
  const handY = y + h - 3;
  switch (look.accessory) {
    case 'book':
      c.rect(x + 2, y + 5, Math.max(6, w - 4), 8, COLORS.white);
      c.rect(x + 3, y + 6, Math.max(4, w - 6), 1, COLORS.screen);
      c.rect(x + 3, y + 9, Math.max(4, w - 6), 1, COLORS.bottom[1]);
      break;
    case 'phone':
      c.rect(handX, handY - 2, 4, 6, COLORS.bagDark);
      c.rect(handX + 1, handY - 1, 2, 3, COLORS.screen);
      break;
    case 'shoulder_bag':
      c.line(x + 2, y + 1, x + w - 2, y + h - 2, COLORS.bagDark);
      c.rect(x + w - 1, y + h - 5, 6, 6, COLORS.bag);
      break;
    case 'briefcase':
      c.rect(handX, handY, 7, 6, COLORS.wood);
      c.rect(handX + 2, handY - 2, 3, 2, COLORS.bagDark);
      break;
    case 'id_badge':
      c.rect(x + w - 4, y + 4, 3, 4, COLORS.white);
      c.rect(x + w - 3, y + 5, 1, 1, COLORS.top[0]);
      break;
    case 'headphones':
      c.rect(m.headX - 1, m.headY - 2, m.headW + 2, 2, COLORS.top[3]);
      c.rect(m.headX - 2, m.headY + 3, 3, 5, COLORS.top[3]);
      c.rect(m.headX + m.headW - 1, m.headY + 3, 3, 5, COLORS.top[3]);
      break;
    case 'cat_food':
      c.rect(handX, handY - 1, 5, 7, COLORS.yellow);
      break;
    default:
      break;
  }
  if (look.accessory === 'luggage' && !seated) {
    c.rect(x + w + 2, y + h - 2, 8, 11, COLORS.bag);
    c.rect(x + w + 4, y + h, 4, 2, COLORS.bagDark);
    c.line(x + w + 6, y + h - 2, x + w + 6, y + h - 7, COLORS.bagDark);
    c.rect(x + w + 3, 45, 2, 2, COLORS.outline);
    c.rect(x + w + 9, 45, 2, 2, COLORS.outline);
  }
  if (look.accessory === 'umbrella') {
    // 伞面在头顶上方，伞柄落到手中；雨天强制配件。
    c.rect(3, 0, 26, 3, COLORS.top[0]);
    c.rect(6, 3, 20, 2, COLORS.top[0]);
    c.rect(9, 5, 14, 1, COLORS.topShade[0]);
    c.rect(16, 5, 1, 22, COLORS.bagDark);
    c.rect(16, 26, 4, 1, COLORS.bagDark);
  }
}

function drawCharacter(c: Canvas, look: CharacterLook, frame: number): void {
  const pose = poseOf(frame);
  const m = metrics(look.body, pose.bob);
  const skin = COLORS.skin[look.skin % COLORS.skin.length];
  const hairColor = look.body === 'elder' || look.grayHair
    ? COLORS.grayHair[Math.min(1, Math.max(0, look.hairColor - 1))]
    : COLORS.hair[look.hairColor % COLORS.hair.length];
  const { top, shade } = outfitColors(look);

  // T1：脚底椭圆阴影（约 14×4，透明度 0.35）
  for (let dx = -6; dx <= 7; dx++) {
    const x = 22 + dx;
    const y = 45;
    const w = Math.round(7 - Math.abs(dx) * 0.7);
    c.rect(x, y, 1, 1, hex('#0a0a12', Math.round(90 * w / 7)));
  }
  // 阴影最宽的中间行
  c.rect(20, 46, 10, 1, hex('#0a0a12', 100));
  c.rect(21, 47, 8, 1, hex('#0a0a12', 60));

  if (pose.cycling) {
    // 自行车：两个车轮 + 车架，人物腿部做踩蹬动作。
    for (const cx of [10, 26]) {
      c.outline(cx - 5, 35, 10, 10, COLORS.bagDark);
      c.rect(cx - 4, 36, 8, 1, COLORS.bag);
      c.rect(cx - 4, 43, 8, 1, COLORS.bag);
    }
    c.line(10, 40, 18, 34, COLORS.bagDark);
    c.line(18, 34, 26, 40, COLORS.bagDark);
    c.line(10, 40, 22, 40, COLORS.bagDark);
  }

  drawAccessoryBehind(c, m, look);

  const legColor = COLORS.bottom[look.bottom % COLORS.bottom.length];

  if (pose.seated) {
    // 坐姿侧视：大腿前伸
    c.rect(m.torsoX, m.legY, 10, 5, legColor);
    c.rect(m.torsoX + 8, m.legY + 3, 8, 4, legColor);
    c.rect(m.torsoX + 14, m.legY + 6, 6, 2, COLORS.shoe);
  } else {
    // T1 侧视走路：后腿（朝画布左）先画，前腿（朝画布右）后画
    // 后腿（左边那条）
    const backLegX = m.torsoX + pose.leftLeg;
    c.rect(backLegX, m.legY, 4, m.legLen, legColor);
    c.rect(backLegX - 1, 44, 5, 2, COLORS.shoe);
    c.rect(backLegX - 1, 46, 5, 1, COLORS.sole);
    // 前腿（右边那条）
    const frontLegX = m.torsoX + pose.rightLeg + 3;
    c.rect(frontLegX, m.legY, 4, m.legLen, legColor);
    c.rect(frontLegX - 1, 44, 5, 2, COLORS.shoe);
    c.rect(frontLegX - 1, 46, 5, 1, COLORS.sole);
  }

  // 躯干（侧视朝右：前面在 x+ 方向）
  c.rect(m.torsoX, m.torsoY, m.torsoW, m.torsoH, top);
  c.rect(m.torsoX - 1, m.torsoY - 1, m.torsoW + 1, m.torsoH + 2, COLORS.outline);
  // 衣服阴影（侧面）
  c.rect(m.torsoX, m.torsoY + m.torsoH - 3, m.torsoW, 3, shade);
  if (look.outfit === 'sport') {
    c.rect(m.torsoX, m.torsoY + 3, m.torsoW, 2, COLORS.white);
  }
  if (look.outfit === 'intern_shirt' || look.outfit === 'shirt') {
    c.rect(m.torsoX, m.torsoY, m.torsoW, 5, COLORS.white);
    c.rect(m.torsoX + Math.floor(m.torsoW / 2), m.torsoY, 1, 5, COLORS.bottom[0]);
  }
  if (look.outfit === 'gown') {
    c.rect(m.torsoX, m.torsoY, m.torsoW, m.torsoH, COLORS.outlineSoft);
    c.rect(m.torsoX, m.torsoY + m.torsoH - 1, m.torsoW, 1, COLORS.yellow);
  }

  // 手臂（侧视：上臂在身体后侧/前侧摆）
  const backArmX = m.torsoX + pose.leftArm;
  const frontArmX = m.torsoX + m.torsoW - 1 + pose.rightArm;
  if (pose.seated) {
    c.rect(backArmX, m.torsoY + 2, 3, 8, top);
    c.rect(frontArmX - 2, m.torsoY + 2, 3, 8, top);
  } else {
    c.rect(backArmX, m.torsoY + 1, 3, 10, top);
    c.rect(frontArmX, m.torsoY + 1, 3, 10, top);
  }
  c.rect(backArmX + 1, m.torsoY + 9, 2, 3, skin);
  c.rect(frontArmX + 1, m.torsoY + 9, 2, 3, skin);

  // 脖子
  c.rect(m.headX + 2, m.headY + m.headH, 3, 3, skin);

  // 头（侧视朝右：头顶 + 脸朝右侧有眼睛、嘴，后脑勺左侧头发覆盖）
  c.rect(m.headX, m.headY, m.headW, m.headH, skin);
  c.rect(m.headX, m.headY + m.headH - 2, m.headW, 2, COLORS.skin[1]);
  c.rect(m.headX - 1, m.headY - 1, m.headW + 1, m.headH + 2, COLORS.outline);

  // 侧视五官：眼睛在头部右侧 2px，嘴在眼睛下方
  c.rect(m.headX + m.headW - 3, m.headY + 6, 2, 2, COLORS.eye);
  c.rect(m.headX + m.headW - 4, m.headY + 10, 2, 1, COLORS.mouth);

  drawHair(c, m, look.hair, hairColor);
  if (look.hat) drawHat(c, m, look.hat);
  drawAccessoryFront(c, m, look, pose.seated);
}

/* ------------------------------ 头像 ------------------------------ */

function drawPortrait(look: CharacterLook, mood: string): Canvas {
  const c = new Canvas(PORTRAIT, PORTRAIT);
  const skin = COLORS.skin[look.skin % COLORS.skin.length];
  const hairColor = look.body === 'elder' || look.grayHair
    ? COLORS.grayHair[Math.min(1, Math.max(0, look.hairColor - 1))]
    : COLORS.hair[look.hairColor % COLORS.hair.length];
  const { top, shade } = outfitColors(look);

  // 肩膀与领口
  c.rect(10, 50, 44, 14, COLORS.outline);
  c.rect(12, 50, 40, 14, top);
  c.rect(12, 58, 40, 6, shade);
  c.rect(27, 46, 10, 8, skin);
  if (look.outfit === 'intern_shirt' || look.outfit === 'shirt') {
    c.rect(26, 50, 4, 8, COLORS.white);
    c.rect(34, 50, 4, 8, COLORS.white);
    c.rect(31, 52, 2, 8, COLORS.bottom[0]);
  }

  // 头部 24×24
  const x = 20;
  const y = 14;
  c.rect(x - 2, y - 2, 28, 28, COLORS.outline);
  c.rect(x, y, 24, 24, skin);
  c.rect(x, y + 20, 24, 4, COLORS.skin[1]);
  c.rect(x + 4, y + 14, 3, 1, COLORS.skin[1]);

  // 头发：用放大的块状轮廓表示
  c.rect(x - 2, y - 2, 28, 8, hairColor);
  c.rect(x - 2, y + 5, 3, 10, hairColor);
  c.rect(x + 23, y + 5, 3, 10, hairColor);
  if (look.hair === 'ponytail' || look.hair === 'long') {
    c.rect(x + 24, y + 6, 4, 18, hairColor);
  }
  if (look.hair === 'bun') c.rect(x + 8, y - 7, 9, 6, hairColor);
  if (look.hair === 'messy') {
    c.rect(x + 3, y - 5, 4, 3, hairColor);
    c.rect(x + 12, y - 6, 4, 4, hairColor);
  }

  // 表情
  const eyeY = y + 12;
  const left = x + 6;
  const right = x + 15;
  if (mood === 'smile') {
    c.rect(left, eyeY + 1, 4, 2, COLORS.eye);
    c.rect(right, eyeY + 1, 4, 2, COLORS.eye);
    c.rect(x + 9, y + 18, 7, 2, COLORS.mouth);
    c.rect(x + 10, y + 20, 5, 1, COLORS.mouth);
  } else if (mood === 'sad') {
    c.rect(left, eyeY + 1, 3, 3, COLORS.eye);
    c.rect(right + 1, eyeY + 1, 3, 3, COLORS.eye);
    c.line(left, eyeY - 2, left + 3, eyeY - 1, COLORS.hair[0]);
    c.line(right + 1, eyeY - 1, right + 4, eyeY - 2, COLORS.hair[0]);
    c.rect(x + 10, y + 20, 5, 1, COLORS.mouth);
    c.rect(x + 9, y + 19, 2, 1, COLORS.mouth);
    c.rect(x + 15, y + 19, 2, 1, COLORS.mouth);
  } else if (mood === 'awkward') {
    c.rect(left, eyeY, 3, 3, COLORS.eye);
    c.rect(right + 1, eyeY, 3, 3, COLORS.eye);
    c.line(left, eyeY - 3, left + 3, eyeY - 2, COLORS.hair[0]);
    c.line(right + 1, eyeY - 1, right + 4, eyeY - 2, COLORS.hair[0]);
    c.rect(x + 10, y + 19, 5, 1, COLORS.mouth);
    c.rect(x + 22, y + 6, 2, 5, COLORS.screen);
    c.rect(x + 23, y + 11, 1, 2, COLORS.screen);
  } else {
    c.rect(left, eyeY, 3, 3, COLORS.eye);
    c.rect(right + 1, eyeY, 3, 3, COLORS.eye);
    c.rect(x + 10, y + 19, 5, 1, COLORS.mouth);
  }

  if (look.accessory === 'headphones') {
    c.rect(x - 2, y - 3, 28, 3, COLORS.top[3]);
    c.rect(x - 4, y + 5, 4, 9, COLORS.top[3]);
    c.rect(x + 24, y + 5, 4, 9, COLORS.top[3]);
  }
  if (look.accessory === 'id_badge') {
    c.rect(x + 16, 52, 5, 7, COLORS.white);
    c.rect(x + 17, 53, 2, 2, COLORS.top[0]);
  }
  return c;
}

/* ------------------------------ 橘猫 ------------------------------ */

function drawCat(frame: number): Canvas {
  const c = new Canvas(32, 32);
  const walk = frame < 4;
  const sit = frame >= 4 && frame < 6;
  const lie = frame >= 6 && frame < 8;
  const rub = frame >= 8 && frame < 10;
  // follow 复用 walk 帧（10～13），尾巴竖直。
  const step = frame % 2;
  c.rect(8, 28, 16, 1, hex('#0a0a12', 60));

  if (lie) {
    c.rect(6, 20, 20, 8, COLORS.orange);
    c.rect(8, 25, 16, 3, COLORS.white);
    c.rect(22, 17, 8, 7, COLORS.orange);
    c.rect(23, 15, 2, 3, COLORS.orange);
    c.rect(28, 15, 2, 3, COLORS.orange);
    c.rect(25, 20, 2, 2, COLORS.eye);
    c.rect(22, 23, 3, 1, COLORS.mouth);
    c.rect(5, 22, 4, 2, COLORS.orangeDark);
    c.line(5, 24, 3, 20, COLORS.orange);
    return c;
  }

  if (sit) {
    c.rect(10, 16, 12, 12, COLORS.orange);
    c.rect(11, 23, 10, 5, COLORS.white);
    c.rect(9, 8, 13, 10, COLORS.orange);
    c.rect(10, 6, 3, 3, COLORS.orange);
    c.rect(18, 6, 3, 3, COLORS.orange);
    c.rect(12, 12, 2, 2, COLORS.eye);
    c.rect(17, 12, 2, 2, COLORS.eye);
    c.rect(14, 15, 3, 1, COLORS.mouth);
    c.rect(10, 27, 4, 2, COLORS.white);
    c.rect(18, 27, 4, 2, COLORS.white);
    c.line(21, 24, 26, 20, COLORS.orange, 2);
    return c;
  }

  // walk / follow / rub
  const lean = rub ? 2 : 0;
  c.rect(7 + lean, 17, 17, 8, COLORS.orange);
  c.rect(9 + lean, 22, 12, 3, COLORS.white);
  c.rect(20 + lean, 12, 9, 8, COLORS.orange);
  c.rect(21 + lean, 10, 3, 3, COLORS.orange);
  c.rect(26 + lean, 10, 3, 3, COLORS.orange);
  c.rect(23 + lean, 15, 2, 2, COLORS.eye);
  c.rect(27 + lean, 15, 1, 2, COLORS.eye);
  c.rect(24 + lean, 18, 3, 1, COLORS.mouth);
  const legOffset = walk ? (step ? 1 : 0) : 0;
  c.rect(9 + lean, 24, 3, 5 - legOffset, COLORS.orangeDark);
  c.rect(14 + lean, 24, 3, 5, COLORS.orangeDark);
  c.rect(19 + lean, 24, 3, 5 - (1 - legOffset), COLORS.orangeDark);
  c.rect(8 + lean, 28, 4, 1, COLORS.white);
  c.rect(19 + lean, 28, 4, 1, COLORS.white);
  // 虎斑纹
  c.rect(11 + lean, 18, 2, 1, COLORS.orangeDark);
  c.rect(15 + lean, 18, 2, 1, COLORS.orangeDark);
  c.rect(19 + lean, 18, 2, 1, COLORS.orangeDark);
  c.line(7 + lean, 19, 3, 14 + (walk ? step : 0), COLORS.orange, 2);
  return c;
}

/* ------------------------------ 打包 ------------------------------ */

const outDir = new URL('../public/assets/characters/', import.meta.url);
const portraitDir = new URL('../public/assets/characters/portraits/', import.meta.url);
const docsDir = new URL('../docs/art/characters/', import.meta.url);
mkdirSync(outDir, { recursive: true });
mkdirSync(portraitDir, { recursive: true });
mkdirSync(docsDir, { recursive: true });

interface RowEntry { id: string; look: CharacterLook }

const npcRows: RowEntry[] = [];
for (const outfit of OUTFITS) {
  for (let slot = 0; slot < 10; slot++) {
    npcRows.push({ id: `npc_${outfit}_${slot}`, look: npcPresetLook(outfit, slot) });
  }
}

const importantRows: RowEntry[] = [];
function addImportant(id: string, look: CharacterLook): void {
  importantRows.push({ id, look });
}
const juan = CHARACTER_DEFS.juan.look;
addImportant('juan', juan);
addImportant('juan_y4', { ...juan, ...CHARACTER_DEFS.juan.variants?.year4 });
const chen = CHARACTER_DEFS.chen.look;
addImportant('chen', chen);
addImportant('chen_y4', { ...chen, ...CHARACTER_DEFS.chen.variants?.year4 });
const lin = CHARACTER_DEFS.lin.look;
addImportant('lin_f', lin);
addImportant('lin_m', { ...lin, hair: 'short' });
addImportant('lin_f_y4', { ...lin, outfit: 'intern_shirt', accessory: 'id_badge' });
addImportant('lin_m_y4', { ...lin, hair: 'short', outfit: 'intern_shirt', accessory: 'id_badge' });
const senior = CHARACTER_DEFS.senior.look;
addImportant('senior', senior);
addImportant('senior_f', { ...senior, hair: 'ponytail' });
for (const id of ['crush_a', 'crush_b', 'crush_c'] as const) {
  const def = CHARACTER_DEFS[id];
  addImportant(id, def.look);
  addImportant(`${id}_m`, { ...def.look, ...def.variants?.male });
}
for (const id of ['father', 'mother'] as const) {
  const def = CHARACTER_DEFS[id];
  addImportant(id, def.look);
  addImportant(`${id}_gray1`, { ...def.look, hairColor: 1, grayHair: true });
  addImportant(`${id}_gray2`, { ...def.look, hairColor: 2, grayHair: true });
}
for (const [id, def] of Object.entries(FIXED_NPC_DEFS)) addImportant(id, def.look);

function packRows(name: string, rows: RowEntry[]): { texture: string; rows: Record<string, number>; pages: string[] } {
  const perPage = 32;
  const pages: string[] = [];
  const rowMap: Record<string, number> = {};
  for (let start = 0; start < rows.length; start += perPage) {
    const slice = rows.slice(start, start + perPage);
    const sheet = new Canvas(W * FRAMES, H * slice.length);
    slice.forEach((row, localIndex) => {
      rowMap[row.id] = start + localIndex;
      for (let frame = 0; frame < FRAMES; frame++) {
        const sprite = new Canvas(W, H);
        drawCharacter(sprite, row.look, frame);
        sheet.blit(sprite, frame * W, localIndex * H);
      }
    });
    const file = `${name}_${pages.length}.png`;
    writeFileSync(new URL(file, outDir), sheet.png());
    pages.push(file);
  }
  return { texture: name, rows: rowMap, pages };
}

const npcPack = packRows('npcs', npcRows);
const characterPack = packRows('characters', importantRows);

// 头像：每个有 portrait 的重要角色（含变体）四表情。
const portraitManifest: Record<string, { file: string; moods: readonly string[] }> = {};
const portraitRows: Array<{ id: string; look: CharacterLook }> = [];
for (const row of importantRows) {
  const isFixed = row.id in FIXED_NPC_DEFS;
  if (!isFixed) portraitRows.push(row);
}
for (const row of portraitRows) {
  for (const mood of PORTRAIT_MOODS) {
    const portrait = drawPortrait(row.look, mood);
    const file = `${row.id}-${mood}.png`;
    writeFileSync(new URL(file, portraitDir), portrait.png());
  }
  portraitManifest[row.id] = { file: `${row.id}-*.png`, moods: PORTRAIT_MOODS };
}

// 橘猫：14 帧，0-3 walk / 4-5 sit / 6-7 lie / 8-9 rub / 10-13 follow。
const cat = new Canvas(32 * 14, 32);
for (let frame = 0; frame < 14; frame++) {
  const sprite = drawCat(frame);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const si = (y * 32 + x) * 4;
      const ti = (y * cat.width + frame * 32 + x) * 4;
      cat.data[ti] = sprite.data[si];
      cat.data[ti + 1] = sprite.data[si + 1];
      cat.data[ti + 2] = sprite.data[si + 2];
      cat.data[ti + 3] = sprite.data[si + 3];
    }
  }
}
writeFileSync(new URL('cat.png', outDir), cat.png());

const manifest = {
  version: 1,
  frameWidth: W,
  frameHeight: H,
  framesPerLook: FRAMES,
  animations: {
    walk: [0, 7], idle: [8, 9], sit: [10, 11], bike: [12, 13],
  },
  npcs: npcPack,
  characters: characterPack,
  portraits: { size: PORTRAIT, entries: portraitManifest },
  cat: {
    texture: 'cat.png', frameWidth: 32, frameHeight: 32,
    animations: {
      walk: [0, 3], sit: [4, 5], lie: [6, 7], rub: [8, 9], follow: [10, 13],
    },
  },
};
writeFileSync(new URL('manifest.json', outDir), `${JSON.stringify(manifest, null, 2)}\n`);

/* ------------------------------ 设定图 ------------------------------ */

function overview(name: string, rows: RowEntry[], frames: number[], columns: number): void {
  const cellW = W + 8;
  const cellH = H + 10;
  const lineRows = Math.ceil(rows.length / columns);
  const sheet = new Canvas(cellW * columns, cellH * lineRows);
  rows.forEach((row, index) => {
    const sprite = new Canvas(W, H);
    drawCharacter(sprite, row.look, frames[0] ?? 6);
    const ox = (index % columns) * cellW + 4;
    const oy = Math.floor(index / columns) * cellH + 4;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const si = (y * W + x) * 4;
        const ti = ((oy + y) * sheet.width + ox + x) * 4;
        sheet.data[ti] = sprite.data[si];
        sheet.data[ti + 1] = sprite.data[si + 1];
        sheet.data[ti + 2] = sprite.data[si + 2];
        sheet.data[ti + 3] = sprite.data[si + 3];
      }
    }
  });
  writeFileSync(new URL(name, docsDir), scaleNearest(sheet, 3).png());
}
overview('npc-looks.png', npcRows, [6], 10);
overview('cast-overview.png', importantRows, [6], 8);

const moodSheet = new Canvas(PORTRAIT * 4, PORTRAIT * portraitRows.length);
portraitRows.forEach((row, rowIndex) => {
  PORTRAIT_MOODS.forEach((mood, moodIndex) => {
    const portrait = drawPortrait(row.look, mood);
    for (let y = 0; y < PORTRAIT; y++) {
      for (let x = 0; x < PORTRAIT; x++) {
        const si = (y * PORTRAIT + x) * 4;
        const ti = ((rowIndex * PORTRAIT + y) * moodSheet.width + moodIndex * PORTRAIT + x) * 4;
        moodSheet.data[ti] = portrait.data[si];
        moodSheet.data[ti + 1] = portrait.data[si + 1];
        moodSheet.data[ti + 2] = portrait.data[si + 2];
        moodSheet.data[ti + 3] = portrait.data[si + 3];
      }
    }
  });
});
writeFileSync(new URL('portraits.png', docsDir), moodSheet.png());

console.log(`✅ 角色素材完成：${npcRows.length} 个路人外观、${importantRows.length} 个重要 / 固定 NPC、${portraitRows.length * 4} 张头像、橘猫 5 组动作`);
console.log(`   NPC 图集：${npcPack.pages.join(', ')}；角色图集：${characterPack.pages.join(', ')}`);

// 防止未使用的词表导入被 tsc 告警（同时确认词表完整性）。
void ACCESSORIES;
