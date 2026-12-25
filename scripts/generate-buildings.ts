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

// === T11 重点场景专属道具 ===

// 招聘会：折叠帐篷 + 横幅 + 长桌 + 一摞简历（96×84，比普通道具宽，形成"展位群"剪影）
prop('booth', c => {
  // 帐篷顶棚：红/白相间的三角/梯形 canopy
  c.rect(6, 10, 84, 8, C.red);
  for (let x = 14; x < 86; x += 20) c.rect(x, 10, 10, 8, C.white);
  c.rect(2, 18, 92, 5, C.dark);                         // 顶棚下沿
  c.rect(6, 23, 4, 52, C.metal);                        // 左支架
  c.rect(86, 23, 4, 52, C.metal);                       // 右支架
  // 横幅（顶棚下方）
  c.rect(14, 26, 68, 12, C.white);
  c.rect(18, 30, 40, 3, C.cold);                        // 横幅上的字（不烘焙具体文字，用线条占位）
  c.rect(18, 35, 28, 2, C.concrete);
  // 长桌 + 桌布
  c.rect(12, 48, 72, 6, C.wood);
  c.rect(14, 54, 68, 20, C.cold);                       // 桌布垂到地面
  c.rect(18, 58, 24, 3, C.white);                       // 桌上的简历堆
  c.rect(20, 62, 20, 2, C.white);
  // 桌后招聘官剪影（只画肩膀和头，不画五官）
  c.rect(48, 36, 12, 12, C.skin ?? C.tile);             // 脸（用 tile 色代替肤色，保持色板）
  c.rect(44, 48, 20, 10, C.dark);                       // 西装肩膀
  // 桌前地面：一摞被放下的简历
  c.rect(70, 74, 14, 3, C.white);
  c.rect(72, 77, 10, 2, C.white);
}, 96, 84);

// 操场：足球门（88×60，白色门框 + 网格）
prop('soccer_goal', c => {
  // 门框：左柱、右柱、横梁（3px 粗）
  c.rect(6, 8, 76, 4, C.white);                         // 横梁
  c.rect(6, 8, 4, 46, C.white);                         // 左柱
  c.rect(78, 8, 4, 46, C.white);                        // 右柱
  // 球网：斜向网格线（用半透明白）
  const net = hex('#e6e9f2', 110);
  for (let x = 12; x < 78; x += 8) c.line(x, 12, x - 4, 52, net, 1);   // 竖向微斜
  for (let y = 16; y < 52; y += 8) c.line(8, y, 80, y, net, 1);        // 横向
  // 球门后支杆（侧面支撑）
  c.line(80, 12, 86, 48, C.metal, 2);
  c.line(84, 48, 80, 52, C.metal, 2);
  // 门线
  c.rect(2, 52, 86, 3, C.white);
  // 地面阴影
  c.rect(8, 55, 76, 3, hex('#2b2440', 60));
}, 88, 60);

// 图书馆：还书推车（56×56，三层书架 + 书 + 轮子）
prop('bookcart', c => {
  // 车体框架
  c.rect(6, 10, 44, 4, C.wood);                         // 顶层板
  c.rect(6, 26, 44, 3, C.wood);                         // 中层板
  c.rect(6, 42, 44, 3, C.wood);                         // 底层板
  c.rect(8, 10, 3, 38, C.metal);                        // 左立柱
  c.rect(45, 10, 3, 38, C.metal);                       // 右立柱
  // 书（顶层：竖放，颜色各异）
  const bookColors = [C.red, C.cold, C.green, C.yellow, C.flower];
  bookColors.forEach((col, i) => c.rect(13 + i * 6, 14, 4, 12, col));
  // 书（中层：平放几摞）
  c.rect(13, 20, 16, 4, C.glassLight);
  c.rect(15, 23, 14, 3, C.red);
  c.rect(33, 22, 12, 4, C.green);
  // 底层：大书/箱子
  c.rect(13, 30, 14, 12, C.concrete);
  c.rect(29, 32, 18, 10, C.cold);
  // 轮子
  c.outline(10, 48, 10, 8, C.dark, 2);
  c.outline(38, 48, 10, 8, C.dark, 2);
  // 推手
  c.line(50, 12, 54, 8, C.metal, 2);
}, 56, 60);

