import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';

export const STATION_LAYOUT = {
  sky: { height: 190, top: 0x2b3350, horizon: 0x4a3f55, glow: 0x8a5a55 },
  roofY: 52,
  pillarXs: [40, 200, 360, 520],
  groundY: 308,
  railY: 342,
  train: { x: 548, y: 206, width: 620, height: 132 },
} as const;

export interface StationView {
  root: Phaser.GameObjects.Container;
  train: Phaser.GameObjects.Container;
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
  const body = scene.add.rectangle(548, 206, 620, 132, 0x2f3b57).setOrigin(0);
  const stripe = scene.add.rectangle(548, 250, 620, 16, 0x4d7bd1).setOrigin(0);
  const roof = scene.add.rectangle(548, 200, 620, 10, 0x1f2740).setOrigin(0);
  train.add([body, stripe, roof]);
  for (let i = 0; i < 5; i++) {
    const window = scene.add.rectangle(576 + i * 116, 222, 82, 20, 0xf0d79a).setOrigin(0);
    window.setAlpha(0.85);
    train.add(window);
  }
  train.add(
    scene.add
      .text(612, 300, options.trainLabel ?? 'K 2026', {
        fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
        fontSize: '11px',
        color: '#cfd6e6',
      })
      .setOrigin(0, 0.5),
  );
  root.add(train);
  return { root, train };
}
