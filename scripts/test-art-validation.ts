/** 场景美术 validate 规则负例：npm run test:art-validation */
import { loadArtValidationData, validateScenery } from './validate-scenery';

let failures = 0;
function check(name: string, condition: boolean): void {
  if (condition) console.log(`✓ ${name}`);
  else {
    failures += 1;
    console.error(`✗ ${name}`);
  }
}

const original = loadArtValidationData();
const artReady = original.manifest !== null;
check('正式场景美术数据通过校验（manifest 生成后）', !artReady || validateScenery(original).length === 0);
if (!artReady) console.log('  · manifest 尚未生成，正式资源校验待素材任务完成后执行');

const clone = (): typeof original => JSON.parse(JSON.stringify(original)) as typeof original;

{
  const input = clone();
  const config = input.art.scenes.dorm;
  config.landmark.key = 'missing_landmark';
  const errors = validateScenery(input);
  check('未知地标 / 贴图 key 报错', errors.some((error) => error.includes('missing_landmark')));
}
{
  const input = clone();
  input.art.scenes.library.landmark.key = '';
  const errors = validateScenery(input);
  check('缺少地标报错', errors.some((error) => error.includes('缺少地标')));
}
{
  const input = clone();
  input.art.scenes.canteen.props = [{ key: 'bench' }];
  const errors = validateScenery(input);
  check('道具少于 3 种报错', errors.some((error) => error.includes('至少需要 3 种小物件')));
}
{
  const input = clone();
  input.timeline.segments[0].scenes[2].link = 'teleport';
  const errors = validateScenery(input);
  check('非法 link 报错', errors.some((error) => error.includes('link 非法')));
}
{
  const input = clone();
  input.timeline.segments[0].scenes[2].transitionLength = 100;
  const errors = validateScenery(input);
  check('过渡带超出 300～600px 报错', errors.some((error) => error.includes('transitionLength')));
}
{
  const input = clone();
  input.art.scenes.dorm.props[0].at = 2;
  const errors = validateScenery(input);
  check('at 超出 0～1 报错', errors.some((error) => error.includes('at 必须在 0～1')));
}
{
  const input = clone();
  delete input.art.scenes.dorm;
  const errors = validateScenery(input);
  check('场景配置缺失报错', errors.some((error) => error.includes('缺少场景配置：dorm')));
}
{
  const input = clone();
  input.manifest = null;
  const errors = validateScenery(input);
  check('manifest 缺失时明确报错且不崩溃', errors.some((error) => error.includes('缺少 scenery manifest')));
}
{
  const input = clone();
  const entry = input.timeline.segments[0].scenes.find((scene) => scene.vista === 'ginkgo_avenue');
  if (entry) entry.fixed = [{ at: 100, event: 'report_arrival' }];
  const errors = validateScenery(input);
  check('名场面条目带固定事件报错', errors.some((error) => error.includes('不能有固定事件')));
}
{
  const input = clone();
  if (input.art.vistas) delete input.art.vistas.ginkgo_avenue;
  const errors = validateScenery(input);
  check('名场面缺少美术配置报错', errors.some((error) => error.includes('缺少配置')));
}
{
  const input = clone();
  const entry = input.timeline.segments[0].scenes.find((scene) => scene.vista === 'ginkgo_avenue');
  if (entry) entry.speed = 1;
  const errors = validateScenery(input);
  check('名场面速度不是 0.8 报错', errors.some((error) => error.includes('speed 必须为')));
}
{
  const input = clone();
  const entry = input.timeline.segments[0].scenes.find((scene) => scene.vista === 'ginkgo_avenue');
  if (entry) entry.length = 200;
  const errors = validateScenery(input);
  check('名场面时长不足 8 秒报错', errors.some((error) => error.includes('必须在 8～15 秒')));
}
{
  const input = clone();
  input.art.scenes.dorm.ambient = ['city'];
  const errors = validateScenery(input);
  check('非法 ambient 报错', errors.some((error) => error.includes('ambient 非法')));
}
{
  const input = clone();
  input.art.scenes.dorm.props = input.art.scenes.dorm.props.filter((prop) => prop.key !== 'laundry');
  const errors = validateScenery(input);
  check('场景缺少会动元素报错', errors.some((error) => error.includes('没有任何会动的环境元素')));
}
{
  const input = clone();
  if (input.manifest?.animations?.flag) input.manifest.animations.flag.frames = ['flag_f0', 'missing_frame'];
  const errors = validateScenery(input);
  check('动画帧缺失报错', errors.some((error) => error.includes('的帧不存在')));
}
{
  const input = clone();
  if (input.art.scenes.dorm.seasonal) delete input.art.scenes.dorm.seasonal.winter;
  const errors = validateScenery(input);
  check('校园场景缺少季节版本报错', errors.some((error) => error.includes('缺少 winter 季节版本')));
}
{
  const input = clone();
  input.art.scenes.library.landmark.key = input.art.scenes.dorm.landmark.key;
  const errors = validateScenery(input);
  check('地标 key 重复报错', errors.some((error) => error.includes('地标 key 与其他场景重复')));
}
{
  const input = clone();
  input.art.scenes.dorm.props = input.art.scenes.dorm.props.slice(0, 4);
  const errors = validateScenery(input);
  check('小物件少于 6 种报错', errors.some((error) => error.includes('至少需要 6 种小物件')));
}
{
  const input = clone();
  input.timeline.segments[0].scenes[0].link = 'walk';
  const errors = validateScenery(input);
  check('学期首场景用 walk 报错', errors.some((error) => error.includes('学期首场景，不能用 walk')));
}
{
  const input = clone();
  input.timeline.segments[0].scenes[1].link = 'timeskip';
  const errors = validateScenery(input);
  check('非首场景用 timeskip 报错', errors.some((error) => error.includes('timeskip 只能出现在学期首场景')));
}
{
  const input = clone();
  input.art.scenes.library.time = 'day';
  const errors = validateScenery(input);
  check('学期时段起伏被破坏时报错', errors.some((error) => error.includes('默认时段必须为 night')));
}

