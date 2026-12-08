/**
 * 离线生成建筑、地标、道具、季节帧和图集 manifest。
 * 运行：npm run art:buildings
 * 所有图像均为原创程序化像素图；招牌文字不烘焙。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashPixels, hex, pick, PixelCanvas, rng } from './pixel-art';
import type { BuildingTemplate, SceneryFrame, SceneryManifest } from '../src/core/sceneryTypes';

const OUT = join(process.cwd(), 'public', 'assets', 'scenery');
mkdirSync(OUT, { recursive: true });

// 全部颜色来自 docs/art-bible.md 的 D-40 总色板（D-24 + 16 个场景色）。
const C = {
  outline: hex('#2b2440'), shadow: hex('#4b5166'), dark: hex('#2f3550'),
  glass: hex('#5d7896'), glassLight: hex('#8fa3b8'), warm: hex('#f0d79a'),
  lamp: hex('#ffd76a'), red: hex('#b3615d'), white: hex('#e6e9f2'),
  brick: hex('#a86658'), brickLight: hex('#c47b5b'), tile: hex('#d8c9ae'),
  concrete: hex('#9a9384'), cold: hex('#5d7896'), green: hex('#4f7d57'),
  leaf: hex('#79a85f'), yellow: hex('#d6b85c'), flower: hex('#e05a76'),
  wood: hex('#8a6248'), metal: hex('#8a8fa8'), snow: hex('#e8e8f0'),
};

interface Asset {
  key: string;
  canvas: PixelCanvas;
  group?: SceneryFrame['group'];
  glow?: PixelCanvas;
  template?: BuildingTemplate | 'landmark' | 'prop' | 'season' | 'ground' | 'skyline';
  seed?: number;
  seasonal?: boolean;
}

const assets: Asset[] = [];
const add = (asset: Asset): void => { assets.push(asset); };
const contentHashes = new Map<string, string>();

function building(template: BuildingTemplate, variant: number): Asset {
  const random = rng(1000 + template.length * 97 + variant * 131);
  const w = 112 + Math.floor(random() * 34);
  // 美术基准：普通层高 40，底层 56（容纳 52 高的门），屋顶 / 勒脚另计。
  const floors = template === 'hometown' ? 1 + (variant % 2)
    : template === 'shop' ? 1 + (variant % 3)
    : 2 + (variant % 4);
  const floorH = 40;
  const groundH = 56;
  const top = 12;
  const baseY = top + groundH + (floors - 1) * floorH;
  const h = baseY + 8;
  const groundTop = baseY - groundH;
  const roofY = groundTop - (floors - 1) * floorH;
  const c = new PixelCanvas(w, h);
  const glow = new PixelCanvas(w, h);
  const wall = template === 'dorm' ? pick(random, [C.brick, C.brickLight, C.tile])
    : template === 'teaching' ? pick(random, [C.tile, C.concrete, C.brickLight])
    : template === 'office' ? pick(random, [C.cold, C.glass, C.shadow])
    : template === 'shop' ? pick(random, [C.brickLight, C.tile, C.red])
    : template === 'old_residential' ? pick(random, [C.concrete, C.brick, C.tile])
    : pick(random, [C.tile, C.brickLight, C.concrete]);
  const left = 5;
  const bodyH = h - top - 8;
  c.rect(left, top, w - 10, bodyH, wall);
  c.rect(left, top, 7, bodyH, hex('#f7f9ff', 24));
  c.rect(w - 14, top, 9, bodyH, hex('#2b2440', 42));
  c.rect(left, h - 15, w - 10, 7, C.shadow);
  c.rect(left, h - 8, w - 10, 8, C.outline);

  // 屋顶：平屋顶 / 女儿墙 / 坡顶
  if (template === 'hometown' || (template === 'old_residential' && variant % 3 === 0)) {
    for (let y = 0; y < 12; y++) c.line(2, roofY - 12 + y, w - 2, roofY - 12 + y, y % 2 ? C.red : C.brick, 2);
  } else {
    c.rect(left - 2, roofY - 6, w - 6, 6, C.dark);
    c.rect(left + 3, roofY - 10, w - 16, 5, C.concrete);
    if (variant % 3 === 0) {
      c.rect(w - 32, roofY - 21, 20, 12, C.metal);
      c.rect(w - 29, roofY - 24, 14, 3, C.glassLight);
    }
  }

  const cols = template === 'office' ? 5 : 4;
  const cellW = (w - 24) / cols;
  const winW = Math.min(20, Math.floor(cellW - 9));
  const winH = template === 'office' ? 20 : 16;
  for (let floor = 0; floor < floors; floor++) {
    // 底层留给大门 / 店面；其上每 40px 一层，窗在层内居中偏上。
    if (floor === 0 && template !== 'shop') continue;
    const y = floor === 0 ? groundTop + 10 : groundTop - floor * floorH + 10;
    for (let col = 0; col < cols; col++) {
      if (random() < 0.12) continue;
      const x = 14 + col * cellW;
      const lit = random() > 0.58;
      c.rect(x - 1, y - 1, winW + 2, winH + 2, C.outline);
      c.rect(x, y, winW, winH, lit ? C.warm : C.glass);
      c.rect(x + 2, y + 2, Math.max(2, winW - 5), 2, C.glassLight);
      c.rect(x + Math.floor(winW / 2), y, 1, winH, C.dark);
      if (lit) glow.rect(x, y, winW, winH, hex('#ffd76a', 190));
      if (variant % 4 === 1 && floor > 0 && col % 2 === 0) {
        c.rect(x + winW - 2, y + winH + 2, 10, 6, C.metal);
        c.rect(x + winW, y + winH + 3, 7, 2, C.glassLight);
      }
      if (template === 'old_residential' && variant % 3 === 1 && floor > 0) {
        c.line(x - 2, y + winH + 3, x + winW + 3, y + winH + 3, C.metal);
        c.line(x - 2, y + winH + 3, x - 2, y + winH + 9, C.metal);
        c.line(x + winW + 3, y + winH + 3, x + winW + 3, y + winH + 9, C.metal);
      }
    }
  }

  // 门与招牌底板（无文字）
  const doorW = template === 'shop' ? 34 : 24;
  const doorH = template === 'hometown' ? 44 : 52;
  const doorBottom = baseY - 4;
  const doorX = Math.floor(w / 2 - doorW / 2);
  c.rect(doorX - 2, doorBottom - doorH - 2, doorW + 4, doorH + 4, C.outline);
  c.rect(doorX, doorBottom - doorH, doorW, doorH, template === 'shop' ? C.glass : C.dark);
  c.rect(doorX + 3, doorBottom - doorH + 5, doorW - 6, 3, C.glassLight);
  c.pixel(doorX + doorW - 5, doorBottom - 26, C.lamp);
  if (template === 'shop') {
    c.rect(16, groundTop + 5, w - 32, 15, C.red);
    c.rect(19, groundTop + 8, w - 38, 3, hex('#f7f9ff', 45));
    for (let x = 14; x < w - 14; x += 12) c.rect(x, groundTop + 21, 7, 5, variant % 2 ? C.white : C.red);
  }
  if (variant % 4 === 2) {
    c.line(w - 18, roofY + 4, w - 18, baseY - 20, C.metal, 2);
    c.line(w - 18, roofY + 24, w - 30, roofY + 24, C.metal, 2);
  }
  if (variant % 5 === 0) {
    for (let i = 0; i < 16; i++) {
      const x = 8 + (i % 4) * 3;
      const y = baseY - 48 - Math.floor(i / 4) * 5;
      c.rect(x, y, 3, 4, i % 2 ? C.green : C.leaf);
    }
  }
  // 每学年固定使用两个变体：0/1→year1，2/3→year2，4/5→year3，6/7→year4。
  // core 只请求当前学年的两个编号，避免图集已分包但资源尚未加载。
  return { key: `building_${template}_${variant}`, canvas: c, glow, template, seed: 1000 + variant * 131, group: `year${Math.floor(variant / 2) + 1}` as SceneryFrame['group'] };
}

const templates: BuildingTemplate[] = ['dorm', 'teaching', 'office', 'shop', 'old_residential', 'hometown'];
for (const template of templates) for (let variant = 0; variant < 8; variant++) add(building(template, variant));

interface LandmarkSpec {
  key: string;
  base: BuildingTemplate;
  /** 在基础建筑上叠加大轮廓部件；不烘焙文字。 */
  draw: (c: PixelCanvas, w: number, h: number) => void;
}

