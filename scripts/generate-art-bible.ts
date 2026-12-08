/**
 * 生成 docs/art/bible-good-bad.png：不用文字也能检查的正反例对照。
 * 运行：npm run art:bible。画布逻辑分辨率 480×270，输出 2 倍像素图。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ART_PALETTE, ART_PALETTE_GROUPS } from '../src/core/sceneryTypes';
import { hex, PixelCanvas, scaleNearest } from './pixel-art';

const OUT = join(process.cwd(), 'docs', 'art');
mkdirSync(OUT, { recursive: true });
const canvas = new PixelCanvas(480, 294);
const C = {
  panel: hex('#1a1a24'), line: hex('#4b5166'), paper: hex('#d8c9ae'),
  sky: hex('#5f8fbd'), shade: hex('#4b5166'), warm: hex('#f0d79a'),
  brick: hex('#a86658'), leaf: hex('#4f7d57'), green: hex('#79a85f'),
  light: hex('#ffd76a'), white: hex('#f7f9ff'), ink: hex('#2b2440'),
  ground: hex('#6b6f78'), red: hex('#b3615d'), blue: hex('#5d7896'),
};

canvas.rect(0, 0, 480, 294, C.panel);
canvas.rect(8, 8, 464, 30, hex('#2b2440'));
canvas.rect(14, 15, 10, 10, C.warm);
// 标题以像素块示意，避免在离线脚本里引入中文字体依赖。
for (let i = 0; i < 18; i++) canvas.rect(34 + i * 7, 18 + (i % 3), 4, 3, i % 4 ? C.paper : C.warm);

const panels = [
  { x: 10, y: 48, w: 224, h: 104, good: true, code: 'A' },
  { x: 246, y: 48, w: 224, h: 104, good: false, code: 'A' },
  { x: 10, y: 164, w: 224, h: 104, good: true, code: 'B' },
  { x: 246, y: 164, w: 224, h: 104, good: false, code: 'B' },
];

function panelFrame(p: (typeof panels)[number]): void {
  canvas.outline(p.x, p.y, p.w, p.h, p.good ? C.green : C.red, 1);
  canvas.rect(p.x + 6, p.y + 6, 24, 12, p.good ? C.green : C.red);
  // ✓ / ×
  if (p.good) {
    canvas.line(p.x + 11, p.y + 12, p.x + 14, p.y + 15, C.white, 1);
    canvas.line(p.x + 14, p.y + 15, p.x + 20, p.y + 9, C.white, 1);
  } else {
    canvas.line(p.x + 12, p.y + 9, p.x + 19, p.y + 16, C.white, 1);
    canvas.line(p.x + 19, p.y + 9, p.x + 12, p.y + 16, C.white, 1);
  }
}

function skyAndGround(x: number, y: number, w: number, h: number): void {
  canvas.rect(x + 1, y + 1, w - 2, 60, C.sky);
  canvas.rect(x + 1, y + 60, w - 2, h - 61, C.ground);
  canvas.rect(x + 1, y + 60, w - 2, 3, C.paper);
}

function building(x: number, y: number, w: number, h: number, good: boolean): void {
  canvas.rect(x, y, w, h, good ? C.brick : C.blue);
  if (good) {
    // 左上高光、右下冷阴影、无黑描边。
    canvas.rect(x, y, 5, h, hex('#c47b5b'));
    canvas.rect(x + w - 8, y, 8, h, C.shade);
    canvas.rect(x - 3, y - 6, w + 3, 7, C.paper);
  } else {
    canvas.outline(x, y, w, h, C.ink, 2);
    canvas.rect(x - 4, y - 7, w + 8, 5, C.ink);
  }
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const wx = x + 13 + col * 24;
      const wy = y + 15 + row * 24;
      canvas.rect(wx, wy, 12, 13, good ? C.blue : C.light);
      if (good) {
        canvas.rect(wx + 2, wy + 2, 7, 2, hex('#8fa3b8'));
        if ((row + col) % 2 === 0) canvas.rect(wx, wy, 12, 13, hex('#f0d79a', 90));
      }
    }
  }
  canvas.rect(x + w / 2 - 8, y + h - 23, 16, 23, C.ink);
}

function person(x: number, groundY: number, good: boolean, scale = 1): void {
  // 32×48 的缩小示意；脚底统一落在 groundY。
  const y = groundY - 34 * scale;
  canvas.rect(x + 5 * scale, y, 8 * scale, 8 * scale, hex('#f2c4a0'));
  canvas.rect(x + 4 * scale, y - 2 * scale, 10 * scale, 4 * scale, C.ink);
  canvas.rect(x + 4 * scale, y + 8 * scale, 10 * scale, 12 * scale, good ? hex('#4d7bd1') : C.light);
  canvas.rect(x + 5 * scale, y + 20 * scale, 4 * scale, 12 * scale, C.ink);
  canvas.rect(x + 10 * scale, y + 20 * scale, 4 * scale, 12 * scale, C.ink);
  if (good) {
    canvas.outline(x + 4 * scale, y - 2 * scale, 10 * scale, 22 * scale, C.ink, 1);
  }
}

for (const p of panels) {
  panelFrame(p);
  const ix = p.x + 10;
  const iy = p.y + 24;
  const iw = p.w - 20;
  const ih = p.h - 32;
  skyAndGround(ix, iy, iw, ih);
  if (p.code === 'A') {
    if (p.good) {
      building(ix + 24, iy + 20, 94, 61, true);
      person(ix + 142, iy + 85, true, 1.25);
      // 左上光：建筑左侧亮、右侧冷；地面影子向右。
      canvas.rect(ix + 136, iy + 83, 24, 3, hex('#4b5166', 110));
    } else {
      building(ix + 20, iy + 12, 104, 69, false);
      person(ix + 146, iy + 69, false, 0.8);
      // 错误：光源在右、影子向左；人物和门比例失衡。
      canvas.rect(ix + 120, iy + 72, 20, 3, hex('#2b2440', 120));
      canvas.rect(ix + 112, iy + 74, 12, 3, hex('#2b2440', 100));
    }
  } else if (p.good) {
    // 尺寸基准：人 48、门 52、层高 40、路灯 90、树 112（示意缩放）。
    const base = iy + 82;
    person(ix + 14, base, true, 1);
    canvas.rect(ix + 58, base - 37, 22, 37, C.paper);
    canvas.rect(ix + 62, base - 32, 14, 32, C.ink);
    canvas.rect(ix + 56, base - 41, 26, 5, C.brick);
    canvas.rect(ix + 104, base - 64, 3, 64, C.ink);
    canvas.rect(ix + 104, base - 64, 14, 4, C.ink);
    canvas.rect(ix + 114, base - 61, 7, 5, C.light);
    canvas.rect(ix + 150, base - 66, 7, 66, hex('#8a6248'));
    canvas.rect(ix + 132, base - 78, 43, 30, C.green);
    canvas.rect(ix + 140, base - 86, 28, 20, C.leaf);
    for (let h = 0; h < 40; h += 8) canvas.rect(ix + 84, base - 78 - h, 8, 2, C.paper);
  } else {
    // 错误：门比人矮、路灯和树一样高、角色漂在地面上。
    const base = iy + 82;
    person(ix + 20, base - 12, false, 1.35);
    canvas.rect(ix + 68, base - 20, 20, 20, C.paper);
    canvas.rect(ix + 72, base - 16, 12, 16, C.ink);
    canvas.rect(ix + 112, base - 38, 3, 38, C.ink);
    canvas.rect(ix + 112, base - 38, 14, 4, C.ink);
    canvas.rect(ix + 154, base - 36, 6, 36, hex('#8a6248'));
    canvas.rect(ix + 140, base - 48, 36, 20, C.green);
    canvas.rect(ix + 12, base - 3, 188, 2, C.red);
  }
}

// 底部色板：七组按行排列，总数与 core 的 D-40 常量一致。
const groups = Object.entries(ART_PALETTE_GROUPS);
const swatchY = 276;
const swatchRows = [groups.slice(0, 6), groups.slice(6)];
for (const [row, rowGroups] of swatchRows.entries()) {
  let swatchX = 14;
  for (const [, colors] of rowGroups) {
    for (const color of colors) {
      canvas.rect(swatchX, swatchY + row * 7, 5, 4, hex(color));
      swatchX += 6;
    }
    swatchX += 5;
  }
}

const output = scaleNearest(canvas, 2);
writeFileSync(join(OUT, 'bible-good-bad.png'), output.png());
console.log(`已生成 bible-good-bad.png：${ART_PALETTE.length} 色，${output.width}×${output.height}`);