{
  const input = clone();
  input.art.scenes.dorm.npc!.density = 1.5;
  const errors = validateScenery(input);
  check('NPC 密度越界报错', errors.some((error) => error.includes('npc.density')));
}
{
  const input = clone();
  input.art.scenes.dorm.npc!.behaviors = ['teleport'];
  const errors = validateScenery(input);
  check('非法 NPC 行为报错', errors.some((error) => error.includes('npc 行为非法')));
}
{
  const input = clone();
  input.art.scenes.dorm.npc!.fixed = [{ id: 'unknown_npc' as never, at: 0.5, behavior: 'queue' }];
  const errors = validateScenery(input);
  check('非法固定 NPC 报错', errors.some((error) => error.includes('固定 NPC 非法')));
}
{
  const input = clone();
  for (const scene of Object.values(input.art.scenes)) scene.npc!.fixed = [];
  const errors = validateScenery(input);
  check('缺少 9 类专属 NPC 报错', errors.some((error) => error.includes('缺少场景专属 NPC')));
}
{
  const input = clone();
  const librarian = input.art.scenes.library.npc!.fixed!.splice(0, 1)[0];
  input.art.scenes.dorm.npc!.fixed!.push(librarian);
  const errors = validateScenery(input);
  check('专属 NPC 放错场景报错', errors.some((error) => error.includes('应位于 library')));
}
{
  const input = clone();
  input.art.scenes.playground.npc!.behaviors = input.art.scenes.playground.npc!.behaviors.filter((b) => b !== 'run');
  const errors = validateScenery(input);
  check('操场缺少跑步行为报错', errors.some((error) => error.includes('缺少标志性 NPC 行为：run')));
}

if (failures > 0) {
  console.error(`\n${failures} 项美术校验负例失败`);
  process.exit(1);
}
console.log('\n🎉 场景美术校验负例全部通过');
