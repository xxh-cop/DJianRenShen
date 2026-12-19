/** 显示缩放与坐标换算测试：npm run test:display */
import { GAME_HEIGHT, GAME_WIDTH, PLAYER_SCREEN_X } from '../src/config';
import {
  computeDisplayLayout,
  screenToGameX,
  screenToGameY,
} from '../src/core/display';
import {
  STATION_END_X,
  STATION_PLAYER_RANGE,
  createPlayerReturn,
  stationPlayerX,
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
{
  // fit < 2 时不再强制 ≥1：极小视口按实际 fit 铺满。
  const tiny = computeDisplayLayout(480, 270);
  check('480×270（fit=0.75）按实际比例 0.75 缩放', Math.abs(tiny.scale - 0.75) < 1e-9);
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

console.log('\n=== 站台固定镜头（F5） ===');
{
  // F5：旧 stationProgress(distance, start, length) → 新 stationPlayerX(playerDistance)
  // playerDistance = distance - stationStart；不再依赖轨道长度
  check('起点 playerDistance=0 → x=192', stationPlayerX(0) === PLAYER_SCREEN_X);
  check('中间 playerDistance=128 → x=320', stationPlayerX(128) === PLAYER_SCREEN_X + 128);
  check('playerDistance 超过 256 后钳制到 448', stationPlayerX(STATION_PLAYER_RANGE) === STATION_END_X);
  check('playerDistance 负安全钳制到 192', stationPlayerX(-500) === PLAYER_SCREEN_X);
  check('任何 playerDistance 都不会越过画面 70%', stationPlayerX(9999) === STATION_END_X);

  const scenes = [
    { scene: 'auditorium', length: 1200 },
    { scene: 'train_station', length: 400 },
    { scene: 'train_station', length: 311 },
  ];
  const range = stationTrackRange(scenes, 1);
  check('相邻站台段预先合并总长度', range.firstIndex === 1 && range.lastIndex === 2 && range.length === 711);
  // 进入第二段时 playerDistance 连续 → x 不回跳
  const atFirstEnd = stationPlayerX(400);
  const atSecondStart = stationPlayerX(400);
  check('进入告别段时主角 x 不回跳', atFirstEnd === atSecondStart && atFirstEnd >= STATION_END_X);
  check('非车站段不合并轨道', stationTrackRange(scenes, 0).length === 0);
}

console.log('\n=== 主角归位（F5 动态 duration） ===');
{
  // createPlayerReturn 默认 duration=0.7s；或传 walkSpeed 动态计算
  const start = createPlayerReturn(STATION_END_X);  // duration 0.7s
  const half = updatePlayerReturn(start, 0.35);
  check('归位中段位于起点与 192 之间', half.x < STATION_END_X && half.x > PLAYER_SCREEN_X && !half.finished);
  const end = updatePlayerReturn(half.state, 0.5);  // 累计 0.85s > 0.7s
  check('归位完成精确回到 192', end.finished && end.x === PLAYER_SCREEN_X && end.state === null);
  const idle = updatePlayerReturn(null, 1);
  check('无归位状态保持 192 且不重复完成', idle.x === PLAYER_SCREEN_X && !idle.finished);
  const again = updatePlayerReturn(end.state, 0.5);
  check('归位完成后重复调用保持幂等', again.finished === false && again.x === PLAYER_SCREEN_X && again.state === null);
  // 动态 duration 测试：高速度 → duration 短
  const fast = createPlayerReturn(STATION_END_X, 800);  // walkSpeed 800 → duration ≈ 0.32s
  const doneFast = updatePlayerReturn(fast, 0.5);
  check('高 walkSpeed 时归位快速完成', doneFast.finished && doneFast.x === PLAYER_SCREEN_X);
}

if (failures === 0) {
  console.log('\n🎉 显示与站台纯逻辑测试全部通过');
  process.exit(0);
}
console.error(`\n💥 ${failures} 个测试失败`);
process.exit(1);