// 礼堂：讲台 + 麦克风（48×64，木质讲台 + 红色幕布背景板）
prop('lectern', c => {
  // 红色幕布背景（讲台后方的一小块）
  c.rect(2, 4, 44, 36, C.red);
  for (let x = 6; x < 44; x += 8) c.rect(x, 4, 3, 36, hex('#2b2440', 45));  // 幕布褶皱
  // 讲台主体（梯形：上宽下窄）
  c.rect(8, 34, 32, 6, C.wood);                         // 台面
  c.rect(11, 40, 26, 4, C.wood);
  c.rect(13, 44, 22, 18, hex('#8a6248'));               // 正面
  c.rect(15, 46, 18, 3, C.yellow);                      // 正面装饰线
  c.rect(13, 62, 22, 3, C.dark);                        // 底座
  // 麦克风
  c.rect(23, 26, 2, 10, C.dark);                        // 麦杆
  c.rect(20, 24, 8, 4, C.metal);                        // 麦头
  // 讲台上的稿纸
  c.rect(12, 32, 10, 2, C.white);
}, 48, 68);

// 东门：新生报到横幅（96×32，挂在校门正上方，红底白字 + 金色标题行）
prop('orientation_banner', c => {
  // 横幅主体：红色底 + 上下白色滚边
  c.rect(2, 2, 92, 28, C.red);
  c.rect(2, 2, 92, 3, C.white);
  c.rect(2, 27, 92, 3, C.white);
  // 金色大标题行（顶部）：用黄色细线模拟"欢迎新同学"，不烘焙具体字
  c.rect(8, 8, 80, 4, C.lamp);
  c.rect(12, 10, 68, 1, hex('#8a6248', 120));       // 金色中缝阴影
  // 两行小字（下方）：白色短横条代替具体文字
  c.rect(10, 16, 36, 2, C.white);
  c.rect(54, 16, 32, 2, C.white);
  c.rect(14, 21, 20, 2, C.white);
  c.rect(44, 21, 46, 2, C.white);
  // 上方挂绳（从画面顶端伸下来）
  c.line(8, 0, 12, 2, C.dark, 1);
  c.line(88, 0, 84, 2, C.dark, 1);
  // 右侧轻微褶皱（让横幅有飘动感）
  c.rect(80, 2, 2, 28, hex('#2b2440', 30));
}, 96, 32);

// 宿舍楼：窗台拖鞋 + 脸盆（40×36，摆放在宿舍窗户附近）
prop('slippers_basin', c => {
  // 底部：浅灰色窗台
  c.rect(4, 28, 32, 6, C.white);
  c.rect(4, 28, 32, 2, C.glassLight);                // 台面亮边
  // 左边：一双拖鞋（蓝色洞洞鞋 + 粉色女款）
  c.rect(6, 20, 10, 8, C.cold);                      // 左脚：蓝色拖鞋底
  c.rect(7, 16, 8, 5, C.white);                       // 左脚：鞋带/鞋面白
  c.rect(18, 21, 10, 7, C.flower);                    // 右脚：粉色拖鞋底
  c.rect(19, 17, 8, 5, hex('#b3615d', 200));          // 右脚：鞋面
  // 右边：一个脸盆（浅蓝色 + 把手 + 盆内白色毛巾）
  c.rect(27, 12, 10, 4, C.cold);                      // 盆沿
  c.rect(28, 16, 8, 12, C.glass);                     // 盆身
  c.rect(29, 17, 6, 9, hex('#8fa3b8', 200));           // 盆身侧面阴影
  c.rect(29, 14, 6, 2, C.white);                      // 盆内白毛巾
  c.line(27, 14, 25, 10, C.metal, 1);                 // 左侧把手（向上弯）
  // 拖鞋的小细节：鞋面上的孔
  c.pixel(8, 17, C.dark); c.pixel(12, 17, C.dark);
  c.pixel(20, 18, C.dark); c.pixel(24, 18, C.dark);
}, 40, 36);