const mid = (w: number): number => Math.floor(w / 2);

const LANDMARK_SPECS: LandmarkSpec[] = [
  {
    key: 'landmark_train_station',
    base: 'dorm',
    draw: (c, w, h) => {
      c.rect(8, 20, w - 16, 8, C.metal);
      c.rect(14, 28, 5, h - 36, C.metal);
      c.rect(w - 19, 28, 5, h - 36, C.metal);
      c.rect(mid(w) - 8, 34, 16, 16, C.white);
      c.rect(mid(w) - 1, 36, 2, 8, C.dark);
    },
  },
  {
    key: 'landmark_school_gate',
    base: 'dorm',
    draw: (c, w, h) => {
      c.rect(10, h - 76, 14, 68, C.brick);
      c.rect(w - 24, h - 76, 14, 68, C.brick);
      c.rect(6, h - 82, w - 12, 13, C.dark);
    },
  },
  {
    key: 'landmark_dorm',
    base: 'dorm',
    draw: (c, w, h) => {
      for (let y = h - 122; y < h - 40; y += 40) c.rect(10, y, w - 20, 6, C.concrete);
      c.rect(14, h - 96, 10, 8, C.white);
      c.rect(w - 26, h - 56, 10, 8, C.white);
    },
  },
  {
    key: 'landmark_library',
    base: 'teaching',
    draw: (c, w, h) => {
      for (let x = 18; x < w - 18; x += 18) c.rect(x, h - 52, 8, 40, C.white);
      c.rect(12, h - 16, w - 24, 8, C.concrete);
    },
  },
  {
    key: 'landmark_canteen',
    base: 'dorm',
    draw: (c, w) => {
      c.rect(16, 26, w - 32, 10, C.red);
      c.rect(22, 39, w - 44, 4, C.warm);
    },
  },
  {
    key: 'landmark_teaching_main',
    base: 'teaching',
    draw: (c, w) => {
      c.rect(mid(w) - 14, 0, 28, 26, C.tile);
      c.rect(mid(w) - 9, 6, 18, 12, C.white);
      c.rect(mid(w) - 1, 8, 2, 6, C.dark);
      c.rect(mid(w) - 1, 11, 5, 2, C.dark);
    },
  },
  {
    key: 'landmark_auditorium',
    base: 'teaching',
    draw: (c, w) => {
      c.rect(20, 10, w - 40, 18, C.red);
      c.rect(mid(w) - 2, 0, 4, 16, C.metal);
    },
  },
  {
    key: 'landmark_playground_stage',
    base: 'dorm',
    draw: (c, w, h) => {
      c.rect(10, h - 64, w - 20, 6, C.metal);
      c.rect(16, h - 58, 5, 50, C.metal);
      c.rect(w - 21, h - 58, 5, 50, C.metal);
      c.rect(mid(w) - 12, h - 26, 24, 18, C.brick);
    },
  },
  {
    key: 'landmark_office',
    base: 'office',
    draw: (c, w, h) => {
      for (let x = 10; x < w - 10; x += 12) c.rect(x, 30, 8, h - 60, C.glassLight);
      c.rect(10, 8, w - 20, 8, C.dark);
    },
  },
  {
    key: 'landmark_subway',
    base: 'office',
    draw: (c, w, h) => {
      c.rect(8, 20, w - 16, 8, C.metal);
      c.rect(14, 28, 5, h - 36, C.metal);
      c.rect(w - 19, 28, 5, h - 36, C.metal);
      c.rect(20, h - 30, w - 40, 6, C.concrete);
      c.rect(w - 40, 34, 4, 30, C.metal);
      c.rect(w - 46, 30, 16, 10, C.cold);
    },
  },
  {
    key: 'landmark_convenience_store',
    base: 'shop',
    draw: (c, w, h) => {
      for (let x = 8; x < w - 8; x += 12) c.rect(x, 22, 6, 10, (x / 12) % 2 === 0 ? C.red : C.white);
      c.rect(12, h - 60, w - 24, 34, C.glassLight);
      c.rect(14, h - 58, 8, 30, C.white);
      c.rect(w - 30, 8, 20, 10, C.lamp);
    },
  },
  {
    key: 'landmark_shopping_arch',
    base: 'shop',
    draw: (c, w, h) => {
      c.rect(12, h - 80, 12, 72, C.dark);
      c.rect(w - 24, h - 80, 12, 72, C.dark);
      c.rect(8, h - 88, w - 16, 12, C.flower);
      c.rect(12, h - 84, w - 24, 3, C.lamp);
    },
  },
  {
    key: 'landmark_club_center',
    base: 'teaching',
    draw: (c, w, h) => {
      for (let x = 14; x < w - 14; x += 20) c.rect(x, 26, 10, 26, (x / 20) % 2 === 0 ? C.yellow : C.red);
      c.rect(10, h - 58, w - 20, 8, C.red);
      c.rect(14, h - 50, w - 28, 3, C.warm);
    },
  },
  {
    key: 'landmark_hometown',
    base: 'hometown',
    draw: (c, w, h) => {
      c.rect(4, 18, w - 8, 10, C.dark);
      c.rect(8, 14, w - 16, 6, C.brick);
      c.rect(w - 30, 4, 10, 16, C.brick);
      c.rect(10, h - 24, w - 20, 16, C.concrete);
    },
  },
  {
    key: 'landmark_summer_choice',
    base: 'shop',
    draw: (c, w, h) => {
      c.rect(mid(w) - 3, 24, 6, h - 34, C.metal);
      c.rect(mid(w) - 30, 30, 28, 12, C.green);
      c.rect(mid(w) - 34, 34, 6, 4, C.green);
      c.rect(mid(w) + 2, 48, 28, 12, C.yellow);
      c.rect(mid(w) + 28, 52, 6, 4, C.yellow);
    },
  },
  {
    key: 'landmark_major_building',
    base: 'teaching',
    draw: (c, w) => {
      c.rect(mid(w) - 20, 0, 40, 22, C.tile);
      c.rect(mid(w) - 12, 0, 24, 10, C.brick);
      c.rect(mid(w) - 6, 26, 12, 12, C.yellow);
    },
  },
  {
    key: 'landmark_exam_hall',
    base: 'teaching',
    draw: (c, w, h) => {
      for (let x = 14; x < w - 14; x += 22) {
        c.rect(x, h - 52, 14, 44, C.dark);
        c.rect(x + 2, h - 48, 10, 6, C.warm);
      }
      c.rect(mid(w) - 10, 22, 20, 20, C.white);
      c.rect(mid(w) - 1, 25, 2, 8, C.dark);
    },
  },
  {
    key: 'landmark_competition_arena',
    base: 'office',
    draw: (c, w) => {
      c.rect(8, 14, w - 16, 12, C.cold);
      c.rect(16, 8, w - 32, 8, C.cold);
      c.rect(mid(w) - 18, 30, 36, 16, C.dark);
      c.rect(mid(w) - 14, 34, 10, 8, C.lamp);
      c.rect(mid(w) + 4, 34, 10, 8, C.lamp);
    },
  },
  {
    key: 'landmark_comic_con',
    base: 'shop',
    draw: (c, w, h) => {
      c.rect(10, h - 84, w - 20, 12, C.flower);
      c.rect(14, h - 72, w - 28, 6, C.yellow);
      c.rect(18, h - 66, 8, 58, C.flower);
      c.rect(w - 26, h - 66, 8, 58, C.flower);
      c.rect(24, 20, 8, 10, C.yellow);
      c.rect(38, 16, 8, 10, C.cold);
      c.rect(w - 34, 20, 8, 10, C.flower);
    },
  },
  {
    key: 'landmark_study_room',
    base: 'dorm',
    draw: (c, w, h) => {
      for (let x = 12; x < w - 12; x += 16) {
        c.rect(x, h - 96, 12, 26, C.wood);
        for (let y = h - 92; y < h - 74; y += 6) c.rect(x + 2, y, 8, 3, C.warm);
      }
      c.rect(12, 22, 24, 10, C.lamp);
    },
  },
  {
    key: 'landmark_rental',
    base: 'old_residential',
    draw: (c, w, h) => {
      for (let y = h - 110; y < h - 40; y += 34) c.rect(8, y, w - 16, 5, C.concrete);
      c.rect(12, h - 88, 12, 8, C.white);
      c.rect(w - 26, h - 54, 12, 8, C.white);
      c.rect(20, h - 30, w - 40, 2, C.metal);
      c.rect(24, h - 28, 8, 12, C.white);
      c.rect(36, h - 28, 8, 10, C.red);
    },
  },
  {
    key: 'landmark_job_fair',
    base: 'shop',
    draw: (c, w, h) => {
      for (let x = 6; x < w - 6; x += 14) c.rect(x, 16, 7, 12, (x / 14) % 2 === 0 ? C.red : C.white);
      c.rect(6, 28, w - 12, 5, C.dark);
      for (let x = 12; x < w - 12; x += 24) {
        c.rect(x, h - 56, 18, 30, C.white);
        c.rect(x + 2, h - 52, 14, 4, C.glass);
      }
    },
  },
  {
    key: 'landmark_interview_building',
    base: 'office',
    draw: (c, w, h) => {
      c.rect(mid(w) - 8, 26, 16, h - 40, C.glassLight);
      c.rect(mid(w) - 10, h - 56, 20, 48, C.dark);
      c.rect(mid(w) - 1, h - 54, 2, 44, C.white);
      c.rect(10, 10, w - 20, 8, C.cold);
    },
  },
  {
    key: 'landmark_scenic',
    base: 'hometown',
    draw: (c, w, h) => {
      c.rect(10, 16, w - 20, 8, C.dark);
      c.rect(18, 10, w - 36, 8, C.brick);
      c.rect(22, 24, 6, h - 34, C.wood);
      c.rect(w - 28, 24, 6, h - 34, C.wood);
      c.rect(26, h - 20, w - 52, 8, C.concrete);
    },
  },
];

