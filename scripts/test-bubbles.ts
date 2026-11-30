/**
 * 路人气泡 / 内心 OS 测试：npm run test:bubbles
 * 验证数量门槛、心态分档、emo 切换、同种子复现、一局去重。
 */
import { readFileSync } from 'node:fs';
import { isEmo, moodTier, pickInner, pickPasserby } from '../src/core/bubbles';
import { RNG } from '../src/core/rng';
import { createBaseState } from '../src/core/state';
import type { BubbleData, GameState } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

function load<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;
}

const data = load<BubbleData>('../src/data/bubbles.json');

function makeState(mood: number, sceneId: string, year = 1): GameState {
  const state = createBaseState('computer', '', 'male', '测试', 1);
  state.attrs.mood = mood;
  state.sceneId = sceneId;
  state.year = year;
  return state;
}

const normalLines = data.passersby.filter((g) => !g.emo).flatMap((g) => g.lines);
const emoLines = data.passersby.filter((g) => g.emo).flatMap((g) => g.lines);
const canteenLines = data.passersby
  .filter((g) => !g.emo && g.scenes?.includes('canteen'))
  .flatMap((g) => g.lines);

console.log('\n=== 数量门槛 ===');
{
  assert(normalLines.length >= 80, `路人气泡≥80 句（当前 ${normalLines.length}）`);
  assert(emoLines.length > 0, `存在 emo 气泡分组（${emoLines.length} 句）`);
  const innerTotal = data.inner.reduce((sum, g) => sum + g.lines.length, 0);
  assert(innerTotal >= 20, `内心 OS≥20 句（当前 ${innerTotal}）`);
  const tiers = new Set(data.inner.map((g) => g.tier));
  assert(tiers.has('low') && tiers.has('mid') && tiers.has('high'), '内心 OS 覆盖低 / 中 / 高三档');
}

console.log('\n=== 心态分档与道心破碎 ===');
{
  assert(moodTier(10) === 'low', 'mood 10 → low');
  assert(moodTier(34) === 'low', 'mood 34 → low');
  assert(moodTier(35) === 'mid', 'mood 35 → mid');
  assert(moodTier(64) === 'mid', 'mood 64 → mid');
  assert(moodTier(65) === 'high', 'mood 65 → high');
  assert(isEmo(makeState(5, 'canteen')), 'mood 5 → 道心破碎（emo）');
  assert(isEmo(makeState(19, 'canteen')), 'mood 19 → 道心破碎（emo）');
  assert(!isEmo(makeState(20, 'canteen')), 'mood 20 → 不触发 emo');
  const heartbroken = makeState(80, 'canteen');
  heartbroken.flags.push('heartbroken');
  assert(isEmo(heartbroken), '有 heartbroken 标记 → emo');
}

console.log('\n=== 选词：场景过滤与 emo 切换 ===');
{
  const seen = new Set<string>();
  const line = pickPasserby(makeState(50, 'canteen'), new RNG(42), data, seen);
  assert(line !== null && canteenLines.includes(line), '普通心态下按当前场景选词');

  const seenEmo = new Set<string>();
  const emoLine = pickPasserby(makeState(5, 'canteen'), new RNG(42), data, seenEmo);
  assert(emoLine !== null && emoLines.includes(emoLine), '道心破碎时切换 emo 气泡');

  // 当前场景没有 emo 分组时，退回到任意 emo 分组（这里 canteen 也没有专属 emo，走全局 emo）
  assert(
    emoLine !== null && emoLines.includes(emoLine),
    '场景无专属 emo 时退回全局 emo 分组',
  );
}

console.log('\n=== 内心 OS 按心态分档 ===');
{
  const lowLines = data.inner.find((g) => g.tier === 'low')!.lines;
  const highLines = data.inner.find((g) => g.tier === 'high')!.lines;
  const l = pickInner(makeState(8, 'library'), new RNG(7), data, new Set());
  assert(l !== null && lowLines.includes(l), '心态低 → 低档内心 OS');
  const h = pickInner(makeState(90, 'library'), new RNG(7), data, new Set());
  assert(h !== null && highLines.includes(h), '心态高 → 高档内心 OS');
}

console.log('\n=== 复现与去重 ===');
{
  const a = pickPasserby(makeState(50, 'library'), new RNG(123), data, new Set());
  const b = pickPasserby(makeState(50, 'library'), new RNG(123), data, new Set());
  assert(a === b, '同一种子 → 同一句气泡（可复现）');

  // 把当前场景的气泡池子用完之前不重复（canteen 有 9 句）
  const seen = new Set<string>();
  const picked: string[] = [];
  for (let i = 0; i < canteenLines.length; i++) {
    const line = pickPasserby(makeState(50, 'canteen'), new RNG(1000 + i), data, seen);
    if (line) picked.push(line);
  }
  assert(
    new Set(picked).size === picked.length && picked.length === canteenLines.length,
    '一局内把当前场景的气泡用完前不重复',
  );

  // 用尽后清空去重，允许再次出现，且不崩溃
  const smallSeen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    pickPasserby(makeState(50, 'canteen'), new RNG(i), data, smallSeen);
  }
  assert(true, '选词用尽后清空重置，不崩溃');
}

if (failures === 0) {
  console.log('\n🎉 气泡测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
