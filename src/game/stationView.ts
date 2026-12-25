import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import { atlasTextureKey, sceneryManifest } from './scenery/assets';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

/**
 * F0B：站台布局常量。
 * 镜头站在站台上望向列车：天空 → 城市剪影 → 围墙与铁轨 → 列车 → 站台地面 → 顶棚与道具。
 */
export const STATION_LAYOUT = {
  roofY: 40,
  roofHeight: 23,
  pillarXs: [40, 200, 360, 520],
  lightXs: [120, 280, 445, 600],
  cityBottomY: 262,
  wallY: 252,
  wallHeight: 38,
  railY: 290,
  groundY: 308,
  groundHeight: 52,
  train: { x: 230, y: 206, width: 410, height: 104 },
  windows: { xs: [244, 298, 352, 486, 540, 594], y: 216, width: 44, height: 26 },
  // T12：车门停在主角终点(448)正前方，宽 24px，车身内
  door: { x: 440, y: 222, width: 24, height: 86 },
} as const;

export interface StationView {
  root: Phaser.GameObjects.Container;
  train: Phaser.GameObjects.Container;
  /** T12：列车的车门精灵（可单独做关门动画） */
  door: Phaser.GameObjects.Rectangle;
}

/** 远景城市剪影：[x, 宽, 高]，底边统一在 cityBottomY。 */
const FAR_BUILDINGS: Array<[number, number, number]> = [
  [0, 46, 82], [46, 40, 118], [86, 44, 68], [130, 50, 104], [180, 34, 134],
  [214, 46, 90], [260, 40, 112], [300, 50, 78], [350, 38, 124], [388, 46, 96],
  [434, 44, 140], [478, 36, 88], [514, 56, 110], [570, 40, 72], [610, 30, 100],
];

const NEAR_BUILDINGS: Array<[number, number, number]> = [
  [0, 58, 54], [58, 46, 72], [104, 56, 42], [160, 48, 64], [208, 40, 36],
  [248, 60, 58], [308, 44, 74], [352, 52, 46], [404, 40, 62], [444, 58, 52],
  [502, 46, 80], [548, 50, 40], [598, 42, 66],
];

/** 近层零星亮着的窗：[x, y]。 */
const NEAR_WINDOWS: Array<[number, number]> = [
  [12, 222], [82, 220], [116, 232], [184, 228], [276, 234],
  [318, 200], [414, 214], [472, 238], [512, 196], [622, 226],
];

function stationSkyTexture(scene: Phaser.Scene, dusk: boolean): string | null {
  const key = `station-sky-${dusk ? 'dusk' : 'day'}`;
  if (scene.textures.exists(key)) return key;
  const texture = scene.textures.createCanvas(key, 16, STATION_LAYOUT.cityBottomY);
  const context = texture?.getContext();
  if (!texture || !context) return null;
  const colors = dusk
    ? ['#2b2440', '#8a5468', '#e2b18d']
    : ['#5f8fbd', '#9fc4d8', '#f0dcc0'];
  const gradient = context.createLinearGradient(0, 0, 0, STATION_LAYOUT.cityBottomY);
  gradient.addColorStop(0, colors[0]);
  gradient.addColorStop(0.55, colors[1]);
  gradient.addColorStop(1, colors[2]);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 16, STATION_LAYOUT.cityBottomY);
  texture.refresh();
  return key;
}

