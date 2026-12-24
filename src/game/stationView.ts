import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';

/**
 * F0B：站台布局常量。
 * 镜头规则（T12 统一）：
 *   镜头站在站台上望向列车。从远到近依次是：
 *     1. 天空 + 站台顶棚和后墙（pillar）
 *     2. 列车（完整可见，有车门、车窗、车身条纹）
 *     3. 站台边缘线（platform top rail）
 *     4. 站台上的人（FEET_Y=330 左右，在 platform top rail y=308 之上）
 *   铁轨 railY=342 不能出现在人物前面（深度层列车=2，站台=1，人物=307+y+1）。
 *
 * 主角站台屏幕范围：PLAYER_SCREEN_X(192) → STATION_END_X(448)，
 * 列车停稳 body 左边缘 230 / 右边缘 640（完整入画），
 * 车门 doorCenterX = 460（主角终点 448 的正前方，上车位置）。
 */
export const STATION_LAYOUT = {
  sky: { height: 190, top: 0x2b3350, horizon: 0x4a3f55, glow: 0x8a5a55 },
  roofY: 52,
  pillarXs: [40, 200, 360, 520],
  groundY: 308,
  railY: 342,
  // F0B：列车完整在画面内（body 右边缘 = GAME_WIDTH=640），车门在主角终点正前方
  train: {
    x: 230,              // body 左边缘
    y: 206,              // body top
    width: 410,          // body 右边缘 = 230+410 = 640
    height: 108,
    stripeY: 250,        // 蓝条纹 top
    roofY: 200,          // 车顶 top
  },
  // T12：车门停在主角终点(448)正前方 12px 处，宽 24px，车身内
  door: { x: 448 - 8, y: 226, width: 24, height: 84 },  // 226..310 覆盖车身主要区
} as const;

export interface StationView {
  root: Phaser.GameObjects.Container;
  train: Phaser.GameObjects.Container;
  /** T12：列车的车门精灵（可单独做关车动画） */
  door: Phaser.GameObjects.Rectangle;
}

/** 序章与毕业送别共用的站台构图；只替换光线与列车文字等状态。 */
export function drawStation(
  scene: Phaser.Scene,
  options: { dusk?: boolean; trainLabel?: string } = {},
): StationView {
  const dusk = options.dusk ?? true;
  const skyTop = dusk ? STATION_LAYOUT.sky.top : 0x34465e;
  const skyHorizon = dusk ? STATION_LAYOUT.sky.horizon : 0x6d7885;
  const glow = dusk ? STATION_LAYOUT.sky.glow : 0xc4a77d;

  scene.cameras.main.setBackgroundColor('#10141f');
  const root = scene.add.container(0, 0).setDepth(0);
  const add = (object: Phaser.GameObjects.GameObject): void => {
    root.add(object);
  };

  add(scene.add.rectangle(0, 0, GAME_WIDTH, 190, skyTop).setOrigin(0));
  add(scene.add.rectangle(0, 120, GAME_WIDTH, 90, skyHorizon).setOrigin(0));
  add(scene.add.rectangle(0, 196, GAME_WIDTH, 46, glow).setOrigin(0).setAlpha(0.55));

  add(scene.add.rectangle(0, 52, GAME_WIDTH, 12, 0x1b2233).setOrigin(0));
  for (const x of STATION_LAYOUT.pillarXs) {
    add(scene.add.rectangle(x, 64, 10, 250, 0x232a3c).setOrigin(0));
    add(scene.add.rectangle(x - 4, 64, 18, 6, 0x3a4460).setOrigin(0));
  }
  add(scene.add.rectangle(0, 58, GAME_WIDTH, 3, 0x3a4460).setOrigin(0));

  add(scene.add.rectangle(0, 308, GAME_WIDTH, 34, 0x3b3b46).setOrigin(0));
  add(scene.add.rectangle(0, 308, GAME_WIDTH, 4, 0x55536a).setOrigin(0));
  add(scene.add.rectangle(0, 342, GAME_WIDTH, 18, 0x22222c).setOrigin(0));
  for (let x = 0; x < GAME_WIDTH; x += 28) {
    add(scene.add.rectangle(x + 6, 342, 14, 4, 0x4a4a55).setOrigin(0));
  }

  const train = scene.add.container(0, 0).setDepth(2);
  const t = STATION_LAYOUT.train;
  const body = scene.add.rectangle(t.x, t.y, t.width, t.height, 0x4a5a80).setOrigin(0);
  const stripe = scene.add.rectangle(t.x, t.stripeY, t.width, 16, 0x4d7bd1).setOrigin(0);
  const roof = scene.add.rectangle(t.x, t.roofY, t.width, 10, 0x1f2740).setOrigin(0);
  train.add([body, stripe, roof]);

  // F0B：4 个车窗均匀分布（完整在 body 宽度内）
  const winGap = (t.width - 24) / 4;  // 左右各留 12px 边距
  for (let i = 0; i < 4; i++) {
    const wx = t.x + 12 + i * winGap;
    const window = scene.add.rectangle(wx, 222, 60, 20, 0xf0d79a).setOrigin(0);
    window.setAlpha(0.85);
    train.add(window);
  }

  // T12：车门（可单独关车动画——用 alpha + 向右平移覆盖 door 开口）
  const door = scene.add.rectangle(
    STATION_LAYOUT.door.x,
    STATION_LAYOUT.door.y,
    STATION_LAYOUT.door.width,
    STATION_LAYOUT.door.height,
    0x1a1f33,
  ).setOrigin(0);
  train.add(door);
  // 车门上方的把手（装饰性 3px 竖线）
  train.add(
    scene.add.rectangle(
      STATION_LAYOUT.door.x + 8,
      STATION_LAYOUT.door.y + 28,
      2,
      14,
      0xa9b4cc,
    ).setOrigin(0),
  );

  train.add(
    scene.add
      .text(t.x + 12, t.y + t.height - 12, options.trainLabel ?? 'K 2026', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '11px',
        color: '#cfd6e6',
      })
      .setOrigin(0, 0.5),
  );
  root.add(train);
  return { root, train, door };
}
