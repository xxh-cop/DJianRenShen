/**
 * 程序化生成主角分层像素图（32×48，8 帧：走路 6 帧 + 待机 2 帧）。
 * 运行：npx tsx scripts/generate-art.ts
 * 输出：public/assets/player/*.png 与 docs/art/*.png（4 倍预览，作为绘制过程记录）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { encodePng, hex } from './pixel-art';
import type { RGBA } from './pixel-art';

// D-24 调色板：参考 Endesga 32 的明度关系，从中取了 24 色
const C = {
  skin: hex('#f2c4a0'),
  skinShade: hex('#d99e78'),
  hairDark: hex('#2b2440'),
  hairLight: hex('#4a3d63'),
  hoodie: hex('#4d7bd1'),
  hoodieShade: hex('#35589c'),
  shirt: hex('#e6e9f2'),
  shirtShade: hex('#b9c2d8'),
  sport: hex('#58b86f'),
  sportShade: hex('#3d8a52'),
  white: hex('#f7f9ff'),
  pants: hex('#2f3550'),
  pantsDark: hex('#232944'),
  shoe: hex('#e8e8f0'),
  sole: hex('#b9bcc9'),
  eye: hex('#1a1a24'),
  mouth: hex('#b3615d'),
  laptop: hex('#2a2f3d'),
  screen: hex('#6fd3e8'),
  cloud: hex('#8a8fa8'),
  rain: hex('#7fb6e8'),
  headphone: hex('#e05a76'),
  shadow: hex('#0a0a12', 70),
  bagShadow: hex('#4b5166'),
};

const FRAME_W = 32;
const FRAME_H = 48;
const FRAMES = 8;

class Sheet {
  readonly data: Uint8Array;

  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8Array(width * height * 4);
  }

  pixel(x: number, y: number, color: RGBA): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    this.data[i] = color[0];
    this.data[i + 1] = color[1];
    this.data[i + 2] = color[2];
    this.data[i + 3] = color[3];
  }

  rect(x: number, y: number, w: number, h: number, color: RGBA): void {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) {
        this.pixel(px, py, color);
      }
    }
  }
}

function pose(frame: number): { bob: number; swing: number } {
  if (frame >= 6) {
    return { bob: frame === 7 ? 1 : 0, swing: 0 };
  }
  const t = (frame / 6) * Math.PI * 2;
  return { bob: Math.round(Math.abs(Math.sin(t))), swing: Math.round(Math.sin(t) * 2) };
}

function headTopOf(bob: number): number {
  return 6 + bob;
}

function torsoTopOf(bob: number): number {
  return headTopOf(bob) + 14;
}

/** 从顶部到底部逐行偏移绘制斜向肢体（腿 / 手臂） */
function drawSlanted(
  sheet: Sheet,
  ox: number,
  topX: number,
  bottomX: number,
  topY: number,
  height: number,
  width: number,
  color: RGBA,
): void {
  for (let i = 0; i < height; i++) {
    const t = height <= 1 ? 0 : i / (height - 1);
    const x = Math.round(topX + (bottomX - topX) * t);
    sheet.rect(ox + x, topY + i, width, 1, color);
  }
}

