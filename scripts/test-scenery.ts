/** 场景确定性布局测试：npm run test:scenery */
import { readFileSync } from 'node:fs';
import {
  buildSceneLayout,
  countVisibleObjects,
  parallaxX,
  resolveSceneArt,
  sceneryRng,
  seasonFromTimeline,
  seasonalGroundFrame,
  sceneLocalDistance,
  visibleChunks,
} from '../src/core/scenery';
import { ART_PALETTE, ART_PALETTE_GROUPS, PARALLAX_FACTORS, SCENERY_CHUNK_SIZE, VISTA_PULLBACK_FACTORS, parallaxFactorsFor } from '../src/core/sceneryTypes';
import { existsSync, readFileSync } from 'node:fs';
import { decodePngAlpha } from './pixel-art';
import { parsePreviewParams } from '../src/core/preview';
import type { SceneArtConfig, SceneLayout, SceneVistaConfig } from '../src/core/sceneryTypes';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`✓ ${name}`);
  else {
    failures += 1;
    console.error(`✗ ${name}`);
  }
}

const config: SceneArtConfig = {
  id: 'test_scene',
  palette: 'campus_warm',
  skyline: { style: 'campus_low', seed: 12 },
  landmark: { key: 'landmark_library', at: 0.5 },
  buildings: [{ style: ['dorm', 'teaching'], every: [260, 380], floors: [3, 5] }],
  props: [
    { key: 'tree_ginkgo', every: [90, 160] },
    { key: 'bike_rack', at: [0.3, 0.62] },
    { key: 'bench', every: [200, 300] },
    { key: 'lamp_campus', every: 160 },
  ],
  ground: 'ground_campus_path',
  foreground: [{ key: 'fg_leaves', every: [300, 500] }],
  ambient: ['birds', 'falling_leaves'],
  lights: { windows: true, lamps: true },
};

const base = { config, length: 1000, seed: 20261205, year: 1 as const };
const a = buildSceneLayout(base);
const b = buildSceneLayout(base);
check('同输入布局深度一致', JSON.stringify(a) === JSON.stringify(b));
check('布局包含地标', a.instances.some((item) => item.kind === 'landmark' && item.asset === 'landmark_library'));
const landmark = a.instances.find((item) => item.kind === 'landmark');
check('地标 at=0.5 映射到场景中点', landmark?.x === 500);
check('建筑使用当前学年变体', a.instances.filter((item) => item.kind === 'building').every((item) => /_0|_1$/.test(item.asset)));
check('场景局部距离不受全局起点影响', sceneLocalDistance(1750, 750) === 1000 && sceneLocalDistance(500, 750) === 0);
check('秋冬初始地被正确', seasonalGroundFrame('ground_campus_path', 'winter') === 'ground_snow' && seasonalGroundFrame('ground_campus_path', 'autumn') === 'ground_leaves' && seasonalGroundFrame('ground_campus_path', 'spring') === 'ground_campus_path');
check('建筑带独立夜光帧', a.instances.filter((item) => item.kind === 'building').every((item) => item.glowFrame?.endsWith('_glow')));
{
  const year4 = buildSceneLayout({ ...base, year: 4 });
  check('每个学年只请求已分包的两个建筑变体', [1, 2, 3, 4].every((year) => {
    const layout = buildSceneLayout({ ...base, year });
    return layout.instances.filter((item) => item.kind === 'building').every((item) => item.asset.endsWith(`_${(year - 1) * 2}`) || item.asset.endsWith(`_${(year - 1) * 2 + 1}`));
  }) && year4.instances.length > 0);
}
check('路灯带独立光晕帧', a.instances.filter((item) => item.asset.startsWith('lamp_')).every((item) => item.glowFrame?.endsWith('_glow')));
check('固定间隔与区间都能展开', a.instances.filter((item) => item.asset === 'lamp_campus').length >= 4 && a.instances.filter((item) => item.asset === 'tree_ginkgo').length >= 4);
{
  const twoStyles = buildSceneLayout({ ...base, config: { ...config, buildings: [{ style: ['dorm', 'teaching'], every: [180, 220] }] }, length: 4000 });
  const assets = twoStyles.instances.filter((item) => item.kind === 'building').map((item) => item.asset);
  check('双风格建筑袋枚举 4 个实际资产且首轮不重复', new Set(assets).size >= 3 && assets.slice(0, 4).length === 4 && new Set(assets.slice(0, 4)).size === 4);
}
check('at 数组生成两个锚点', a.instances.filter((item) => item.asset === 'bike_rack').length === 2);
check('实例 id 稳定且唯一', new Set(a.instances.map((item) => item.id)).size === a.instances.length);
check('chunk 按 640 计算', a.instances.every((item) => item.chunk === Math.floor(item.x / SCENERY_CHUNK_SIZE)));

