/**
 * T4 收尾：sceneArt.json 里 31 处旧 ground 字符串 → GroundLayout 三带对象。
 * 映射规则（基于 manifest.json 里已有的 frame names）：
 *
 *   track_rubber     → back=ground_back_track, walk=ground_walk_track_rubber, front=ground_front_track
 *   ground_city_road → back=ground_back_city_roadside, walk=ground_walk_city_sidewalk, front=ground_front_city_curb
 *   ground_station   → back=ground_back_station, walk=ground_walk_station_tile, front=ground_front_station
 *   ground_old_street→ back=ground_back_old_stone, walk=ground_walk_old_street_stone, front=ground_front_old_kerb
 *   ground_grass     → back=ground_back_grass, walk=null (用 back 帧), front=ground_front_grass
 *   ground_leaves    → back=ground_back_leaves, walk=null, front=ground_front_leaves, overlay=ground_overlay_leaves
 *   ground_snow      → back=ground_back_snow, walk=null, front=ground_front_snow, overlay=ground_overlay_snow
 *
 * 草地/落叶/雪地没有 walk band 帧——把 walk band 复用 back 帧（视觉上 back→front 自然渐变）。
 * 之后如果 generate-buildings.ts 能生成 ground_walk_grass / ground_walk_leaves / ground_walk_snow 再替换。
 *
 * 用法：npx.cmd tsx scripts/t4_ground_convert.ts
 */
import fs from 'node:fs';

const PATH = 'src/data/sceneArt.json';
const raw = JSON.parse(fs.readFileSync(PATH, 'utf-8'));

interface GroundMapping {
  key: string;
  back: string;
  walk?: string; // 可选；没有则用 back 帧（fallback）
  front: string;
  overlay?: { frame: string };
  defaultY?: number;
}

const MAP: Record<string, GroundMapping> = {
  track_rubber: {
    key: 'ground_track_rubber',
    back: 'ground_back_track',
    walk: 'ground_walk_track_rubber',
    front: 'ground_front_track',
    defaultY: 270,
  },
  ground_city_road: {
    key: 'ground_city_road',
    back: 'ground_back_city_roadside',
    walk: 'ground_walk_city_sidewalk',
    front: 'ground_front_city_curb',
    defaultY: 270,
  },
  ground_station: {
    key: 'ground_station',
    back: 'ground_back_station',
    walk: 'ground_walk_station_tile',
    front: 'ground_front_station',
    defaultY: 270,
  },
  ground_old_street: {
    key: 'ground_old_street',
    back: 'ground_back_old_stone',
    walk: 'ground_walk_old_street_stone',
    front: 'ground_front_old_kerb',
    defaultY: 270,
  },
  ground_grass: {
    key: 'ground_grass',
    back: 'ground_back_grass',
    front: 'ground_front_grass',
    // 没有 walk_grass 帧 → 用 back 帧复用
    defaultY: 270,
  },
  ground_leaves: {
    key: 'ground_leaves',
    back: 'ground_back_leaves',
    front: 'ground_front_leaves',
    overlay: { frame: 'ground_overlay_leaves' },
    defaultY: 270,
  },
  ground_snow: {
    key: 'ground_snow',
    back: 'ground_back_snow',
    front: 'ground_front_snow',
    overlay: { frame: 'ground_overlay_snow' },
    defaultY: 270,
  },
  ground_campus_path: {
    // 已经是旧单帧（字符串），虽然 sceneArt.json 里还有一个 entries 可能遗漏
    key: 'ground_campus_path',
    back: 'ground_back_campus_path',
    walk: 'ground_walk_campus_paving',
    front: 'ground_front_campus_path',
    defaultY: 270,
  },
};

// T2 已有三带 ground_campus_path 的 y/height 配置，拿来做模板
const TEMPLATE_Y = { back: 270, walk: 292, front: 346 };
const TEMPLATE_H = { back: 22, walk: 54, front: 14 };

function convert(old: string): unknown {
  const m = MAP[old];
  if (!m) return old; // 不认识的 key 原样返回
  const out: Record<string, unknown> = {
    key: m.key,
    bands: {
      back: { frame: m.back, y: m.defaultY ?? TEMPLATE_Y.back, height: TEMPLATE_H.back },
      front: { frame: m.front, y: TEMPLATE_Y.front, height: TEMPLATE_H.front },
    },
  };
  const walkFrame = m.walk ?? m.back; // 缺失则复用 back 帧
  // 如果有专门 walk 帧 → 用标准 walk band；没有 walk band → 用 back 帧延伸到 y=346 高度 76
  if (m.walk) {
    (out.bands as any).walk = { frame: walkFrame, y: TEMPLATE_Y.walk, height: TEMPLATE_H.walk };
  } else {
    // 草地/落叶/雪地没有 walk 帧 → back 延伸覆盖到 front 之前
    (out.bands as any).walk = { frame: walkFrame, y: TEMPLATE_Y.back + TEMPLATE_H.back, height: TEMPLATE_Y.front - (TEMPLATE_Y.back + TEMPLATE_H.back) };
  }
  if (m.overlay) {
    out.overlay = { frame: m.overlay.frame, y: TEMPLATE_Y.front - 6, height: TEMPLATE_H.front + 10 };
  }
  return out;
}

let converted = 0;
function walk(o: any, path = ''): void {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) {
    o.forEach((v, i) => walk(v, `${path}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(o)) {
    if (k === 'ground' && typeof v === 'string') {
      const newVal = convert(v);
      if (newVal !== v && typeof newVal === 'object') {
        o.ground = newVal;
        converted++;
      }
    } else if (v && typeof v === 'object') {
      walk(v, `${path}.${k}`);
    }
  }
}

walk(raw, 'root');
fs.writeFileSync(PATH, JSON.stringify(raw, null, 2) + '\n', 'utf-8');
console.log(`转换了 ${converted} 处 ground 字符串 → 三带对象`);