// 江州站：行李寄存处小窗口（52×64，站台上的独立小亭，红色顶 + 绿门 + 白招牌）
prop('luggage_window', c => {
  // 屋顶：红色三角/四坡顶
  c.rect(4, 4, 44, 6, C.red);
  c.pixel(6, 2, C.red); c.pixel(10, 1, C.red); c.pixel(42, 1, C.red); c.pixel(46, 2, C.red);  // 尖顶
  // 屋檐下沿 + 墙面（米白）
  c.rect(4, 10, 44, 4, C.dark);                         // 屋檐下阴影
  c.rect(6, 14, 40, 42, C.white);                        // 墙面主体
  // 正上方小招牌（"行李寄存"，用深色短横条占位）
  c.rect(12, 15, 28, 6, C.dark);
  c.rect(15, 17, 10, 2, C.white);                         // "行李"两个字占位
  c.rect(27, 17, 10, 2, C.white);                         // "寄存"占位
  // 中间窗口（售票口样式）：半开的拉门
  c.rect(12, 24, 28, 18, C.glass);                       // 窗口玻璃
  c.rect(26, 24, 4, 18, C.dark);                          // 窗口中间的立柱
  c.rect(14, 28, 24, 2, hex('#8a6248', 120));             // 窗口内的横杆（传票口）
  c.rect(14, 38, 24, 2, C.white);                         // 台面上的一张票据
  // 右侧绿色小门
  c.rect(38, 24, 10, 32, C.green);
  c.rect(42, 40, 2, 2, C.yellow);                         // 门把手
  c.rect(38, 54, 10, 2, C.dark);                          // 门底缝
  // 左侧挂一个钟
  c.outline(8, 18, 10, 10, C.dark, 1);
  c.pixel(13, 21, C.dark);                                 // 钟的中心点
  c.pixel(13, 19, C.dark);                                 // 时针
  c.pixel(15, 21, C.dark);                                 // 分针
  // 底部地面阴影
  c.rect(6, 56, 40, 3, hex('#2b2440', 50));
}, 52, 64);

// 学院楼：专业方向展板（60×50，贴在楼外墙上的竖版海报，暗示不同专业路线）
prop('major_poster', c => {
  // 海报主体：白色粗卡纸 + 黑色边框
  c.rect(4, 2, 52, 46, C.white);
  c.rect(2, 2, 2, 46, C.outline);                         // 左边框
  c.rect(56, 2, 2, 46, C.outline);                        // 右边框
  c.rect(4, 0, 52, 2, C.outline);                         // 上边框
  c.rect(4, 48, 52, 2, C.outline);                        // 下边框
  // 顶部彩色标题区（不同专业不同色板，这里用蓝色 = "计算机" / 红色 = "金融" / 绿色 = "医药" 的混合暗示）
  c.rect(6, 4, 48, 6, C.cold);                            // 蓝色标题条
  c.rect(10, 6, 40, 2, C.white);                          // 标题字占位
  // 中间图标区（用不同颜色方块暗示三个方向）
  c.rect(8, 14, 14, 12, C.green);                         // 左：绿色块 = 医药/生物
  c.rect(23, 14, 14, 12, C.red);                           // 中：红色块 = 金融/管理
  c.rect(38, 14, 14, 12, C.cold);                          // 右：蓝色块 = 计算机
  // 图标内部小符号（极简）
  c.pixel(12, 18, C.white); c.pixel(18, 18, C.white); c.pixel(12, 22, C.white); c.pixel(18, 22, C.white); // 医药：十字
  c.rect(28, 17, 4, 4, C.white); c.rect(31, 20, 4, 4, C.white);                                             // 金融：$ 字占位（两方块）
  c.rect(42, 18, 6, 2, C.white); c.rect(44, 20, 2, 4, C.white);                                             // 计算机：<> 占位
  // 底部：招生信息小字（白色短横条）
  c.rect(10, 30, 40, 2, C.dark);
  c.rect(10, 34, 30, 2, C.dark);
  c.rect(10, 38, 36, 2, C.dark);
  // 右下角红色印章
  c.rect(44, 38, 10, 8, C.red);
  c.rect(45, 39, 8, 6, hex('#e6e9f2', 230));
  c.pixel(47, 41, C.red); c.pixel(50, 41, C.red);
  // 顶部两个挂孔
  c.pixel(16, 0, C.outline);
  c.pixel(44, 0, C.outline);
}, 60, 50);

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