function landmark(spec: LandmarkSpec, variant: number): Asset {
  const base = building(spec.base, variant);
  const c = base.canvas;
  const w = c.width;
  const h = c.height;
  // 地标轮廓：顶部标牌底板 + 各自的识别部件，不烘焙文字。
  c.rect(mid(w) - 24, 2, 48, 12, C.dark);
  c.rect(mid(w) - 19, 5, 38, 3, C.warm);
  spec.draw(c, w, h);
  base.key = spec.key;
  base.group = 'common';
  base.template = 'landmark';
  return base;
}

LANDMARK_SPECS.forEach((spec, index) => add(landmark(spec, index)));

function prop(key: string, draw: (c: PixelCanvas) => void, w = 40, h = 60, seasons?: boolean): void {
  const c = new PixelCanvas(w, h);
  draw(c);
  add({ key, canvas: c, group: 'common', template: 'prop', seasonal: seasons });
}

function lamp(key: string, color: typeof C.metal, height = 88): void {
  const c = new PixelCanvas(64, height + 2);
  const glow = new PixelCanvas(64, height + 2);
  c.rect(26, 12, 3, height - 12, color);
  c.rect(26, 10, 15, 4, color);
  c.rect(36, 13, 9, 6, C.lamp);
  c.rect(22, height - 4, 12, 4, C.dark);
  // 光晕独立成帧，夜晚以 ADD 混合；白天不可见。
  const halo = [
    [24, 8, 34, 18, 22], [28, 4, 26, 26, 34],
    [32, 8, 18, 18, 48], [36, 12, 10, 9, 120],
  ] as const;
  for (const [x, y, w, h, alpha] of halo) glow.rect(x, y, w, h, hex('#ffd76a', alpha));
  add({ key, canvas: c, glow, group: 'common', template: 'prop' });
}
lamp('lamp_campus', C.metal, 88);
lamp('lamp_city', C.dark, 92);
lamp('lamp_old', C.wood, 82);