/** 序章与毕业送别共用的站台构图；只替换光线与列车文字等状态。 */
export function drawStation(
  scene: Phaser.Scene,
  options: { dusk?: boolean; trainLabel?: string } = {},
): StationView {
  const dusk = options.dusk ?? true;
  const trainLabel = options.trainLabel ?? 'K 2026';

  scene.cameras.main.setBackgroundColor('#10141f');
  const root = scene.add.container(0, 0).setDepth(0);
  const add = (object: Phaser.GameObjects.GameObject): void => {
    root.add(object);
  };

  // 1. 天空渐变 + 太阳
  const skyKey = stationSkyTexture(scene, dusk);
  if (skyKey) {
    add(scene.add.image(0, 0, skyKey).setOrigin(0).setDisplaySize(GAME_WIDTH, STATION_LAYOUT.cityBottomY));
  } else {
    add(scene.add.rectangle(0, 0, GAME_WIDTH, STATION_LAYOUT.cityBottomY, dusk ? 0x2b2440 : 0x5f8fbd).setOrigin(0));
  }
  const sunX = 520;
  const sunY = dusk ? 106 : 88;
  add(scene.add.circle(sunX, sunY, dusk ? 26 : 28, 0xffd58a, dusk ? 0.2 : 0.24));
  add(scene.add.circle(sunX, sunY, dusk ? 17 : 19, dusk ? 0xffd7a0 : 0xfff3cf, 0.95));

  // 2. 两层城市剪影，底边 y=262
  const bottom = STATION_LAYOUT.cityBottomY;
  const far = scene.add.graphics();
  far.fillStyle(dusk ? 0x5a4462 : 0x8fb0c8, 1);
  for (const [x, w, h] of FAR_BUILDINGS) far.fillRect(x, bottom - h, w, h);
  add(far);

  const near = scene.add.graphics();
  near.fillStyle(dusk ? 0x3a2f52 : 0x6f93b0, 1);
  for (const [x, w, h] of NEAR_BUILDINGS) near.fillRect(x, bottom - h, w, h);
  near.fillStyle(0xffd27a, dusk ? 0.85 : 0.6);
  for (const [x, y] of NEAR_WINDOWS) near.fillRect(x, y, 4, 6);
  add(near);

  // 3. 对面围墙 y=252~290，铁轨 y=290~308
  const wall = STATION_LAYOUT.wallY;
  const wallH = STATION_LAYOUT.wallHeight;
  add(scene.add.rectangle(0, wall, GAME_WIDTH, wallH, dusk ? 0x4a4258 : 0x8b94a0).setOrigin(0));
  add(scene.add.rectangle(0, wall, GAME_WIDTH, 3, dusk ? 0x6a6078 : 0xb3bac2).setOrigin(0));
  // 蓝底白字站名牌
  add(scene.add.rectangle(66, 258, 92, 26, 0x1f4f9e).setOrigin(0).setStrokeStyle(1, 0x123566));
  add(
    scene.add
      .text(66 + 46, 258 + 13, '江 州 站', {
        fontFamily: FONT,
        fontSize: '14px',
        color: '#ffffff',
      })
      .setOrigin(0.5),
  );

  const railY = STATION_LAYOUT.railY;
  const railH = STATION_LAYOUT.groundY - railY;
  add(scene.add.rectangle(0, railY, GAME_WIDTH, railH, dusk ? 0x37323f : 0x6f6d72).setOrigin(0));
  const sleepers = scene.add.graphics();
  sleepers.fillStyle(dusk ? 0x4a3d38 : 0x6b584a, 1);
  for (let x = 4; x < GAME_WIDTH; x += 24) sleepers.fillRect(x, railY + 2, 12, 14);
  add(sleepers);
  add(scene.add.rectangle(0, railY + 6, GAME_WIDTH, 2, dusk ? 0x8b93a3 : 0xb8c0cc).setOrigin(0));
  add(scene.add.rectangle(0, railY + 13, GAME_WIDTH, 2, dusk ? 0x8b93a3 : 0xb8c0cc).setOrigin(0));

  // 4. 列车（绿皮车）
  const train = scene.add.container(0, 0).setDepth(2);
  const t = STATION_LAYOUT.train;
  const trainLight = dusk ? 0x4f8b69 : 0x5a9b79;
  const trainDark = dusk ? 0x2e5c47 : 0x37705a;
  // 上浅下深
  train.add(scene.add.rectangle(t.x, t.y, t.width, 52, trainLight).setOrigin(0));
  train.add(scene.add.rectangle(t.x, t.y + 52, t.width, 52, trainDark).setOrigin(0));
  // 中间黄线
  train.add(scene.add.rectangle(t.x, t.y + 48, t.width, 4, 0xf2c94c).setOrigin(0));
  // 车底深色
  train.add(scene.add.rectangle(t.x, t.y + t.height - 6, t.width, 6, 0x18251f).setOrigin(0));

  const win = STATION_LAYOUT.windows;
  const winBg = dusk ? 0xf3d190 : 0xdde9f0;
  const curtain = dusk ? 0xd8b97a : 0xb8c8d2;
  const silhouetteOffsets = [-2, 2, 0, -1, 2, -2];
  const silhouettes = scene.add.graphics();
  win.xs.forEach((wx, index) => {
    const bg = scene.add.rectangle(wx, win.y, win.width, win.height, winBg).setOrigin(0);
    bg.setStrokeStyle(1, 0x20382b);
    train.add(bg);
    // 窗帘
    train.add(scene.add.rectangle(wx + 2, win.y + 1, 7, win.height - 2, curtain).setOrigin(0).setAlpha(0.85));
    train.add(
      scene.add.rectangle(wx + win.width - 9, win.y + 1, 7, win.height - 2, curtain).setOrigin(0).setAlpha(0.85),
    );
    // 人影
    const cx = wx + win.width / 2 + silhouetteOffsets[index];
    silhouettes.fillStyle(0x4a3a30, 0.72);
    silhouettes.fillCircle(cx, win.y + 12, 4);
    silhouettes.fillRect(cx - 7, win.y + 16, 14, 9);
  });
  train.add(silhouettes);

  // 车门开口（暖光）+ 可关闭的门板
  const d = STATION_LAYOUT.door;
  train.add(scene.add.rectangle(d.x, d.y, d.width, d.height, dusk ? 0xffcf7a : 0xffe0a3).setOrigin(0));
  train.add(
    scene.add
      .rectangle(d.x + 3, d.y + 3, d.width - 6, d.height - 6, 0xffeab8)
      .setOrigin(0)
      .setAlpha(0.85),
  );
  const door = scene.add.rectangle(d.x, d.y, d.width, d.height, trainDark).setOrigin(0).setAlpha(0);
  door.setStrokeStyle(1, 0x1a3327);
  train.add(door);

  add(train);

  // 5. 站台地面 y=308~360：图集地面平铺 + 白线 + 黄色安全线
  const groundY = STATION_LAYOUT.groundY;
  const groundFrame = sceneryManifest.frames['ground_walk_station_tile'];
  const atlasKey = groundFrame ? atlasTextureKey(groundFrame.atlas) : '';
  if (groundFrame && atlasKey && scene.textures.exists(atlasKey)) {
    const groundTile = scene.add
      .tileSprite(0, groundY, GAME_WIDTH, STATION_LAYOUT.groundHeight, atlasKey, groundFrame.frame)
      .setOrigin(0);
    add(groundTile);
  } else {
    add(scene.add.rectangle(0, groundY, GAME_WIDTH, STATION_LAYOUT.groundHeight, 0x6f6b78).setOrigin(0));
  }
  add(scene.add.rectangle(0, groundY + 1, GAME_WIDTH, 2, 0xf2f2ea).setOrigin(0));
  add(scene.add.rectangle(0, groundY + 8, GAME_WIDTH, 3, 0xe8c23a).setOrigin(0));

  // 6. 顶棚、柱子、灯与傍晚光锥
  const roofY = STATION_LAYOUT.roofY;
  add(scene.add.rectangle(0, roofY, GAME_WIDTH, STATION_LAYOUT.roofHeight, dusk ? 0x1a2130 : 0x374a5e).setOrigin(0));
  add(
    scene.add.rectangle(0, roofY + STATION_LAYOUT.roofHeight - 3, GAME_WIDTH, 3, dusk ? 0x2c3648 : 0x5a6d80).setOrigin(0),
  );
  const pillarColor = dusk ? 0x2a3245 : 0x59697a;
  for (const x of STATION_LAYOUT.pillarXs) {
    add(scene.add.rectangle(x - 5, roofY + STATION_LAYOUT.roofHeight, 10, groundY - roofY - STATION_LAYOUT.roofHeight, pillarColor).setOrigin(0));
  }
  if (dusk) {
    const cones = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    cones.fillStyle(0xffd58a, 0.07);
    for (const x of STATION_LAYOUT.lightXs) {
      cones.fillTriangle(x, roofY + STATION_LAYOUT.roofHeight, x - 36, groundY, x + 36, groundY);
    }
    add(cones);
  }
  const lampColor = dusk ? 0xffe4ad : 0xf6f6e8;
  for (const x of STATION_LAYOUT.lightXs) {
    add(scene.add.rectangle(x - 5, roofY + STATION_LAYOUT.roofHeight, 10, 4, lampColor).setOrigin(0));
    add(scene.add.circle(x, roofY + STATION_LAYOUT.roofHeight + 2, 5, lampColor, dusk ? 0.35 : 0.22));
  }

  // 7. 车次吊牌 (398,74) 118×40
  add(scene.add.rectangle(398, 74, 118, 40, 0x121826).setOrigin(0).setStrokeStyle(1, 0x3a4460));
  add(scene.add.rectangle(408, roofY + STATION_LAYOUT.roofHeight, 2, 11, 0x3a4460).setOrigin(0));
  add(scene.add.rectangle(504, roofY + STATION_LAYOUT.roofHeight, 2, 11, 0x3a4460).setOrigin(0));
  add(
    scene.add
      .text(398 + 59, 74 + 12, trainLabel, {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#ffb347',
      })
      .setOrigin(0.5),
  );
  add(
    scene.add
      .text(398 + 59, 74 + 28, dusk ? '开往南方 · 检票' : '江州站 · 到达', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#7fd68a',
      })
      .setOrigin(0.5),
  );

  // 8. 道具：图集物件摆在两侧，不遮挡 x=192~448 的走路范围
  const addProp = (frameKey: string, x: number, bottomY: number): void => {
    const frame = sceneryManifest.frames[frameKey];
    if (!frame) return;
    const key = atlasTextureKey(frame.atlas);
    if (!scene.textures.exists(key)) return;
    add(scene.add.image(x, bottomY, key, frame.frame).setOrigin(0.5, 1));
  };
  const propBottom = 348;
  addProp('vending_machine', 52, propBottom);
  addProp('bench', 112, propBottom);
  addProp('trash_can', 150, propBottom);
  addProp('planter', 492, propBottom);
  addProp('bench', 548, propBottom);
  addProp('trash_can', 610, propBottom);

  return { root, train, door };
}