function drawBody(sheet: Sheet, frame: number): void {
  const ox = frame * FRAME_W;
  const { bob, swing } = pose(frame);
  const headTop = headTopOf(bob);
  const torsoTop = torsoTopOf(bob);
  const legTop = torsoTop + 13;

  // 影子
  sheet.rect(ox + 9, 46, 14, 1, C.shadow);

  if (frame < 6) {
    // 侧面走路（朝右）：两腿从胯部 x=14 斜向脚，前腿先画在身体前侧
    const stride = swing * 2;
    const backFootX = 14 + stride;
    const frontFootX = 14 - stride;
    const drawLeg = (footX: number, color: RGBA): void => {
      drawSlanted(sheet, ox, 14, footX, legTop, 12, 4, color);
      sheet.rect(ox + footX - 1, 44, 6, 2, C.shoe);
      sheet.rect(ox + footX - 1, 46, 6, 1, C.sole);
    };
    // 先画后腿（裤子颜色调暗），再画前腿
    drawLeg(backFootX, C.pantsDark);
    drawLeg(frontFootX, C.pants);

    // 躯干（皮肤底色，会被衣服覆盖）
    sheet.rect(ox + 12, torsoTop, 8, 13, C.skinShade);

    // 一条手臂，摆动方向与前腿相反
    drawSlanted(sheet, ox, 14, 14 + stride, torsoTop + 1, 11, 3, C.skin);

    // 脖子和头，鼻子在右侧凸出 1 像素
    sheet.rect(ox + 14, headTop + 12, 4, 2, C.skinShade);
    sheet.rect(ox + 10, headTop, 12, 12, C.skin);
    sheet.rect(ox + 22, headTop + 6, 1, 2, C.skin);
    sheet.rect(ox + 10, headTop + 9, 1, 2, C.skinShade);
    return;
  }

  // 腿 + 鞋
  const leftLegX = 11 + swing;
  const rightLegX = 17 - swing;
  sheet.rect(ox + leftLegX, legTop, 4, 12, C.pants);
  sheet.rect(ox + rightLegX, legTop, 4, 12, C.pants);
  sheet.rect(ox + leftLegX, 44, 5, 2, C.shoe);
  sheet.rect(ox + rightLegX, 44, 5, 2, C.shoe);
  sheet.rect(ox + leftLegX, 46, 5, 1, C.sole);
  sheet.rect(ox + rightLegX, 46, 5, 1, C.sole);

  // 躯干（皮肤底色，会被衣服覆盖）
  sheet.rect(ox + 10, torsoTop, 12, 13, C.skinShade);

  // 手臂
  sheet.rect(ox + 7 + swing, torsoTop + 1, 3, 11, C.skin);
  sheet.rect(ox + 22 - swing, torsoTop + 1, 3, 11, C.skin);

  // 脖子和头
  sheet.rect(ox + 14, headTop + 12, 4, 2, C.skinShade);
  sheet.rect(ox + 10, headTop, 12, 12, C.skin);
  sheet.rect(ox + 10, headTop + 9, 1, 2, C.skinShade);
}

function drawClothes(sheet: Sheet, frame: number, variant: string): void {
  const ox = frame * FRAME_W;
  const { bob, swing } = pose(frame);
  const headTop = headTopOf(bob);
  const torsoTop = torsoTopOf(bob);

  if (frame < 6) {
    // 侧面走路：躯干 x=12 宽 8，只画一条手臂，摆动方向与前腿相反
    const stride = swing * 2;
    const armXBottom = 14 + stride;
    const arm = (color: RGBA): void => drawSlanted(sheet, ox, 14, armXBottom, torsoTop + 1, 10, 3, color);

    if (variant === 'shirt') {
      sheet.rect(ox + 12, torsoTop, 8, 13, C.shirt);
      sheet.rect(ox + 14, torsoTop, 4, 2, C.shirtShade);
      for (let y = torsoTop + 4; y < torsoTop + 12; y += 3) {
        sheet.rect(ox + 17, y, 1, 1, C.shirtShade);
      }
      arm(C.shirt);
      return;
    }

    if (variant === 'sport') {
      sheet.rect(ox + 12, torsoTop, 8, 13, C.sport);
      sheet.rect(ox + 12, torsoTop + 3, 8, 2, C.white);
      sheet.rect(ox + 12, torsoTop + 10, 8, 1, C.sportShade);
      arm(C.sport);
      return;
    }

    // hoodie
    sheet.rect(ox + 12, torsoTop, 8, 13, C.hoodie);
    sheet.rect(ox + 11, headTop + 11, 10, 3, C.hoodieShade);
    sheet.rect(ox + 12, torsoTop + 8, 8, 1, C.hoodieShade);
    sheet.rect(ox + 15, torsoTop + 1, 1, 3, C.white);
    sheet.rect(ox + 18, torsoTop + 1, 1, 3, C.white);
    arm(C.hoodie);
    return;
  }

  if (variant === 'shirt') {
    sheet.rect(ox + 10, torsoTop, 12, 13, C.shirt);
    sheet.rect(ox + 13, torsoTop, 6, 2, C.shirtShade);
    for (let y = torsoTop + 4; y < torsoTop + 12; y += 3) {
      sheet.rect(ox + 16, y, 1, 1, C.shirtShade);
    }
    sheet.rect(ox + 7 + swing, torsoTop + 1, 3, 10, C.shirt);
    sheet.rect(ox + 22 - swing, torsoTop + 1, 3, 10, C.shirt);
    return;
  }

  if (variant === 'sport') {
    sheet.rect(ox + 10, torsoTop, 12, 13, C.sport);
    sheet.rect(ox + 10, torsoTop + 3, 12, 2, C.white);
    sheet.rect(ox + 10, torsoTop + 10, 12, 1, C.sportShade);
    sheet.rect(ox + 7 + swing, torsoTop + 1, 3, 10, C.sport);
    sheet.rect(ox + 22 - swing, torsoTop + 1, 3, 10, C.sport);
    return;
  }

  // hoodie
  sheet.rect(ox + 10, torsoTop, 12, 13, C.hoodie);
  sheet.rect(ox + 11, headTop + 11, 10, 3, C.hoodieShade);
  sheet.rect(ox + 12, torsoTop + 8, 8, 1, C.hoodieShade);
  sheet.rect(ox + 15, torsoTop + 1, 1, 3, C.white);
  sheet.rect(ox + 18, torsoTop + 1, 1, 3, C.white);
  sheet.rect(ox + 7 + swing, torsoTop + 1, 3, 10, C.hoodie);
  sheet.rect(ox + 22 - swing, torsoTop + 1, 3, 10, C.hoodie);
}