// 食堂专属：出餐窗口 + 蒸汽动画（上 40px 是蒸汽，下 48px 是窗口 + 金属框）
animatedProp('canteen_steam', 5, [
  // f0：蒸汽云团居中向上冒
  c => {
    // 出餐窗口主体（下半 48px）
    c.rect(4, 40, 56, 32, C.metal);                        // 金属外壳
    c.rect(7, 43, 50, 22, C.glass);                        // 玻璃窗口
    c.rect(22, 43, 8, 22, C.dark);                         // 半开的铁闸门（竖直）
    c.rect(10, 47, 20, 4, C.lamp);                         // 窗口内暖黄灯光
    c.rect(36, 47, 20, 4, C.lamp);
    c.rect(7, 65, 50, 3, C.dark);                          // 窗口底部缝
    // 蒸汽（上半 40px 飘）
    c.pixel(28, 38, hex('#e6e9f2', 200)); c.pixel(22, 35, hex('#e6e9f2', 180));
    c.pixel(32, 34, hex('#e6e9f2', 160)); c.pixel(26, 30, hex('#e6e9f2', 140));
    c.pixel(36, 28, hex('#e6e9f2', 120)); c.pixel(20, 32, hex('#e6e9f2', 150));
    c.pixel(30, 24, hex('#e6e9f2', 100)); c.pixel(18, 27, hex('#e6e9f2', 130));
    c.pixel(24, 20, hex('#e6e9f2', 80));
  },
  // f1：蒸汽向左偏，飘上去一点
  c => {
    c.rect(4, 40, 56, 32, C.metal);
    c.rect(7, 43, 50, 22, C.glass);
    c.rect(22, 43, 8, 22, C.dark);
    c.rect(10, 47, 20, 4, C.lamp);
    c.rect(36, 47, 20, 4, C.lamp);
    c.rect(7, 65, 50, 3, C.dark);
    c.pixel(22, 37, hex('#e6e9f2', 200)); c.pixel(18, 33, hex('#e6e9f2', 180));
    c.pixel(28, 32, hex('#e6e9f2', 160)); c.pixel(14, 29, hex('#e6e9f2', 140));
    c.pixel(24, 26, hex('#e6e9f2', 120)); c.pixel(32, 30, hex('#e6e9f2', 150));
    c.pixel(16, 23, hex('#e6e9f2', 100)); c.pixel(28, 22, hex('#e6e9f2', 130));
    c.pixel(20, 18, hex('#e6e9f2', 80));
  },
  // f2：蒸汽向右偏
  c => {
    c.rect(4, 40, 56, 32, C.metal);
    c.rect(7, 43, 50, 22, C.glass);
    c.rect(22, 43, 8, 22, C.dark);
    c.rect(10, 47, 20, 4, C.lamp);
    c.rect(36, 47, 20, 4, C.lamp);
    c.rect(7, 65, 50, 3, C.dark);
    c.pixel(34, 37, hex('#e6e9f2', 200)); c.pixel(38, 34, hex('#e6e9f2', 180));
    c.pixel(28, 32, hex('#e6e9f2', 160)); c.pixel(42, 29, hex('#e6e9f2', 140));
    c.pixel(32, 26, hex('#e6e9f2', 120)); c.pixel(24, 30, hex('#e6e9f2', 150));
    c.pixel(40, 24, hex('#e6e9f2', 100)); c.pixel(26, 22, hex('#e6e9f2', 130));
    c.pixel(36, 18, hex('#e6e9f2', 80));
  },
  // f3：蒸汽飘到最上面，散开
  c => {
    c.rect(4, 40, 56, 32, C.metal);
    c.rect(7, 43, 50, 22, C.glass);
    c.rect(22, 43, 8, 22, C.dark);
    c.rect(10, 47, 20, 4, C.lamp);
    c.rect(36, 47, 20, 4, C.lamp);
    c.rect(7, 65, 50, 3, C.dark);
    c.pixel(28, 36, hex('#e6e9f2', 180)); c.pixel(20, 31, hex('#e6e9f2', 160));
    c.pixel(36, 30, hex('#e6e9f2', 160)); c.pixel(14, 27, hex('#e6e9f2', 120));
    c.pixel(24, 23, hex('#e6e9f2', 100)); c.pixel(42, 25, hex('#e6e9f2', 130));
    c.pixel(18, 19, hex('#e6e9f2', 80)); c.pixel(34, 17, hex('#e6e9f2', 90));
    c.pixel(26, 12, hex('#e6e9f2', 60));
  },
], 64, 72);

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

