import { InputGate } from '../src/core/inputGate';

// inputGate 测试：验证确认键边沿闸门在各种情况下的行为
// 覆盖 T3 步骤 1 要求：按住穿过、松开再按、激活前已按下、快速连按、多键

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    console.error('  ✗', msg);
    process.exitCode = 1;
  } else {
    console.log('  ✓', msg);
  }
}

function assertGate(desc: string, fn: () => boolean): void {
  const ok = fn();
  if (!ok) {
    console.error('  ✗', desc);
    process.exitCode = 1;
  } else {
    console.log('  ✓', desc);
  }
}

console.log('=== InputGate 闸门测试 ===');

{
  // 基本场景：激活时已按住 KeyD → 第一次 keydown 不算
  console.log('\n场景 1：按住 D 穿过闸门');
  const gate = new InputGate();
  const t0 = 1000;
  gate.open(t0, ['KeyD']); // 玩家正按着 D 走路，Dialog 打开
  // 激活瞬间的 keydown（Phaser held 键 40ms 补发 repeat=true）
  assertGate('激活瞬间 repeat=true 不算', () =>
    gate.consume('a', t0, 'KeyD', true) === false);
  assertGate('激活瞬间 repeat=false（新按下）但距激活=0 不算', () =>
    gate.consume('a', t0, 'KeyD', false) === false);
  // 延迟 150ms 之后，repeat=false 但没 released → 还是不算
  assertGate('150ms 后但未 released 不算', () =>
    gate.consume('a', t0 + 160, 'KeyD', false) === false);
  // 松开 KeyD
  gate.markReleased('KeyD');
  // 然后再按
  assertGate('松开再按 → 算有效确认', () =>
    gate.consume('a', t0 + 200, 'KeyD', false) === true);
  gate.close();
}

{
  // 场景 2：激活时没按住 → 第一次 keydown（repeat=false）就算
  console.log('\n场景 2：激活时没按住键');
  const gate = new InputGate();
  gate.open(1000, []);
  assertGate('第一次 repeat=false → 算有效', () =>
    gate.consume('a', 1000 + 200, 'Space', false) === true);
  // 紧接着 repeat=true 不算
  assertGate('紧接着 repeat=true → 不算', () =>
    gate.consume('a', 1000 + 240, 'Space', true) === false);
  gate.close();
}

{
  // 场景 3：距激活 < 150ms 的新按键也不算（防激活瞬间穿）
  console.log('\n场景 3：距激活 < 150ms');
  const gate = new InputGate();
  gate.open(1000, []);
  assertGate('100ms 后新按键 → 不算', () =>
    gate.consume('a', 1100, 'Space', false) === false);
  assertGate('150ms 后新按键 → 算', () =>
    gate.consume('a', 1150, 'Space', false) === true);
  gate.close();
}

{
  // 场景 4：岔路口场景——按住 D 走到岔路口，不应自动确认
  console.log('\n场景 4：岔路口（按住 D 走进来）');
  const gate = new InputGate();
  gate.open(5000, ['KeyD']); // 岔路口激活，玩家还按着 D
  // 游戏循环每帧检测 D justDown → dNow=true, dWasDown=false 瞬间 confirm
  // 用 inputGate 后：第一次消费不算
  assertGate('激活瞬间 KeyD(held) → 不算', () =>
    gate.consume('fork-d', 5000, 'KeyD', false) === false);
  // 150ms 后还是不算（没 released）
  assertGate('150ms 后没 released → 不算', () =>
    gate.consume('fork-d', 5200, 'KeyD', false) === false);
  // 玩家松开 D（真的松开了，岔路面板上选分支）
  gate.markReleased('KeyD');
  assertGate('松开再按 → 算', () =>
    gate.consume('fork-d', 5400, 'KeyD', false) === true);
  gate.close();
}

{
  // 场景 5：多键同时按住（D + Space 都按住穿过）
  console.log('\n场景 5：多键同时按住穿过');
  const gate = new InputGate();
  gate.open(1000, ['KeyD', 'Space']);
  assertGate('KeyD held → 不算', () => gate.consume('a', 1200, 'KeyD', false) === false);
  assertGate('Space held → 不算', () => gate.consume('a', 1200, 'Space', false) === false);
  gate.markReleased('KeyD');
  assertGate('KeyD released 后 → KeyD 算', () => gate.consume('a', 1250, 'KeyD', false) === true);
  assertGate('Space 还没 released → Space 不算', () => gate.consume('a', 1260, 'Space', false) === false);
  gate.markReleased('Space');
  assertGate('Space released 后 → Space 算', () => gate.consume('a', 1300, 'Space', false) === true);
  gate.close();
}

{
  // 场景 6：闸门关闭后任何按键都不算
  console.log('\n场景 6：闸门关闭后');
  const gate = new InputGate();
  gate.open(1000, []);
  gate.close();
  assertGate('关闭后按键 → 不算', () => gate.consume('a', 2000, 'Space', false) === false);
}

{
  // 场景 7：自定义 minDelayMs
  console.log('\n场景 7：自定义最小延迟');
  const gate = new InputGate();
  gate.open(1000, [], 50);
  assertGate('40ms 后 → 不算', () => gate.consume('a', 1040, 'X', false) === false);
  assertGate('60ms 后 → 算', () => gate.consume('a', 1060, 'X', false) === true);
  gate.close();
}

console.log('\n=== InputGate 测试结束 ===');