function tree(key: string, season: 'spring' | 'summer' | 'autumn' | 'winter'): void {
  const h = key === 'tree_bare' ? 128 : key === 'tree_camphor' ? 122 : 112;
  const c = new PixelCanvas(74, h);
  c.rect(34, h - 50, 8, 46, C.wood);
  c.rect(38, h - 46, 5, 39, C.shadow);
  c.line(37, 72, 22, 52, C.wood, 3);
  c.line(39, 68, 53, 47, C.wood, 3);
  const leafColor = season === 'spring' ? hex('#e05a76') : season === 'summer' ? C.leaf : season === 'autumn' ? C.yellow : C.wood;
  // 秋季不再保留夏天的暗绿：银杏整树金色，其余树种转橙红，暗部用暖棕。
  const shadeColor = season === 'autumn' ? hex('#8a6248') : hex('#4f7d57');
  if (season !== 'winter') {
    const clusters = [[20,38,28,24],[34,22,28,28],[45,40,23,23],[14,48,24,19]];
    clusters.forEach(([x,y,w,hh], i) => {
      c.rect(x, y, w, hh, i % 2 ? leafColor : shadeColor);
      c.rect(x + 5, y + 4, Math.max(4, w - 13), 4, hex('#f7f9ff', 28));
      c.rect(x + 3, y + hh - 6, w - 7, 5, hex('#2b2440', 35));
    });
  } else {
    c.line(22, 52, 14, 35, C.wood, 2);
    c.line(52, 48, 60, 30, C.wood, 2);
    c.line(28, 42, 24, 25, C.wood, 2);
    c.rect(30, 99, 18, 3, C.snow);
  }
  add({ key: `${key}.${season}`, canvas: c, group: 'common', template: 'season', seasonal: true });
}
for (const key of ['tree_ginkgo', 'tree_plane', 'tree_camphor', 'tree_cherry', 'tree_bare']) {
  for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) tree(key, season);
}

