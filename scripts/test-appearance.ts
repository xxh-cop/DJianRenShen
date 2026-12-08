/**
 * 外观规则测试：npm run test:appearance
 */
import { readFileSync } from 'node:fs';
import { computeAppearance } from '../src/core/appearance';
import type { AppearanceData } from '../src/core/appearance';
import { createBaseState } from '../src/core/state';
import type { AttrKey, MajorKey } from '../src/core/types';

let failures = 0;

function assert(cond: boolean, message: string): void {
  if (cond) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ ${message}`);
    failures += 1;
  }
}

const data = JSON.parse(
  readFileSync(new URL('../src/data/appearance.json', import.meta.url), 'utf8'),
) as AppearanceData;

type Attrs = Partial<Record<AttrKey, number>>;

function stateWith(
  attrs: Attrs = {},
  extra: { major?: MajorKey; gender?: string; year?: number; stayUp?: number; money?: number } = {},
) {
  const state = createBaseState(extra.major ?? 'computer', '', extra.gender ?? 'male', '测试', 7);
  Object.assign(state.attrs, attrs);
  if (extra.year !== undefined) state.year = extra.year;
  if (extra.money !== undefined) state.money = extra.money;
  if (extra.stayUp !== undefined) state.counters.stayUp = extra.stayUp;
  return state;
}

console.log('\n=== 基础外观 ===');
{
  const look = computeAppearance(stateWith(), data);
  assert(look.layers.clothes === 'hoodie', '默认穿卫衣');
  assert(look.layers.hair === 'short', '男生默认短发');
  assert(look.layers.face === 'normal', '默认普通脸');
  assert(look.layers.fx === 'none', '默认无头顶特效');
  assert(look.speedMul === 1, '默认速度倍率 1');
  assert(look.gray === false, '默认不灰');
}

console.log('\n=== 心态 ===');
{
  const tired = computeAppearance(stateWith({ mood: 25 }), data);
  assert(tired.layers.face === 'dark_circles', '心态 < 30 出现黑眼圈');
  assert(tired.speedMul === 0.75, '心态 < 30 走路变慢');

  const cloud = computeAppearance(stateWith({ mood: 15 }), data);
  assert(cloud.layers.fx === 'cloud', '心态 < 20 头顶小乌云');

  const broken = computeAppearance(stateWith({ mood: 5 }), data);
  assert(broken.layers.fx === 'rain', '心态 < 10 头顶下雨');
  assert(broken.gray === true, '道心破碎整体变灰');
}

console.log('\n=== 能力 / 金钱 ===');
{
  assert(computeAppearance(stateWith({ skill: 60 }), data).layers.fx === 'laptop', '能力 ≥ 60 背电脑包');
  assert(
    computeAppearance(stateWith({}, { money: 80 }), data).layers.fx === 'headphones',
    '金钱 ≥ 80 戴耳机',
  );
  assert(
    computeAppearance(stateWith({ skill: 60 }, { money: 80 }), data).layers.fx ===
      'laptop_headphones',
    '能力与金钱都达标时两者叠加',
  );
}

console.log('\n=== 头发 / 衣服 ===');
{
  assert(
    computeAppearance(stateWith({ study: 55 }), data).layers.hair === 'recede1',
    '计算机学业 ≥ 50 发际线后移一级',
  );
  assert(
    computeAppearance(stateWith({ study: 75 }), data).layers.hair === 'recede2',
    '计算机学业 ≥ 70 发际线后移两级',
  );
  assert(
    computeAppearance(stateWith({ study: 90, mood: 80 }, { major: 'medicine' }), data).layers.hair ===
      'short',
    '非计算机专业不掉发',
  );
  assert(
    computeAppearance(stateWith({ study: 90, mood: 80 }), data).layers.face === 'normal',
    '学业高本身不产生黑眼圈',
  );
  assert(
    computeAppearance(stateWith({ mood: 70 }, { stayUp: 5 }), data).layers.face === 'dark_circles',
    '熬夜≥5 即使心态不差也有黑眼圈',
  );
  assert(
    computeAppearance(stateWith({}, { stayUp: 5 }), data).layers.hair === 'messy',
    '熬夜 ≥ 5 次头发凌乱',
  );
  assert(
    computeAppearance(stateWith({}, { gender: 'female' }), data).layers.hair === 'bob',
    '女生默认波波头',
  );
  assert(
    computeAppearance(stateWith({}, { year: 4 }), data).layers.clothes === 'shirt',
    '大四换衬衫',
  );
  assert(
    computeAppearance(stateWith({ exp: 65 }), data).layers.clothes === 'sport',
    '经历 ≥ 60 穿运动服',
  );
}

console.log('\n=== 变化提醒 ===');
{
  const a = computeAppearance(stateWith({ mood: 45 }), data);
  const b = computeAppearance(stateWith({ mood: 15 }), data);
  assert(a.signature !== b.signature, '不同外观的 signature 不同，可用于触发闪烁');
}

if (failures === 0) {
  console.log('\n🎉 外观规则测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
