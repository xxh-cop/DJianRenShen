/** 角色 / NPC 确定性生成测试：npm run test:characters */
import { readFileSync } from 'node:fs';
import {
  ACCESSORIES,
  BODY_TYPES,
  CHARACTER_DEFS,
  FIXED_NPC_DEFS,
  FIXED_NPC_IDS,
  NPC_BEHAVIORS,
  NPC_RANDOM_LIMIT,
  PORTRAIT_MOODS,
  buildNpcSpawns,
  catAllowedInScene,
  catShouldAppear,
  characterAssetId,
  characterVariant,
  crushStyleGender,
  isCatFriend,
  npcGray,
  npcLookId,
  npcPresetLook,
  OUTFITS,
  parentHairVariant,
  portraitPath,
  resolveNpcProfile,
  selectedCrushCharacterId,
  speakerToCharacter,
  visibleRandomNpcs,
} from '../src/core/characters';
import type { NpcConfig } from '../src/core/characters';
import type { GameState } from '../src/core/types';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`✓ ${name}`);
  else {
    failures += 1;
    console.error(`✗ ${name}`);
  }
}

const art = JSON.parse(readFileSync(new URL('../src/data/sceneArt.json', import.meta.url), 'utf8')) as {
  scenes: Record<string, { npc?: NpcConfig }>;
};

const base: NpcConfig = {
  density: 0.8,
  behaviors: ['walk_toward', 'walk_along', 'bike', 'sit_read', 'queue', 'chat_pair', 'drag_luggage'],
  extras: ['backpack', 'book', 'phone', 'luggage'],
  fixed: [{ id: 'librarian', at: 0.6, behavior: 'sit_read', bubble: '轻声一点。' }],
};

const options = {
  sceneId: 'library',
  seed: 20261205,
  length: 1600,
  year: 1,
  season: 'autumn' as const,
  weather: 'clear' as const,
  profile: base,
};

const a = buildNpcSpawns(options);
const b = buildNpcSpawns(options);
check('同种子生成结果完全一致', JSON.stringify(a) === JSON.stringify(b));
const visible = visibleRandomNpcs(a, 0);
check('同屏随机路人不超过 12 个', visible.length <= NPC_RANDOM_LIMIT);
// 每个行为组的组长占一个生成序号；组员是额外实例，不参与“前 8 个”去重约束。
const firstEight = a.filter((npc) => npc.kind === 'random' && (npc.groupIndex ?? 0) === 0).slice(0, 8);
const signatures = new Set(firstEight.map((npc) => npc.lookId));
check('前 8 个随机路人外观互不相同', signatures.size >= Math.min(8, firstEight.length));
const highDensity = buildNpcSpawns({ ...options, profile: { ...base, density: 1 } });
const highDensityLeaders = highDensity.filter((npc) => npc.kind === 'random' && (npc.groupIndex ?? 0) === 0).slice(0, 8);
check('队列等多成员行为也保证前 8 组外观不同', new Set(highDensityLeaders.map((npc) => npc.lookId)).size === Math.min(8, highDensityLeaders.length));
check('固定 NPC 保留配置与气泡', a.some((npc) => npc.kind === 'fixed' && npc.fixedId === 'librarian' && npc.bubble === '轻声一点。'));
check('所有外观取值都在词表内', a.every((npc) =>
  BODY_TYPES.includes(npc.look.body)
  && ACCESSORIES.includes(npc.look.accessory ?? 'backpack')
  && NPC_BEHAVIORS.includes(npc.behavior)));

const rain = resolveNpcProfile(base, { year: 1, season: 'autumn', weather: 'rain' });
check('下雨强制带伞', rain.forcedAccessory === 'umbrella');
const rainy = buildNpcSpawns({
  ...options,
  weather: 'rain',
  profile: { ...base, density: 1, behaviors: ['walk_toward', 'sit_read', 'queue'] },
});
check('雨天每个路人都有独立伞层', rainy.filter((npc) => npc.kind === 'random').every((npc) => npc.look.umbrella === true));
check('雨伞不覆盖书本等真实配件', rainy.some((npc) => npc.look.umbrella && npc.look.accessory === 'book'));
const preset = npcPresetLook('jacket', 7);
check('路人 lookId 与预设外观同源', npcLookId(preset.outfit, 7) === 'npc_jacket_7'
  && preset.accessory === 'headphones'
  && npcLookId(preset.outfit, 17) === npcLookId(preset.outfit, 7));
const manifest = JSON.parse(readFileSync(new URL('../public/assets/characters/manifest.json', import.meta.url), 'utf8')) as {
  npcs: { rows: Record<string, number> };
};
check('80 个预设路人全部有图集行', OUTFITS.every((outfit) =>
  Array.from({ length: 10 }, (_, slot) => npcLookId(outfit, slot))
    .every((id) => manifest.npcs.rows[id] !== undefined)));