prop('bench', c => { c.rect(5, 30, 50, 6, C.wood); c.rect(7, 20, 46, 5, C.wood); c.rect(9, 36, 4, 15, C.metal); c.rect(47, 36, 4, 15, C.metal); }, 60, 54);
prop('bike', c => { c.outline(8, 28, 18, 18, C.metal, 2); c.outline(38, 28, 18, 18, C.metal, 2); c.line(17, 40, 29, 24, C.red, 2); c.line(29, 24, 45, 40, C.red, 2); c.line(17, 40, 45, 40, C.red, 2); c.line(29, 24, 27, 17, C.metal, 2); c.line(23, 17, 33, 17, C.metal, 2); }, 64, 52);
prop('bike_shed', c => { c.rect(4, 12, 84, 7, C.glass); c.rect(8, 19, 4, 52, C.metal); c.rect(80, 19, 4, 52, C.metal); c.line(16, 54, 76, 54, C.metal, 2); }, 92, 74);
prop('shared_bike', c => { c.outline(8, 30, 16, 16, C.metal, 2); c.outline(38, 30, 16, 16, C.metal, 2); c.line(16, 42, 28, 26, C.yellow, 3); c.line(28, 26, 45, 42, C.yellow, 3); c.rect(25, 18, 10, 4, C.dark); }, 60, 54);
prop('trash_can', c => { c.rect(10, 14, 22, 36, C.green); c.rect(8, 10, 26, 6, C.dark); c.rect(14, 20, 13, 3, C.glassLight); }, 42, 54);
prop('fire_hydrant', c => { c.rect(13, 18, 15, 30, C.red); c.rect(9, 24, 23, 6, C.red); c.rect(11, 12, 19, 7, C.dark); }, 42, 52);
prop('notice_board', c => { c.rect(8, 12, 42, 30, C.wood); c.rect(11, 15, 36, 24, C.white); c.rect(13, 19, 22, 3, C.glass); c.rect(13, 26, 29, 2, C.concrete); c.rect(13, 31, 25, 2, C.concrete); c.rect(12, 42, 4, 25, C.metal); c.rect(42, 42, 4, 25, C.metal); }, 58, 72);
for (const [key, color] of [['parcel_locker', C.yellow], ['food_locker', C.red], ['vending_machine', C.glass]] as const) {
  prop(key, c => { c.rect(5, 5, 38, 66, color); c.rect(8, 9, 32, 20, C.glass); for (let y = 34; y < 64; y += 9) { c.rect(9, y, 29, 6, C.dark); c.rect(33, y + 2, 3, 2, C.lamp); } }, 48, 76);
}
prop('campus_sign', c => { c.rect(7, 8, 44, 24, C.tile); c.rect(11, 12, 36, 3, C.green); c.rect(11, 19, 25, 2, C.concrete); c.rect(26, 32, 4, 38, C.metal); c.rect(14, 70, 28, 4, C.dark); }, 58, 78);
prop('map_board', c => { c.rect(5, 6, 48, 38, C.wood); c.rect(8, 9, 42, 32, C.white); c.rect(12, 13, 15, 9, C.glass); c.rect(29, 24, 16, 12, C.green); c.line(14, 34, 44, 18, C.red, 1); c.rect(12, 44, 4, 28, C.metal); c.rect(42, 44, 4, 28, C.metal); }, 58, 76);
prop('water_dispenser', c => { c.rect(9, 18, 28, 52, C.white); c.rect(12, 8, 22, 13, C.glass); c.rect(14, 24, 18, 10, C.cold); c.pixel(17, 39, C.red); c.pixel(28, 39, C.glass); c.rect(15, 50, 16, 12, C.concrete); }, 46, 74);
prop('bollard', c => { c.rect(11, 18, 14, 40, C.metal); c.rect(10, 14, 16, 7, C.yellow); c.rect(11, 29, 14, 5, C.red); c.rect(8, 57, 20, 5, C.dark); }, 36, 64);
prop('planter', c => { c.rect(3, 30, 44, 22, C.concrete); c.rect(6, 25, 38, 8, C.wood); c.rect(9, 18, 12, 12, C.green); c.rect(22, 14, 14, 16, C.leaf); c.pixel(28, 12, C.flower); }, 50, 56);
prop('food_cart', c => { c.rect(4, 24, 58, 30, C.white); c.rect(7, 28, 26, 15, C.glass); c.rect(36, 29, 22, 4, C.red); c.rect(38, 37, 18, 12, C.wood); for (let x = 7; x < 62; x += 12) c.rect(x, 16, 7, 9, C.red); c.rect(8, 12, 52, 5, C.dark); c.outline(12, 54, 14, 14, C.dark, 2); c.outline(46, 54, 14, 14, C.dark, 2); }, 68, 72);
prop('bike_rack', c => { for (let x = 6; x < 58; x += 13) { c.line(x, 24, x, 52, C.metal, 2); c.line(x, 24, x + 7, 24, C.metal, 2); c.line(x + 7, 24, x + 7, 52, C.metal, 2); } c.rect(3, 50, 60, 3, C.dark); }, 66, 58);
prop('shared_scooter', c => { c.outline(9, 40, 13, 13, C.dark, 2); c.outline(43, 40, 13, 13, C.dark, 2); c.rect(17, 38, 32, 5, C.yellow); c.rect(41, 16, 3, 25, C.metal); c.rect(34, 14, 14, 3, C.dark); c.rect(22, 31, 16, 4, C.metal); }, 60, 58);
prop('recycling_bin', c => { c.rect(6, 16, 18, 36, C.green); c.rect(28, 16, 18, 36, C.glass); c.rect(5, 11, 20, 6, C.dark); c.rect(27, 11, 20, 6, C.dark); c.rect(10, 23, 10, 3, C.white); c.rect(32, 23, 10, 3, C.white); }, 52, 56);
prop('power_pole', c => { c.rect(17, 10, 6, 94, C.wood); c.rect(5, 22, 30, 4, C.wood); c.line(0, 18, 40, 25, C.metal); }, 42, 108);
prop('traffic_light', c => { c.rect(17, 24, 4, 70, C.metal); c.rect(10, 5, 19, 34, C.dark); c.pixel(19, 11, C.red); c.pixel(19, 21, C.yellow); c.pixel(19, 31, C.green); }, 40, 98);
prop('bus_sign', c => { c.rect(18, 24, 4, 70, C.metal); c.rect(7, 5, 28, 25, C.glass); c.rect(11, 10, 20, 10, C.white); }, 42, 98);
prop('flowerbed', c => { c.rect(3, 30, 58, 18, C.brick); c.rect(6, 25, 52, 8, C.green); for (let x = 10; x < 56; x += 9) { c.pixel(x, 22, C.flower); c.pixel(x + 3, 24, C.yellow); } }, 64, 52);
prop('railing', c => { for (let x = 4; x < 62; x += 12) c.rect(x, 18, 3, 34, C.metal); c.rect(2, 22, 62, 3, C.metal); c.rect(2, 42, 62, 3, C.metal); }, 68, 56);
prop('hedge', c => { c.rect(2, 22, 60, 26, C.green); c.rect(8, 16, 20, 15, C.leaf); c.rect(30, 18, 25, 14, C.leaf); c.rect(6, 40, 54, 8, C.shadow); }, 66, 52);
prop('street_sign', c => { c.rect(18, 24, 4, 66, C.metal); c.rect(5, 8, 40, 18, C.green); c.rect(9, 13, 24, 3, C.white); }, 50, 94);
prop('zebra_crossing', c => { for (let x = 2; x < 90; x += 18) c.rect(x, 10, 11, 30, hex('#e8e8f0', 150)); }, 96, 48);