function drawHair(sheet: Sheet, frame: number, variant: string): void {
  const ox = frame * FRAME_W;
  const { bob } = pose(frame);
  const headTop = headTopOf(bob);

  switch (variant) {
    case 'bob':
      if (frame < 6) {
        // 侧面：头发偏向脑后（左侧），脸露在右侧
        sheet.rect(ox + 10, headTop - 1, 11, 5, C.hairDark);
        sheet.rect(ox + 10, headTop + 4, 3, 8, C.hairDark);
        sheet.rect(ox + 10, headTop + 3, 5, 2, C.hairDark);
        sheet.rect(ox + 11, headTop, 2, 1, C.hairLight);
        break;
      }
      sheet.rect(ox + 9, headTop - 1, 14, 5, C.hairDark);
      sheet.rect(ox + 9, headTop + 4, 2, 8, C.hairDark);
      sheet.rect(ox + 21, headTop + 4, 2, 8, C.hairDark);
      sheet.rect(ox + 10, headTop + 3, 7, 2, C.hairDark);
      sheet.rect(ox + 11, headTop, 2, 1, C.hairLight);
      break;
    case 'messy':
      if (frame < 6) {
        sheet.rect(ox + 10, headTop - 1, 11, 4, C.hairDark);
        sheet.rect(ox + 9, headTop - 3, 2, 2, C.hairDark);
        sheet.rect(ox + 13, headTop - 4, 2, 3, C.hairDark);
        sheet.rect(ox + 17, headTop - 3, 2, 2, C.hairDark);
        sheet.rect(ox + 10, headTop + 3, 2, 4, C.hairDark);
        sheet.rect(ox + 10, headTop + 2, 4, 2, C.hairDark);
        break;
      }
      sheet.rect(ox + 9, headTop - 1, 14, 4, C.hairDark);
      sheet.rect(ox + 10, headTop - 3, 2, 2, C.hairDark);
      sheet.rect(ox + 14, headTop - 4, 2, 3, C.hairDark);
      sheet.rect(ox + 18, headTop - 3, 2, 2, C.hairDark);
      sheet.rect(ox + 9, headTop + 3, 2, 4, C.hairDark);
      sheet.rect(ox + 21, headTop + 3, 2, 4, C.hairDark);
      break;
    case 'recede1':
      sheet.rect(ox + 10, headTop, 12, 2, C.hairDark);
      sheet.rect(ox + 10, headTop + 2, 2, 3, C.hairDark);
      sheet.rect(ox + 20, headTop + 2, 2, 3, C.hairDark);
      sheet.rect(ox + 13, headTop + 2, 3, 1, C.skinShade);
      break;
    case 'recede2':
      sheet.rect(ox + 10, headTop - 1, 12, 1, C.hairLight);
      sheet.rect(ox + 10, headTop + 2, 2, 4, C.hairDark);
      sheet.rect(ox + 20, headTop + 2, 2, 4, C.hairDark);
      sheet.rect(ox + 14, headTop + 2, 4, 1, C.skinShade);
      break;
    default:
      // short
      if (frame < 6) {
        sheet.rect(ox + 10, headTop - 1, 11, 4, C.hairDark);
        sheet.rect(ox + 10, headTop + 4, 3, 4, C.hairDark);
        sheet.rect(ox + 10, headTop + 2, 5, 2, C.hairDark);
        sheet.rect(ox + 11, headTop, 3, 1, C.hairLight);
        break;
      }
      sheet.rect(ox + 9, headTop - 1, 14, 5, C.hairDark);
      sheet.rect(ox + 9, headTop + 4, 2, 4, C.hairDark);
      sheet.rect(ox + 10, headTop + 2, 6, 2, C.hairDark);
      sheet.rect(ox + 11, headTop, 3, 1, C.hairLight);
      break;
  }
}