const differentSeed = buildSceneLayout({ ...base, seed: 42 });
check('不同种子的布局有差异', JSON.stringify(a.instances.map((i) => [i.x, i.variant])) !== JSON.stringify(differentSeed.instances.map((i) => [i.x, i.variant])));
const otherScene = buildSceneLayout({ ...base, config: { ...config, id: 'other_scene' } });
check('不同场景使用独立随机序列', sceneryRng('a', 1).next() !== sceneryRng('b', 1).next());
check('不同场景 id 进入稳定 id', otherScene.instances.every((item) => item.id.startsWith('other_scene:')));

const winter = buildSceneLayout({ ...base, season: 'winter' });
check('冬季树木解析到枯枝 / 雪季帧', winter.instances.filter((item) => item.asset === 'tree_ginkgo').every((item) => item.frame === 'tree_ginkgo.winter' && item.season === 'winter'));
const night = buildSceneLayout({ ...base, time: 'night', weather: 'snow' });
check('夜晚与雪天写入布局状态', night.time === 'night' && night.weather === 'snow');
check('季节映射兼容 fall 与缺省', seasonFromTimeline('fall') === 'autumn' && seasonFromTimeline(undefined) === 'summer');

const visible = visibleChunks(a, 640, 640, 640);
check('可见块范围随距离推进', visible.min <= 1 && visible.max >= 3);
check('可见实例均落在查询块内', visible.instances.every((item) => item.chunk >= visible.min && item.chunk <= visible.max));
const before = visibleChunks(a, 0, 640, 0);
const after = visibleChunks(a, 12000, 640, 0);
check('离开的块不再出现在后续查询', before.max < after.min && !before.instances.some((item) => after.instances.some((next) => next.id === item.id)));
check('同块重复查询的实例 id 稳定', JSON.stringify(visibleChunks(a, 640).instances.map((i) => i.id)) === JSON.stringify(visibleChunks(a, 640).instances.map((i) => i.id)));
{
  const skyline = a.instances.filter((item) => item.layer === 'skyline');
  const query = visibleChunks(a, 0, 640, 0);
  const leftNeeded = skyline.filter((item) => parallaxX('skyline', item.x, 0) > -320 && parallaxX('skyline', item.x, 0) < 0);
  check('左侧屏幕的天际线实例已进入候选块', leftNeeded.length > 0 && leftNeeded.every((item) => query.instances.some((candidate) => candidate.id === item.id)));
}
check('视口对象数为有限值且受范围约束', countVisibleObjects(a, 300) >= 0 && countVisibleObjects(a, 300) <= a.instances.length);
check('L4 与角色同速、L5 系数为 1.25', PARALLAX_FACTORS.ground === 1 && PARALLAX_FACTORS.foreground === 1.25 && parallaxX('ground', 500, 100) === 592);
check('视差公式让物件在 distance≈worldX 经过角色', parallaxX('buildings', 900, 900) === 192 && parallaxX('skyline', 900, 900) === 192);
{
  const base = parallaxFactorsFor(0);
  const pulled = parallaxFactorsFor(1);
  const half = parallaxFactorsFor(0.5);
  check('拉远系数在 mix=0 时等于基础系数', base.skyline === PARALLAX_FACTORS.skyline && base.buildings === PARALLAX_FACTORS.buildings);
  check('拉远后远景更慢、地面与天空不变', pulled.skyline === VISTA_PULLBACK_FACTORS.skyline && pulled.skyline < base.skyline && pulled.buildings < base.buildings && pulled.props < base.props && pulled.ground === 1 && pulled.sky === base.sky);
  check('拉远系数随 mix 单调插值', half.skyline < base.skyline && half.skyline > pulled.skyline && parallaxFactorsFor(2).skyline === pulled.skyline);
  const pulledVisible = visibleChunks(a, 640, 640, 640, pulled);
  check('拉远后块查询范围按新系数扩展', pulledVisible.min <= visibleChunks(a, 640, 640, 640).min && pulledVisible.instances.length >= visibleChunks(a, 640, 640, 640).instances.length);
  check('拉远后视口对象数仍在预算内', countVisibleObjects(a, 300, 640, pulled) <= a.instances.length);
}
{
  const linked = buildSceneLayout({ ...base, transitionLength: 520, lookahead: { landmark: { key: 'landmark_canteen', at: 0.5 } } });
  check('walk 过渡带包含 3 个末端过渡物件', linked.instances.filter((item) => item.kind === 'transition').length === 3 && linked.instances.filter((item) => item.kind === 'transition').every((item) => item.x >= 480));
  check('下一景地标预告进入布局且 id 稳定', linked.instances.some((item) => item.id.includes('next_landmark') && item.asset === 'landmark_canteen'));
}