// 会动的环境元素：同一逻辑 key 输出 2～4 帧，渲染层按 fps 切帧，不增加对象数。
const animations: Record<string, { frames: string[]; fps: number }> = {};

function animatedProp(key: string, fps: number, frames: Array<(c: PixelCanvas) => void>, w = 48, h = 64): void {
  const keys: string[] = [];
  frames.forEach((draw, index) => {
    const c = new PixelCanvas(w, h);
    draw(c);
    const frameKey = `${key}_f${index}`;
    add({ key: frameKey, canvas: c, group: 'common', template: 'prop' });
    keys.push(frameKey);
  });
  animations[key] = { frames: keys, fps };
}

animatedProp('flag', 4, [
  c => { c.rect(6, 8, 3, 84, C.metal); c.rect(9, 10, 22, 14, C.red); c.rect(9, 24, 16, 4, C.red); },
  c => { c.rect(6, 8, 3, 84, C.metal); c.rect(9, 11, 22, 13, C.red); c.rect(9, 24, 18, 4, C.red); },
  c => { c.rect(6, 8, 3, 84, C.metal); c.rect(9, 9, 21, 14, C.red); c.rect(9, 23, 14, 4, C.red); },
], 40, 96);

animatedProp('laundry', 3, [
  c => { c.line(2, 12, 62, 12, C.metal, 1); c.rect(8, 13, 14, 22, C.white); c.rect(26, 13, 12, 18, C.glassLight); c.rect(42, 13, 14, 24, C.tile); c.rect(8, 35, 14, 2, C.shadow); },
  c => { c.line(2, 12, 62, 12, C.metal, 1); c.rect(9, 13, 14, 22, C.white); c.rect(25, 13, 12, 18, C.glassLight); c.rect(43, 13, 14, 24, C.tile); c.rect(9, 35, 14, 2, C.shadow); },
], 64, 56);