function drawFace(sheet: Sheet, frame: number, variant: string): void {
  const ox = frame * FRAME_W;
  const { bob } = pose(frame);
  const headTop = headTopOf(bob);

  if (frame < 6) {
    // 侧面只画一只眼睛、一张嘴；黑眼圈也只画一侧
    sheet.rect(ox + 19, headTop + 6, 2, 2, C.eye);
    sheet.rect(ox + 19, headTop + 10, 2, 1, C.mouth);
    if (variant === 'dark_circles') {
      sheet.rect(ox + 19, headTop + 9, 2, 1, C.hairLight);
    }
    return;
  }

  sheet.rect(ox + 13, headTop + 7, 2, 2, C.eye);
  sheet.rect(ox + 18, headTop + 7, 2, 2, C.eye);
  sheet.rect(ox + 15, headTop + 10, 3, 1, C.mouth);

  if (variant === 'dark_circles') {
    sheet.rect(ox + 13, headTop + 9, 2, 1, C.hairLight);
    sheet.rect(ox + 18, headTop + 9, 2, 1, C.hairLight);
  }
}

function drawFx(sheet: Sheet, frame: number, variant: string): void {
  const ox = frame * FRAME_W;
  const { bob } = pose(frame);
  const headTop = headTopOf(bob);
  const torsoTop = torsoTopOf(bob);
  const cloudY = Math.max(0, headTop - 7);

  if (variant === 'cloud' || variant === 'rain') {
    sheet.rect(ox + 13, cloudY, 7, 3, C.cloud);
    sheet.rect(ox + 11, cloudY + 2, 11, 2, C.cloud);
  }

  if (variant === 'rain') {
    for (let i = 0; i < 4; i++) {
      const x = 12 + i * 3;
      const length = 2 + ((frame + i) % 3);
      sheet.rect(ox + x, cloudY + 5, 1, length, C.rain);
    }
  }

  if (variant === 'laptop' || variant === 'laptop_headphones') {
    sheet.rect(ox + 4, torsoTop + 1, 5, 12, C.laptop);
    sheet.rect(ox + 5, torsoTop + 5, 3, 4, C.screen);
    sheet.rect(ox + 9, torsoTop + 1, 1, 3, C.bagShadow);
  }

  if (variant === 'headphones' || variant === 'laptop_headphones') {
    sheet.rect(ox + 9, headTop - 2, 14, 2, C.headphone);
    sheet.rect(ox + 8, headTop + 4, 3, 4, C.headphone);
    sheet.rect(ox + 21, headTop + 4, 3, 4, C.headphone);
  }
}

/* ------------------------------ 图层混合 ------------------------------ */

function blend(target: Uint8Array, source: Uint8Array): void {
  for (let i = 0; i < target.length; i += 4) {
    const a = source[i + 3] / 255;
    if (a === 0) continue;
    target[i] = Math.round(source[i] * a + target[i] * (1 - a));
    target[i + 1] = Math.round(source[i + 1] * a + target[i + 1] * (1 - a));
    target[i + 2] = Math.round(source[i + 2] * a + target[i + 2] * (1 - a));
    target[i + 3] = Math.max(target[i + 3], source[i + 3]);
  }
}