const winter = resolveNpcProfile(base, { year: 1, season: 'winter', weather: 'clear' });
check('冬季穿羽绒服', winter.outfit === 'down_coat');
const graduation = resolveNpcProfile(base, { year: 4, season: 'summer', weather: 'clear', term: 'summer' });
check('毕业季穿学位服', graduation.outfit === 'gown');
const seasonal = resolveNpcProfile({
  ...base,
  seasonal: { winter: { density: 0.2, behaviors: ['walk_along'] } },
}, { year: 1, season: 'winter', weather: 'clear' });
check('季节覆盖生效', seasonal.density === 0.2 && seasonal.behaviors.length === 1 && seasonal.behaviors[0] === 'walk_along');

// 8 种行为都能在对应场景生成（用高密度长场景扩大样本）。
const allBehaviors = new Set<string>();
for (const sceneId of ['school_gate', 'playground', 'library', 'canteen', 'train_station', 'shopping_street']) {
  const config = art.scenes[sceneId]?.npc;
  if (!config) continue;
  const spawns = buildNpcSpawns({
    ...options,
    sceneId,
    length: 4200,
    profile: { ...config, density: 1 },
  });
  for (const npc of spawns) allBehaviors.add(npc.behavior);
}
for (const behavior of NPC_BEHAVIORS) {
  check(`行为可生成：${behavior}`, allBehaviors.has(behavior));
}

check('24 个场景都有 npc 配置', Object.keys(art.scenes).length === 24
  && Object.values(art.scenes).every((scene) => Boolean(scene.npc)));
const fixedIds = new Set<string>();
for (const scene of Object.values(art.scenes)) {
  for (const fixed of scene.npc?.fixed ?? []) fixedIds.add(fixed.id);
}
check('9 类专属 NPC 全部落位', FIXED_NPC_IDS.every((id) => fixedIds.has(id)));
check('专属 NPC 都有角色定义', FIXED_NPC_IDS.every((id) => Boolean(FIXED_NPC_DEFS[id])));
check('重要角色定义齐全', ['juan', 'chen', 'lin', 'senior', 'crush_a', 'crush_b', 'crush_c', 'father', 'mother']
  .every((id) => Boolean(CHARACTER_DEFS[id])));

const state = {
  attrs: { mood: 10 },
  flags: ['heartbroken'],
  gender: 'female',
  year: 3,
} as unknown as GameState;
check('道心破碎判定为灰调', npcGray(state));
check('正常状态不灰', !npcGray({ attrs: { mood: 80 }, flags: [] } as unknown as GameState));
check('父母白发随学年加深', parentHairVariant(1) === '' && parentHairVariant(2) === 'gray1' && parentHairVariant(4) === 'gray2');
check('小林性别 + 大四变体', characterVariant('lin', 'male', 4).includes('male') && characterVariant('lin', 'male', 4).includes('year4'));
check('说话人映射到重要角色', speakerToCharacter('阿卷', state) === 'juan'
  && speakerToCharacter('图书馆的 TA', state) === 'crush_a'
  && speakerToCharacter('陌生人', state) === null);
check('候选人按场景称呼解析，不受其他线标记干扰', speakerToCharacter('社团的 TA', { ...state, flags: ['crushA_met', 'crushC_met'] } as GameState) === 'crush_b');
check('学长 / 学姐使用各自实际素材', speakerToCharacter('学长', null) === 'senior'
  && speakerToCharacter('学姐', null) === 'senior_f'
  && characterAssetId('senior', 'female') === 'senior'
  && characterAssetId('senior_f', 'male') === 'senior_f');
check('心动对象性别取小美 / 小帅选择', crushStyleGender(['crush_female']) === 'female'
  && crushStyleGender(['crush_male']) === 'male'
  && crushStyleGender([]) === null);
check('送别候选人按实际剧情标记选择', selectedCrushCharacterId(['crushA_together', 'crushC_friend']) === 'crush_c'
  && selectedCrushCharacterId(['crushB_lost']) === 'crush_b'
  && selectedCrushCharacterId(['crushA_met']) === null);
const portrait = portraitPath('crush_a', 'male', 'smile');
check('男版候选人头像路径', portrait.includes('crush_a_m-smile.png'));
check('头像表情词表为 4 种', PORTRAIT_MOODS.length === 4);

check('橘猫场景白名单', catAllowedInScene('canteen') && catAllowedInScene('subway') && !catAllowedInScene('exam_hall'));
check('橘猫好友条件', !isCatFriend(4, []) && isCatFriend(5, []) && isCatFriend(0, ['cat_friend']));
const catSeed = 20261206;
check('橘猫出现判定按场景段确定且彼此独立', catShouldAppear('0:0:canteen', catSeed) === catShouldAppear('0:0:canteen', catSeed)
  && typeof catShouldAppear('1:2:subway', catSeed) === 'boolean');

if (failures === 0) {
  console.log('\n🎉 角色 / NPC 测试全部通过');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 个测试失败`);
  process.exit(1);
}
