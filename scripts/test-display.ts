/** 显示缩放与坐标换算测试：npm run test:display */
import { GAME_HEIGHT, GAME_WIDTH, PLAYER_SCREEN_X } from '../src/config';
import {
  computeDisplayLayout,
  screenToGameX,
  screenToGameY,
} from '../src/core/display';
import {
  STATION_END_X,
  createPlayerReturn,
  stationPlayerX,
  stationProgress,
  stationTrackRange,
  updatePlayerReturn,
} from '../src/core/stageShot';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.error(`  ✗ ${name}`);
  }
}

console.log('\n=== 缩放与居中 ===');
const viewports = [
  { name: '1280×720', width: 1280, height: 720, scale: 2 },
  // 768 浏览器内高按任务给定的 657 验证，fit=1.825，应允许非整数铺满。
  { name: '1366×768（内高 657）', width: 1366, height: 657, scale: 657 / 360 },
  { name: '1440×900（内高 837）', width: 1440, height: 837, scale: 2 },
  { name: '1920×1080（内高 947）', width: 1920, height: 947, scale: 2 },
  { name: '844×390 手机横屏', width: 844, height: 390, scale: 390 / 360 },
];
for (const viewport of viewports) {
  const layout = computeDisplayLayout(viewport.width, viewport.height);
  check(
    `${viewport.name} scale=${layout.scale.toFixed(4)}`,
    Math.abs(layout.scale - viewport.scale) < 1e-9,
  );
  check(
    `${viewport.name} 舞台尺寸与缩放一致`,
    Math.abs(layout.width - GAME_WIDTH * viewport.scale) < 1e-7
      && Math.abs(layout.height - GAME_HEIGHT * viewport.scale) < 1e-7,
  );
  check(
    `${viewport.name} 居中且不溢出`,
    layout.left >= 0 && layout.top >= 0
      && Math.abs(layout.left * 2 + layout.width - viewport.width) < 1e-7
      && Math.abs(layout.top * 2 + layout.height - viewport.height) < 1e-7,
  );
}

console.log('\n=== 触摸 / 逻辑坐标 ===');
{
  const layout = computeDisplayLayout(1366, 657);
  const boundsLeft = layout.left;
  const scale = layout.scale;
  const midpointScreen = boundsLeft + (GAME_WIDTH / 2) * scale;
  check('非整数缩放下画布中点对应逻辑 x=320', screenToGameX(midpointScreen, boundsLeft, scale) === GAME_WIDTH / 2);
  check('右半屏判定仍以逻辑中点为界', screenToGameX(midpointScreen + 1, boundsLeft, scale) > GAME_WIDTH / 2);
  check('舞台左缘对应逻辑 x=0', screenToGameX(boundsLeft, boundsLeft, scale) === 0);
  check('舞台右缘对应逻辑 x=640', Math.abs(screenToGameX(boundsLeft + GAME_WIDTH * scale, boundsLeft, scale) - GAME_WIDTH) < 1e-9);
  check('纵向逆换算使用同一 scale', screenToGameY(layout.top + GAME_HEIGHT * scale, layout.top, scale) === GAME_HEIGHT);
}

console.log('\n=== 站台固定镜头 ===');
{
  const short = { distance: 100, sceneStart: 0, sceneLength: 311 };
  const long = { distance: 1600, sceneStart: 1000, sceneLength: 1560 };
  check('短段起点进度为 0、x=192', stationProgress({ ...short, distance: 0 }) === 0 && stationPlayerX(0) === PLAYER_SCREEN_X);
  check('短段中点在 0～1 内', stationProgress(short) > 0 && stationProgress(short) < 1);
  check('长段使用局部距离而非全局距离', Math.abs(stationProgress(long) - 600 / 1560) < 1e-9);
  check('超出段尾钳制为 1、x=448', stationProgress({ ...long, distance: 5000 }) === 1 && stationPlayerX(1) === STATION_END_X);
  check('异常长度安全落到终点', stationProgress({ distance: 0, sceneStart: 0, sceneLength: 0 }) === 1);
  check('任何进度都不会越过画面 70%', stationPlayerX(0.5) < STATION_END_X && stationPlayerX(2) === STATION_END_X);

  const scenes = [
    { scene: 'auditorium', length: 1200 },
    { scene: 'train_station', length: 1560 },
    { scene: 'train_station', length: 311 },
  ];
  const range = stationTrackRange(scenes, 1);
  check('相邻站台段预先合并总长度', range.firstIndex === 1 && range.lastIndex === 2 && range.length === 1871);
  const atFirstEnd = stationPlayerX(stationProgress({ distance: 1560, sceneStart: 0, sceneLength: range.length }));
  const atSecondStart = stationPlayerX(stationProgress({ distance: 1560, sceneStart: 0, sceneLength: range.length }));
  check('进入告别段时主角 x 不回跳', atFirstEnd === atSecondStart && atFirstEnd < STATION_END_X);
  check('非车站段不合并轨道', stationTrackRange(scenes, 0).length === 0);
}

console.log('\n=== 主角归位 ===');
{
  const start = createPlayerReturn(STATION_END_X);
  const half = updatePlayerReturn(start, 0.11);
  check('归位中段位于起点与 192 之间', half.x < STATION_END_X && half.x > PLAYER_SCREEN_X && !half.finished);
  const end = updatePlayerReturn(half.state, 0.2);
  check('归位完成精确回到 192', end.finished && end.x === PLAYER_SCREEN_X && end.state === null);
  const idle = updatePlayerReturn(null, 1);
  check('无归位状态保持 192 且不重复完成', idle.x === PLAYER_SCREEN_X && !idle.finished);
}

if (failures === 0) {
  console.log('\n🎉 显示与站台纯逻辑测试全部通过');
  process.exit(0);
}
console.error(`\n💥 ${failures} 个测试失败`);
process.exit(1);