function scale(sheet: Sheet, factor: number): Sheet {
  const out = new Sheet(sheet.width * factor, sheet.height * factor);
  for (let y = 0; y < sheet.height; y++) {
    for (let x = 0; x < sheet.width; x++) {
      const i = (y * sheet.width + x) * 4;
      const color: RGBA = [sheet.data[i], sheet.data[i + 1], sheet.data[i + 2], sheet.data[i + 3]];
      if (color[3] === 0) continue;
      out.rect(x * factor, y * factor, factor, factor, color);
    }
  }
  return out;
}

/* ------------------------------ 输出 ------------------------------ */

const playerDir = new URL('../public/assets/player/', import.meta.url);
const artDir = new URL('../docs/art/', import.meta.url);
mkdirSync(playerDir, { recursive: true });
mkdirSync(artDir, { recursive: true });

const body = new Sheet(FRAME_W * FRAMES, FRAME_H);
for (let frame = 0; frame < FRAMES; frame++) drawBody(body, frame);
writeFileSync(new URL('body-base.png', playerDir), encodePng(body.width, body.height, body.data));

const clothesVariants = ['hoodie', 'shirt', 'sport'];
const hairVariants = ['short', 'bob', 'messy', 'recede1', 'recede2'];
const faceVariants = ['normal', 'dark_circles'];
const fxVariants = ['none', 'cloud', 'rain', 'laptop', 'headphones', 'laptop_headphones'];

function makeLayer(draw: (sheet: Sheet, frame: number) => void): Sheet {
  const sheet = new Sheet(FRAME_W * FRAMES, FRAME_H);
  for (let frame = 0; frame < FRAMES; frame++) draw(sheet, frame);
  return sheet;
}

for (const variant of clothesVariants) {
  const sheet = makeLayer((s, f) => drawClothes(s, f, variant));
  writeFileSync(new URL(`clothes-${variant}.png`, playerDir), encodePng(sheet.width, sheet.height, sheet.data));
}
for (const variant of hairVariants) {
  const sheet = makeLayer((s, f) => drawHair(s, f, variant));
  writeFileSync(new URL(`hair-${variant}.png`, playerDir), encodePng(sheet.width, sheet.height, sheet.data));
}
for (const variant of faceVariants) {
  const sheet = makeLayer((s, f) => drawFace(s, f, variant));
  writeFileSync(new URL(`face-${variant}.png`, playerDir), encodePng(sheet.width, sheet.height, sheet.data));
}
for (const variant of fxVariants) {
  const sheet = makeLayer((s, f) => drawFx(s, f, variant));
  writeFileSync(new URL(`fx-${variant}.png`, playerDir), encodePng(sheet.width, sheet.height, sheet.data));
}

// 绘制过程图：一层层叠加，4 倍最近邻放大
function composePreview(
  layers: { draw: (sheet: Sheet, frame: number) => void }[],
  frame: number,
  factor: number,
): Sheet {
  const combined = new Sheet(FRAME_W, FRAME_H);
  for (const layer of layers) {
    const sheet = new Sheet(FRAME_W, FRAME_H);
    layer.draw(sheet, frame);
    blend(combined.data, sheet.data);
  }
  return scale(combined, factor);
}

const stack = [
  { draw: (s: Sheet, f: number) => drawBody(s, f) },
  { draw: (s: Sheet, f: number) => drawClothes(s, f, 'hoodie') },
  { draw: (s: Sheet, f: number) => drawHair(s, f, 'short') },
  { draw: (s: Sheet, f: number) => drawFace(s, f, 'normal') },
  { draw: (s: Sheet, f: number) => drawFx(s, f, 'none') },
];

const steps = ['01-body', '02-clothes', '03-hair', '04-face', '05-fx'];
steps.forEach((name, index) => {
  const sheet = composePreview(stack.slice(0, index + 1), 0, 6);
  writeFileSync(new URL(`${name}.png`, artDir), encodePng(sheet.width, sheet.height, sheet.data));
});