// === 地面三带生成（P4 替换旧 ground() 函数） ===
// 每个资产 tile 宽度 128（可平铺），高度按带区分。
// 所有色值来自 D-40 调色板，避免出现 ≥12px 的连续横线。

interface GroundPalette {
  walkBase: string;    // 行走带主色
  walkAccent: string;  // 砖缝 / 分道线等点缀
  backGrass: string;   // 后带草坪 / 绿篱
  backBase: string;    // 后带路沿 / 矮墙底座
  frontGrass: string;  // 前带草 strip
  frontBase: string;   // 前带路沿
  snow?: string;
  leaves?: string;
}

const GROUND_PALETTES: Record<string, GroundPalette> = {
  campus_sidewalk: {
    walkBase: '#b8b19e', walkAccent: '#958c76',
    backGrass: '#5d8a48', backBase: '#a89d80',
    frontGrass: '#2d5a34', frontBase: '#a89d80',
  },
  campus: {
    walkBase: '#9a9384', walkAccent: '#2f3550',
    backGrass: '#79a85f', backBase: '#9a9384',
    frontGrass: '#4f7d57', frontBase: '#9a9384',
    snow: '#e8e8f0',
  },
  track: {
    walkBase: '#b3615d', walkAccent: '#e6e9f2',
    backGrass: '#79a85f', backBase: '#9a9384',
    frontGrass: '#4f7d57', frontBase: '#9a9384',
  },
  station: {
    walkBase: '#8a8fa8', walkAccent: '#e6e9f2',
    backGrass: '#79a85f', backBase: '#9a9384',
    frontGrass: '#4f7d57', frontBase: '#8a8fa8',
  },
  city: {
    walkBase: '#9a9384', walkAccent: '#2f3550',
    backGrass: '#79a85f', backBase: '#9a9384',
    frontGrass: '#4f7d57', frontBase: '#9a9384',
  },
  old: {
    walkBase: '#d8c9ae', walkAccent: '#8a6248',
    backGrass: '#79a85f', backBase: '#8a6248',
    frontGrass: '#4f7d57', frontBase: '#8a6248',
  },
  snow: {
    walkBase: '#e8e8f0', walkAccent: '#5d7896',
    backGrass: '#5d7896', backBase: '#8a8fa8',
    frontGrass: '#e8e8f0', frontBase: '#8a8fa8',
    snow: '#ffffff',
  },
  default: {
    walkBase: '#9a9384', walkAccent: '#2f3550',
    backGrass: '#79a85f', backBase: '#9a9384',
    frontGrass: '#4f7d57', frontBase: '#9a9384',
  },
};
function groundPaletteFor(key: string): GroundPalette {
  if (key.includes('campus_paving') || key.includes('campus_sidewalk')) return GROUND_PALETTES.campus_sidewalk;
  if (key.includes('campus') || key === 'ground_campus_path') return GROUND_PALETTES.campus;
  if (key.includes('rubber') || key === 'ground_track_rubber') return GROUND_PALETTES.track;
  if (key.includes('station') || key === 'ground_station') return GROUND_PALETTES.station;
  if (key.includes('city') || key === 'ground_city_road') return GROUND_PALETTES.city;
  if (key.includes('stone') || key === 'ground_old_street') return GROUND_PALETTES.old;
  if (key.includes('snow')) return GROUND_PALETTES.snow;
  return GROUND_PALETTES.default;
}

/** T2：校园人行道——横向砖缝为主、行高从上到下渐大（远暗近亮）、路沿。
 * 行高 6/8/10/12/14/14... 累计铺完 tileH；砖宽 32 交错；无连续深色横线。 */