const source = readFileSync(new URL('../src/core/scenery.ts', import.meta.url), 'utf8');
check('core 布局不依赖 Phaser / DOM / Node', !/from 'phaser'|from 'node:|document\.|window\./.test(source));
check('D-40 色板 ≤40 且七个用途组齐全', ART_PALETTE.length <= 40 && new Set(ART_PALETTE).size === ART_PALETTE.length && Object.keys(ART_PALETTE_GROUPS).length === 7);
const biblePath = new URL('../docs/art/bible-good-bad.png', import.meta.url);
check('美术好坏对照图存在且非空', existsSync(biblePath) && decodePngAlpha(readFileSync(biblePath)).nonTransparent > 1000);

{
  const manifest = JSON.parse(
    readFileSync(new URL('../public/assets/scenery/manifest.json', import.meta.url), 'utf8'),
  ) as {
    frames: Record<string, { w: number; h: number; atlas: string }>;
    animations?: Record<string, { frames: string[]; fps: number }>;
  };
  const animations = manifest.animations ?? {};
  const keys = Object.keys(animations);
  check('图集提供会动环境元素的动画帧', keys.length >= 5);
  check(
    '动画帧都存在且尺寸一致',
    keys.every((key) => {
      const animation = animations[key];
      const sizes = new Set(animation.frames.map((frame) => `${manifest.frames[frame]?.w}x${manifest.frames[frame]?.h}`));
      return animation.frames.length >= 2
        && animation.fps > 0
        && sizes.size === 1
        && !animation.frames.some((frame) => !manifest.frames[frame]);
    }),
  );
}

{
  const art = JSON.parse(readFileSync(new URL('../src/data/sceneArt.json', import.meta.url), 'utf8')) as {
    scenes: Record<string, SceneArtConfig>;
    vistas?: Record<string, unknown>;
  };
  const campus = ['school_gate', 'dorm', 'playground', 'teaching_building', 'library', 'canteen'];
  const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
  check(
    '6 个校园场景都有互不相同的四季版本',
    campus.every((id) => {
      const config = art.scenes[id];
      if (!config?.seasonal) return false;
      const results = new Set(seasons.map((season) => JSON.stringify(resolveSceneArt(config, { season }))));
      return seasons.every((season) => Boolean(config.seasonal?.[season])) && results.size === seasons.length;
    }),
  );
  check(
    '四季版本的天空色调都在 D-40 内',
    campus.every((id) => seasons.every((season) => {
      const tint = art.scenes[id]?.seasonal?.[season]?.skyTint;
      return !tint || ART_PALETTE.includes(tint.toUpperCase());
    })),
  );
  check('sceneArt 提供 6 个名场面美术变体', Object.keys(art.vistas ?? {}).length === 6);
  const vistaConfigs = (art.vistas ?? {}) as Record<string, SceneVistaConfig>;
  const trainHome = resolveSceneArt(art.scenes.train_station, { vista: 'train_home', vistas: vistaConfigs });
  check('回家的火车名场面使用车窗取景', trainHome.frame === 'train_window');
  const rainyStreet = resolveSceneArt(art.scenes.shopping_street, { vista: 'rainy_neon_street', vistas: vistaConfigs });
  check('雨夜商业街名场面带雨与积水倒影', rainyStreet.reflection === true && rainyStreet.weather === 'rain');

  const ids = Object.keys(art.scenes);
  const landmarkSet = new Set(ids.map((id) => art.scenes[id].landmark.key));
  check('24 个场景各自绑定唯一地标', ids.length === 24 && landmarkSet.size === 24);
  check(
    '每个场景至少 6 种小物件',
    ids.every((id) => new Set(art.scenes[id].props.map((prop) => prop.key)).size >= 6),
  );
  check(
    '每个场景至少 2 种建筑风格',
    ids.every((id) => new Set(
      art.scenes[id].buildings.flatMap((building) => (Array.isArray(building.style) ? building.style : [building.style])),
    ).size >= 2),
  );
  const groundManifest = JSON.parse(
    readFileSync(new URL('../public/assets/scenery/manifest.json', import.meta.url), 'utf8'),
  ) as { frames: Record<string, unknown> };
  check(
    '每个场景每个季节都有地面贴图',
    ids.every((id) => seasons.every((season) => {
      const resolved = resolveSceneArt(art.scenes[id], { season });
      const layout = buildSceneLayout({ config: resolved, length: 1000, seed: 20261205, year: 1, season });
      const frames = [
        layout.ground.bands.back.frame,
        layout.ground.bands.walk.frame,
        layout.ground.bands.front.frame,
        ...(layout.ground.overlay ? [layout.ground.overlay.frame] : []),
      ];
      return frames.every((frame) => Boolean(groundManifest.frames[frame]));
    })),
  );
}

const roundTrip: SceneLayout = JSON.parse(JSON.stringify(a)) as SceneLayout;
check('布局可序列化且可从 JSON 恢复', roundTrip.instances.length === a.instances.length && roundTrip.ground.frame === 'ground_campus_path');

{
  const vistas = {
    demo: {
      base: 'test_scene',
      palette: 'city_cool',
      ambient: ['petals'],
      variants: [{ when: { flag: 'heartbroken' }, override: { ambient: ['steam'] } }],
    },
    other: { base: 'another_scene', ambient: ['fireworks'] },
  };
  const merged = resolveSceneArt(config, { vista: 'demo', vistas });
  check('名场面覆盖合并且保留场景 id', merged.id === 'test_scene' && merged.palette === 'city_cool' && merged.ambient[0] === 'petals');
  const grey = resolveSceneArt(config, {
    vista: 'demo',
    vistas,
    state: { flags: ['heartbroken'] } as never,
  });
  check('名场面条件变体在标记命中时生效', grey.ambient[0] === 'steam' && grey.id === 'test_scene');
  const mismatched = resolveSceneArt(config, { vista: 'other', vistas });
  check('base 不匹配时沿用基础场景配置', mismatched.ambient[0] === 'birds' && mismatched.palette === 'campus_warm');
  const seasonal = resolveSceneArt(
    { ...config, seasonal: { winter: { ambient: ['snow_flakes'], ground: 'ground_snow', skyTint: '#8FA3B8' } } },
    { season: 'winter' },
  );
  check('季节覆盖合并', seasonal.ambient[0] === 'snow_flakes' && seasonal.ground === 'ground_snow' && seasonal.skyTint === '#8FA3B8');
  const vistaLayout = buildSceneLayout({ ...base, config: merged, vista: 'demo' });
  check('名场面 id 写入布局', vistaLayout.vista === 'demo' && vistaLayout.instances.length > 0);
}

{
  const ids = ['dorm', 'library', 'canteen'];
  const parsed = parsePreviewParams('?preview=library&time=night&season=winter&weather=snow', ids);
  check('预览 URL 参数全部解析', parsed.sceneId === 'library' && parsed.time === 'night' && parsed.season === 'winter' && parsed.weather === 'snow' && parsed.invalid.length === 0);
  const fallback = parsePreviewParams('?preview=missing&time=noon&weather=storm', ids, { time: 'dusk', season: 'spring' });
  check('未知场景 / 时间 / 天气回退并记录', fallback.sceneId === 'dorm' && fallback.time === 'dusk' && fallback.weather === 'clear' && fallback.invalid.length === 3);
  const defaults = parsePreviewParams('', ids);
  check('无参数使用宿舍与默认值', defaults.sceneId === 'dorm' && defaults.time === 'day' && defaults.season === 'autumn');
}

if (failures > 0) {
  console.error(`\n${failures} 项场景布局测试失败`);
  process.exit(1);
}
console.log('\n🎉 场景确定性布局测试全部通过');