animatedProp('neon_sign', 6, [
  c => { c.rect(8, 8, 40, 26, C.dark); c.rect(12, 12, 32, 4, C.flower); c.rect(12, 20, 24, 4, C.lamp); c.rect(24, 34, 4, 28, C.metal); c.rect(18, 60, 20, 4, C.dark); },
  c => { c.rect(8, 8, 40, 26, C.dark); c.rect(12, 12, 32, 4, C.cold); c.rect(12, 20, 24, 4, C.flower); c.rect(24, 34, 4, 28, C.metal); c.rect(18, 60, 20, 4, C.dark); },
], 56, 64);

animatedProp('kite', 4, [
  c => { c.rect(18, 6, 12, 12, C.flower); c.rect(14, 12, 20, 8, C.yellow); c.line(24, 20, 24, 62, C.white, 1); },
  c => { c.rect(20, 4, 12, 12, C.flower); c.rect(16, 10, 20, 8, C.yellow); c.line(26, 18, 22, 62, C.white, 1); },
], 48, 64);

animatedProp('train_car', 5, [
  c => { c.rect(2, 8, 58, 22, C.cold); c.rect(5, 11, 52, 9, C.glassLight); c.rect(2, 28, 58, 3, C.dark); c.outline(8, 31, 10, 10, C.dark, 2); c.outline(44, 31, 10, 10, C.dark, 2); c.rect(56, 3, 5, 5, C.white); },
  c => { c.rect(2, 8, 58, 22, C.cold); c.rect(5, 11, 52, 9, C.glassLight); c.rect(2, 28, 58, 3, C.dark); c.outline(8, 31, 10, 10, C.dark, 2); c.outline(44, 31, 10, 10, C.dark, 2); c.rect(58, 0, 5, 5, C.white); },
], 64, 48);

for (const [style, color] of [['campus_low', C.glass], ['city_mid', C.cold], ['old_town', C.brick], ['station', C.dark]] as const) {
  const c = new PixelCanvas(220, 90);
  const random = rng(style.length * 31);
  for (let i = 0; i < 7; i++) {
    const w = 22 + Math.floor(random() * 25);
    const h = 25 + Math.floor(random() * 48);
    c.rect(i * 32, 82 - h, w, h, color);
    for (let y = 88 - h; y < 76; y += 10) for (let x = i * 32 + 5; x < i * 32 + w - 4; x += 8) c.pixel(x, y, C.glassLight);
  }
  add({ key: `skyline_${style}`, canvas: c, group: 'common', template: 'skyline' });
}

function ground(key: string, base: string, line: string): void {
  const c = new PixelCanvas(128, 90);
  c.rect(0, 0, 128, 90, hex(base));
  c.rect(0, 0, 128, 5, hex(line));
  for (let y = 14; y < 90; y += 18) for (let x = (y / 18) % 2 ? 0 : 18; x < 128; x += 36) c.rect(x, y, 20, 1, hex(line, 80));
  if (key === 'ground_snow') {
    for (let x = 0; x < 128; x += 17) c.rect(x, 2 + (x % 7), 12, 4, C.snow);
  }
  if (key === 'ground_leaves') {
    for (let x = 8; x < 128; x += 19) c.rect(x, 18 + (x * 7) % 55, 4, 2, C.yellow);
  }
  add({ key, canvas: c, group: 'common', template: 'ground' });
}
ground('ground_campus_path', '#6b6f78', '#9a9384');
ground('ground_city_road', '#34405a', '#65718a');
ground('ground_old_street', '#746b62', '#d8c9ae');
ground('ground_station', '#2f3550', '#8a8fa8');
ground('ground_grass', '#3d8a52', '#79a85f');
ground('ground_snow', '#8fa3b8', '#e8e8f0');
ground('ground_leaves', '#4b5166', '#d6b85c');

// 简单图集打包（ shelf pack ），按 group 分页，避免跨学年加载。
const groups = ['common', 'year1', 'year2', 'year3', 'year4'] as const;
const pages: SceneryManifest['pages'] = [];
const frames: Record<string, SceneryFrame> = {};
const seasonal: SceneryManifest['seasonal'] = {};
const glow: Record<string, string> = {};
const groundMap: Record<string, string> = {};