function drawCampusSidewalk(c: PixelCanvas, tileH: number, pal: GroundPalette): void {
  // 底：砖缝深色调
  c.rect(0, 0, 128, tileH, hex(pal.walkAccent));
  const rowHeights = [6, 8, 10, 12, 14]; // 从上到下渐大
  let ry = 0;
  let t = 0;
  while (ry < tileH) {
    const rh = rowHeights[Math.min(rowHeights.length - 1, Math.floor((ry / tileH) * (rowHeights.length - 1)))];
    const brickH = rh - 1; // 缝 1px
    const brickW = 32;
    const offsetX = ((ry / Math.max(1, rh)) % 2 === 0) ? 0 : brickW / 2;
    // alpha：上方 0.55（远暗灰）→ 下方 1.0（近亮）
    const tNorm = Math.min(1, ry / Math.max(1, tileH - 14));
    const brickAlpha = Math.round(220 + 35 * tNorm);
    const accentAlpha = Math.round(160 + 90 * tNorm);
    for (let bx = -offsetX % brickW; bx < 128; bx += brickW) {
      const left = Math.max(0, bx);
      c.rect(left, ry, bx + brickW - 1 - left, brickH, hex(pal.walkBase, brickAlpha));
      // 砖右 1px 暗竖缝（避免连续横线）
      c.pixel(bx + brickW - 2, ry, hex(pal.walkAccent, Math.round(accentAlpha * 0.4)));
      c.pixel(bx, ry + brickH - 1, hex(pal.walkAccent, Math.round(accentAlpha * 0.6)));
    }
    ry += rh;
    t++;
  }
  // 路沿：近前带（tile 底部 y=tileH-2）画一条 1px 亮带 + 1px 暗带
  c.rect(0, tileH - 2, 128, 1, hex(pal.walkAccent, 120)); // 路沿阴影
  c.rect(0, tileH - 3, 128, 1, hex(pal.walkBase, 255));   // 路沿亮边
}

// walk：交错方砖铺装；无 ≥12px 连续横线。
// T2：循环条件改成 ry < tileH（之前 ry + brickH <= tileH 只画一行砖，y=32~54 留成深色带）。
// T2：砖从上到下 alpha 渐增（远暗近亮）。
function groundWalkTile(key: string, tileH = 54): PixelCanvas {
  const c = new PixelCanvas(128, tileH);
  const pal = groundPaletteFor(key);
  // 底（砖缝深色调）
  c.rect(0, 0, 128, tileH, hex(pal.walkAccent));

  // T2 校园人行道专用：行高从上到下渐大 + 横向砖缝 + 路沿
  // manifest key 是 ground_walk_campus_paving，也匹配 campus_sidewalk
  if (key.includes('campus_paving') || key.includes('campus_sidewalk')) {
    drawCampusSidewalk(c, tileH, pal);
    return c;
  }

  // 交错方砖：y 每 32px 一行，砖高 31，缝 1；每行砖宽 32，横向错位 16px 交错排列。
  const rowH = 32;
  const brickH = rowH - 1;
  const brickW = 32;
  // T2 循环条件修复：之前 ry + brickH <= tileH 只画一行，改成 ry < tileH
  for (let ry = 0; ry < tileH; ry += rowH) {
    const offsetX = (ry / rowH) % 2 === 0 ? 0 : brickW / 2;
    // T2 砖的 alpha：上方 0.45（远处暗）→ 下方 1.0（近处亮），线性插值
    const t = Math.min(1, ry / Math.max(1, tileH - rowH));
    const brickAlpha = Math.round(200 + 55 * t); // 200 → 255
    const accentAlpha = Math.round(140 + 80 * t); // 远暗近亮
    for (let bx = -offsetX % brickW; bx < 128; bx += brickW) {
      c.rect(Math.max(0, bx), ry, brickW - 1, brickH, hex(pal.walkBase, brickAlpha));
      // 砖角高光（1px 深色调做交叉阴影，避免连续横线）
      c.pixel(bx + brickW - 2, ry, hex(pal.walkAccent, Math.round(accentAlpha * 0.4)));
      c.pixel(bx, ry + brickH - 1, hex(pal.walkAccent, Math.round(accentAlpha * 0.6)));
    }
  }
  // 塑胶跑道 / 站台地砖特殊处理
  if (key.includes('track_rubber')) {
    // 红色塑胶 + 白色竖分道线（每条道宽 32px，线宽 1）
    c.rect(0, 0, 128, tileH, hex('#b3615d'));
    for (let lx = 32; lx < 128; lx += 32) {
      c.rect(lx, 4, 1, tileH - 8, hex('#e6e9f2'));
    }
    // 横向短跑标记（短划线每条 6px，**间隔 ≥16px**，总长度 ≤12px，不会触发连续横线问题）
    for (let mx = 8; mx < 128; mx += 48) {
      c.rect(mx, 24, 8, 1, hex('#e6e9f2', 200));
    }
  } else if (key.includes('station')) {
    // 站台地砖 + 竖条形盲道（长 8px × 宽 3px，竖排）
    for (let bx = 0; bx < 128; bx += 32) {
      for (let by = 4; by + 8 <= tileH; by += 18) {
        c.rect(bx + 14, by, 3, 8, hex('#d8c9ae'));
      }
    }
    // 边界警示条：两条竖线
    c.rect(116, 0, 2, tileH, hex('#8a8fa8'));
    c.rect(120, 0, 2, tileH, hex('#8a8fa8', 180));
  } else if (key.includes('old_stone')) {
    // 老街石板：不规则矩形交错排列（宽度 22～36，高度 14～22）
    c.rect(0, 0, 128, tileH, hex('#8a6248')); // 缝底色
    const rng2 = rng(key.length * 37);
    let y = 0;
    while (y < tileH) {
      const h = 14 + Math.floor(rng2() * 9);
      let x = 0;
      const offsetX = Math.floor(rng2() * 14);
      while (x < 128) {
        const w = 22 + Math.floor(rng2() * 15);
        c.rect(x + offsetX % 14, y, Math.min(w, 128 - x - offsetX % 14), h, hex('#d8c9ae'));
        x += w + 1;
      }
      y += h + 1;
    }
  }
  return c;
}