// 走路序列总览
const walk = new Sheet(FRAME_W * 6, FRAME_H);
for (let frame = 0; frame < 6; frame++) {
  const combined = new Sheet(FRAME_W, FRAME_H);
  for (const layer of stack) {
    // 各图层按整张帧图布局绘制，再裁出当前帧，避免帧内偏移越界
    const sheet = new Sheet(FRAME_W * FRAMES, FRAME_H);
    layer.draw(sheet, frame);
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        const src = (y * (FRAME_W * FRAMES) + frame * FRAME_W + x) * 4;
        const dst = (y * FRAME_W + x) * 4;
        const alpha = sheet.data[src + 3] / 255;
        if (alpha === 0) continue;
        combined.data[dst] = Math.round(sheet.data[src] * alpha + combined.data[dst] * (1 - alpha));
        combined.data[dst + 1] = Math.round(sheet.data[src + 1] * alpha + combined.data[dst + 1] * (1 - alpha));
        combined.data[dst + 2] = Math.round(sheet.data[src + 2] * alpha + combined.data[dst + 2] * (1 - alpha));
        combined.data[dst + 3] = Math.max(combined.data[dst + 3], sheet.data[src + 3]);
      }
    }
  }
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const i = (y * FRAME_W + x) * 4;
      const o = ((y * (FRAME_W * 6)) + frame * FRAME_W + x) * 4;
      walk.data[o] = combined.data[i];
      walk.data[o + 1] = combined.data[i + 1];
      walk.data[o + 2] = combined.data[i + 2];
      walk.data[o + 3] = combined.data[i + 3];
    }
  }
}
const walkScaled = scale(walk, 4);
writeFileSync(new URL('06-walk-strip.png', artDir), encodePng(walkScaled.width, walkScaled.height, walkScaled.data));

// 外观组合预览：默认 / 黑眼圈 + 乌云 / 电脑包 + 耳机 / 发际线 + 衬衫
const combos: { clothes: string; hair: string; face: string; fx: string }[] = [
  { clothes: 'hoodie', hair: 'short', face: 'normal', fx: 'none' },
  { clothes: 'hoodie', hair: 'short', face: 'dark_circles', fx: 'cloud' },
  { clothes: 'hoodie', hair: 'short', face: 'normal', fx: 'laptop_headphones' },
  { clothes: 'shirt', hair: 'recede2', face: 'normal', fx: 'none' },
];

const gap = 8;
const comboW = (FRAME_W + gap) * combos.length - gap;
const comboSheet = new Sheet(comboW, FRAME_H);
combos.forEach((combo, index) => {
  const layers = [
    { key: 'body', variant: 'base' },
    { key: 'clothes', variant: combo.clothes },
    { key: 'hair', variant: combo.hair },
    { key: 'face', variant: combo.face },
    { key: 'fx', variant: combo.fx },
  ];
  const combined = new Sheet(FRAME_W, FRAME_H);
  for (const layer of layers) {
    const sheet = new Sheet(FRAME_W * FRAMES, FRAME_H);
    if (layer.key === 'body') drawBody(sheet, 0);
    if (layer.key === 'clothes') drawClothes(sheet, 0, layer.variant);
    if (layer.key === 'hair') drawHair(sheet, 0, layer.variant);
    if (layer.key === 'face') drawFace(sheet, 0, layer.variant);
    if (layer.key === 'fx') drawFx(sheet, 0, layer.variant);
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        const src = (y * (FRAME_W * FRAMES) + x) * 4;
        const dst = (y * FRAME_W + x) * 4;
        const alpha = sheet.data[src + 3] / 255;
        if (alpha === 0) continue;
        combined.data[dst] = Math.round(sheet.data[src] * alpha + combined.data[dst] * (1 - alpha));
        combined.data[dst + 1] = Math.round(sheet.data[src + 1] * alpha + combined.data[dst + 1] * (1 - alpha));
        combined.data[dst + 2] = Math.round(sheet.data[src + 2] * alpha + combined.data[dst + 2] * (1 - alpha));
        combined.data[dst + 3] = Math.max(combined.data[dst + 3], sheet.data[src + 3]);
      }
    }
  }
  const offsetX = index * (FRAME_W + gap);
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const src = (y * FRAME_W + x) * 4;
      const dst = (y * comboW + offsetX + x) * 4;
      comboSheet.data[dst] = combined.data[src];
      comboSheet.data[dst + 1] = combined.data[src + 1];
      comboSheet.data[dst + 2] = combined.data[src + 2];
      comboSheet.data[dst + 3] = combined.data[src + 3];
    }
  }
});
const comboScaled = scale(comboSheet, 4);
writeFileSync(new URL('07-variants.png', artDir), encodePng(comboScaled.width, comboScaled.height, comboScaled.data));

console.log('✅ 已生成主角分层图与 docs/art 过程图');