for (const group of groups) {
  const list = assets.filter((asset) => (asset.group ?? 'common') === group);
  if (list.length === 0) continue;
  const maxWidth = 2048;
  let x = 2;
  let y = 2;
  let rowH = 0;
  let pageIndex = 0;
  let pageCanvas = new PixelCanvas(maxWidth, 2048);
  const pageFrames: Array<{ asset: Asset; px: number; py: number; glow?: boolean }> = [];
  const flush = (): void => {
    if (pageFrames.length === 0) return;
    // flush 前 y 是当前行顶部，rowH 是该行最高资源；必须包含 rowH，
    // 否则最后一行底部会被裁掉，manifest 也会指向图外。
    const height = Math.min(2048, y + rowH + 2);
    const key = `${group}${pageIndex ? `_${pageIndex}` : ''}`;
    const image = `${key}.png`;
    const json = `${key}.json`;
    const cropped = new PixelCanvas(maxWidth, height);
    cropped.data.set(pageCanvas.data.slice(0, maxWidth * height * 4));
    writeFileSync(join(OUT, image), cropped.png());
    const atlasFrames: Record<string, { frame: { x: number; y: number; w: number; h: number }; rotated: false; trimmed: false; spriteSourceSize: { x: number; y: number; w: number; h: number }; sourceSize: { w: number; h: number } }> = {};
    for (const entry of pageFrames) {
      const asset = entry.asset;
      const source = entry.glow ? asset.glow! : asset.canvas;
      const frameKey = entry.glow ? `${asset.key}_glow` : asset.key;
      atlasFrames[frameKey] = {
        frame: { x: entry.px, y: entry.py, w: source.width, h: source.height },
        rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: source.width, h: source.height },
        sourceSize: { w: source.width, h: source.height },
      };
      frames[frameKey] = {
        key: frameKey, atlas: key, frame: frameKey, x: entry.px, y: entry.py, w: source.width, h: source.height,
        group, template: asset.template, seed: asset.seed,
        ...(entry.glow ? {} : { hash: hashPixels(source.data) }),
      };
      if (!entry.glow) contentHashes.set(asset.key, hashPixels(source.data));
      if (entry.glow) glow[asset.key] = frameKey;
      else if (asset.seasonal && asset.key.includes('.')) {
        const [base, season] = asset.key.split('.');
        (seasonal[base] ??= {})[season as keyof typeof seasonal[string]] = asset.key;
      }
      if (asset.template === 'ground' && !entry.glow) groundMap[asset.key] = asset.key;
    }
    writeFileSync(join(OUT, json), JSON.stringify({ frames: atlasFrames, meta: { app: 'dkey-life-art', image, size: { w: maxWidth, h: height }, scale: '1' } }, null, 2));
    const bytes = maxWidth * height * 4;
    pages.push({ key, image, json, width: maxWidth, height, group, bytesEstimate: bytes });
    pageIndex += 1;
    pageCanvas = new PixelCanvas(maxWidth, 2048);
    pageFrames.length = 0;
    x = 2; y = 2; rowH = 0;
  };

  for (const asset of list) {
    for (const isGlow of [false, true]) {
      if (isGlow && !asset.glow) continue;
      const source = isGlow ? asset.glow! : asset.canvas;
      if (x + source.width + 2 > maxWidth) { x = 2; y += rowH + 2; rowH = 0; }
      if (y + source.height + 2 > 2048 && pageFrames.length > 0) flush();
      pageCanvas.blit(source, x, y);
      pageFrames.push({ asset, px: x, py: y, glow: isGlow });
      x += source.width + 2;
      rowH = Math.max(rowH, source.height);
    }
  }
  flush();
}

const manifest: SceneryManifest = {
  version: 1,
  pageLimit: 2048,
  chunkSize: 640,
  pages,
  frames,
  seasonal,
  animations,
  glow,
  ground: groundMap,
  generatedBy: 'scripts/generate-buildings.ts',
  budgets: {
    maxObjects: 300,
    particleLimits: { rain: 180, snow: 120 },
    estimatedYearMemory: Object.fromEntries([1,2,3,4].map(year => [`year${year}`, pages.filter(p => p.group === 'common' || p.group === `year${year}`).reduce((n,p)=>n+p.bytesEstimate,0)])),
  },
};
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
for (const template of templates) {
  const hashes = new Set(Array.from({ length: 8 }, (_, variant) => contentHashes.get(`building_${template}_${variant}`)));
  if (hashes.size !== 8 || [...hashes].some((hash) => !hash)) {
    throw new Error(`模板 ${template} 的 8 个变体存在完全相同或缺失的图像哈希：${hashes.size}/8`);
  }
}
const logicalProps = assets.filter((asset) => asset.template === 'prop' && !asset.key.endsWith('_glow')).length;
if (logicalProps < 30) throw new Error(`小物件数量不足 30：${logicalProps}`);
for (const [key, animation] of Object.entries(animations)) {
  if (animation.frames.length < 2) throw new Error(`动画 ${key} 至少需要 2 帧`);
  if (animation.frames.some((frame) => !frames[frame])) throw new Error(`动画 ${key} 的帧缺失`);
}
console.log(`场景素材生成完成：${assets.length} 个主资产，${Object.keys(frames).length} 帧，${pages.length} 页图集，${logicalProps} 个逻辑道具，${Object.keys(animations).length} 组动画。`);
console.log(pages.map(p => `${p.key} ${p.width}x${p.height}`).join('\n'));