// back：后带路沿 + 草坪 / 绿篱 / 矮墙底座（22px 高）
function groundBackTile(key: string, tileH = 22): PixelCanvas {
  const c = new PixelCanvas(128, tileH);
  const pal = groundPaletteFor(key);
  // 底层草坪
  c.rect(0, 0, 128, 12, hex(pal.backGrass));
  // 绿篱 / 花坛底
  if (key.includes('track') || key.includes('campus')) {
    // 校园绿篱：锯齿形顶端（每 8px 一个三角）
    for (let gx = 0; gx < 128; gx += 8) {
      c.rect(gx, 4, 8, 6, hex(pal.backGrass));
      c.rect(gx + 3, 2, 2, 3, hex('#4f7d57')); // 绿篱尖
    }
  }
  // 路沿石（10px 高，从 y=12 到 y=22）
  c.rect(0, 12, 128, 10, hex(pal.backBase));
  // 路沿石砖缝（竖线 1px）
  for (let sx = 16; sx < 128; sx += 16) {
    c.rect(sx, 12, 1, 10, hex('#2f3550', 120));
  }
  // 路沿石顶高光（1px 短线段，**每条 ≤6px**，不会触发连续横线）
  for (let hx = 4; hx < 128; hx += 16) {
    c.rect(hx, 12, 6, 1, hex(pal.walkBase, 200));
  }
  return c;
}

// front：前带路沿 + 草 strip（14px 高）
function groundFrontTile(key: string, tileH = 14): PixelCanvas {
  const c = new PixelCanvas(128, tileH);
  const pal = groundPaletteFor(key);
  // 路沿石（8px，y=0 到 y=8）
  c.rect(0, 0, 128, 8, hex(pal.frontBase));
  for (let sx = 20; sx < 128; sx += 20) {
    c.rect(sx, 0, 1, 8, hex('#2f3550', 120));
  }
  // 草 strip（6px，y=8 到 y=14）
  c.rect(0, 8, 128, 6, hex(pal.frontGrass));
  for (let gx = 0; gx < 128; gx += 3) {
    if (Math.floor(rng(key.length * 13 + gx)() * 100) < 40) {
      c.pixel(gx, 8, hex(pal.backGrass, 160));
    }
  }
  return c;
}

// overlay：雪层 / 落叶层（54px 高，叠在 walk 带）
function groundOverlaySnow(tileH = 54): PixelCanvas {
  const c = new PixelCanvas(128, tileH);
  c.rect(0, 0, 128, tileH, hex('#e8e8f0', 200)); // 半透明雪底
  // 雪堆（随机位置，白色小三角）
  const rng3 = rng(42);
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(rng3() * 128);
    const y = Math.floor(rng3() * (tileH - 4));
    c.pixel(x, y, hex('#ffffff', 240));
    if (rng3() < 0.5) c.pixel(x + 1, y, hex('#ffffff', 200));
  }
  return c;
}
function groundOverlayLeaves(tileH = 54): PixelCanvas {
  const c = new PixelCanvas(128, tileH);
  const rng4 = rng(99);
  const leafColors = ['#d6b85c', '#b3615d', '#a86658', '#c47b5b', '#79a85f'];
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(rng4() * 128);
    const y = Math.floor(rng4() * (tileH - 3));
    const color = leafColors[Math.floor(rng4() * leafColors.length)];
    c.rect(x, y, 2, 2, hex(color));
    if (rng4() < 0.3) c.rect(x, y, 3, 1, hex(color, 200));
  }
  return c;
}

// === 主入口：生成所有三带 + overlay ===
const GROUND_SPECS = [
  // 场景 walk key、配套 back key、配套 front key、名称
  { walk: 'ground_walk_campus_paving', back: 'ground_back_campus_path', front: 'ground_front_campus_path', name: 'campus_paving', gen: () => groundWalkTile('campus_paving') },
  { walk: 'ground_walk_track_rubber', back: 'ground_back_track', front: 'ground_front_track', name: 'track_rubber', gen: () => groundWalkTile('track_rubber') },
  { walk: 'ground_walk_station_tile', back: 'ground_back_station', front: 'ground_front_station', name: 'station_tile', gen: () => groundWalkTile('station') },
  { walk: 'ground_walk_city_sidewalk', back: 'ground_back_city_roadside', front: 'ground_front_city_curb', name: 'city_sidewalk', gen: () => groundWalkTile('city') },
  { walk: 'ground_walk_old_street_stone', back: 'ground_back_old_stone', front: 'ground_front_old_kerb', name: 'old_street_stone', gen: () => groundWalkTile('old_stone') },
  // 保留旧 key 的兼容映射（resolveGroundConfig 用的 GROUND_COMPANION 还没配新 key，这里一起产）
  { walk: 'ground_campus_path', back: 'ground_back_campus_path', front: 'ground_front_campus_path', name: 'campus_path', gen: () => groundWalkTile('campus') },
  { walk: 'ground_city_road', back: 'ground_back_city_roadside', front: 'ground_front_city_curb', name: 'city_road', gen: () => groundWalkTile('city') },
  { walk: 'ground_old_street', back: 'ground_back_old_stone', front: 'ground_front_old_kerb', name: 'old_street', gen: () => groundWalkTile('old') },
  { walk: 'ground_station', back: 'ground_back_station', front: 'ground_front_station', name: 'station', gen: () => groundWalkTile('station') },
  { walk: 'ground_grass', back: 'ground_back_grass', front: 'ground_front_grass', name: 'grass', gen: () => groundWalkTile('grass') },
  { walk: 'ground_snow', back: 'ground_back_snow', front: 'ground_front_snow', name: 'snow', gen: () => groundWalkTile('snow') },
  { walk: 'ground_leaves', back: 'ground_back_leaves', front: 'ground_front_leaves', name: 'leaves', gen: () => groundWalkTile('campus_paving') },
];

for (const spec of GROUND_SPECS) {
  add({ key: spec.walk, canvas: spec.gen(), group: 'common', template: 'ground' });
  add({ key: spec.back, canvas: groundBackTile(spec.name), group: 'common', template: 'ground' });
  add({ key: spec.front, canvas: groundFrontTile(spec.name), group: 'common', template: 'ground' });
}
// overlay（可选，不是每个场景都有）
add({ key: 'ground_overlay_snow', canvas: groundOverlaySnow(), group: 'common', template: 'ground', seasonal: true });
add({ key: 'ground_overlay_leaves', canvas: groundOverlayLeaves(), group: 'common', template: 'ground', seasonal: true });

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
