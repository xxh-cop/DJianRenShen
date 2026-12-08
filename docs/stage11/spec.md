# 阶段 11 规格：场景背景、四季、特效与过场

## 1. 目标

把占位色块换成正式的可视世界：

- 6 层视差背景（L0 天空 / L1 远景 / L2 中景 / L3 近景 / L4 地面 / L5 前景），系数依次为 0.05 / 0.2 / 0.5 / 0.8 / 1.0 / 1.3。
- 6 个 P0 场景（火车站、宿舍、教学楼、食堂、图书馆、商业街）有独立中景与近景；其余 18 个场景也必须有正式背景，不再出现纯色块。
- 四季：秋（暖黄 + 落叶）、冬（冷蓝 + 雪）、春（粉绿 + 花瓣）、夏（明亮 + 偶发雷雨）。
- 道心破碎特效：灰度、主角头顶下雨、走路变慢、路人气泡换成 emo 台词；恢复事件后逐渐恢复。
- 正式过场：场景路牌淡入淡出、寒暑假火车过场、学期开始日历翻页。
- 性能：图层纹理按场景打包成图集并缓存，切场景前预生成下一场景图集，粒子数量设上限。

不做：音乐音效（阶段 20）、小游戏、新剧情。

## 2. 现状与依据

- [RoadScene.ts](file:///b:/work/DJianRenShen/work/src/scenes/RoadScene.ts) 目前只有 3 个 `TileSprite`：`road-sky`（0.05）、`road-distant`（0.3）、`road-ground`（1.0），纹理由 `createPlaceholderTextures()` 运行时绘制纯色块。
- [config.ts](file:///b:/work/DJianRenShen/work/src/config.ts) 的 `PARALLAX` 只有 `sky / distant / ground`。
- [scenes.json](file:///b:/work/DJianRenShen/work/src/data/scenes.json) 已有 24 个场景 id、中文名与主色调 `color`。
- [timeline.json](file:///b:/work/DJianRenShen/work/src/data/timeline.json) 每个学期片段已有 `season`（autumn / winter / spring / summer）。
- [Transition.ts](file:///b:/work/DJianRenShen/work/src/game/Transition.ts) 已有 `semester / scene / train` 三种转场与跳过逻辑，但画面较简陋、结束是硬切。
- 道心破碎由 `crush.json` 设置：`flag: ["crushA_lost", "heartbroken"]`、`fx: "heartbreak"`；恢复事件 `crush_recover_bbq` 选择「去吃」后设置 `flag: ["recovered"]`、称号「破而后立」。core 的 `apply()` 不保存 `fx`，所以画面层要在选择后的 `Change` 与 `state.flags` 上判断。
- 主角外观已支持 `gray` 与 `speedMul`；[appearance.json](file:///b:/work/DJianRenShen/work/src/data/appearance.json) 在心态 <30 时减速 0.75。

## 3. 关键决策

### D1 素材：程序化原创，不引入第三方

不使用 itch.io 素材。原因：当前仓库无网络素材下载与授权核验流程，且 AI 生成像素图网格与调色板不可控（任务文档也提示只适合远景）。

做法：在浏览器运行时用 Canvas 2D 程序化绘制，按场景打包为 Phaser Canvas 图集。全部为原创，写入 `credits.md`。这与阶段 07 主角「脚本程序化绘制」的记录方式一致。

### D2 全局色调：CSS filter + 图层 tint + 粒子

已核实 Phaser 3.90 的 `Camera` / `BaseCamera` 没有 `postFX`（FX 只挂在 GameObject 上）。若给 6 层背景 + 主角 5 层逐个加 `postFX.addColorMatrix()`，每个对象都会多一次 framebuffer 渲染，与「中低端手机流畅」冲突。

因此：

- 四季整体色调与道心破碎灰度使用画布元素的 CSS `filter`（一次 GPU 合成，Canvas / WebGL 两种渲染器都生效，且不影响 HTML 界面层）。
- L0 天空、L1 远景用 `setTint` 做场景/季节色差。
- 粒子承担季节的「动」的部分。

如果评审坚持必须用 Phaser ColorMatrix，可改成逐层 `postFX`，但需接受低端机性能风险；本规格默认采用 CSS filter。

### D3 前景层不遮挡角色

L5 前景系数 1.3，深度设为 4（地面 -16、L3 -17，角色 5，事件标记 6），只画底部灌木、栏杆、草丛剪影，避免盖住脚。

### D4 道心破碎判定

`isHeartbroken(flags) = flags.includes('heartbroken') && !flags.includes('recovered')`。恢复事件只加 `recovered` 不清 `heartbroken`，所以必须看两个标记。

### D5 粒子上限

统一 `PARTICLE_MAX = 48`（每个发射器），同时存在的发射器不超过 2 个。季节粒子与心碎雨共用上限策略。

## 4. 文件与实现

### 4.1 `src/config.ts`

把视差常量扩展为 6 层，保留旧键名兼容读取：

```ts
export const PARALLAX = {
  sky: 0.05, // L0
  far: 0.2, // L1
  mid: 0.5, // L2
  near: 0.8, // L3
  ground: 1.0, // L4
  front: 1.3, // L5
} as const;
```

`distant` 旧键删除（仅 RoadScene 使用，一并改）。

### 4.2 新增 `src/game/bgRecipes.ts`（纯数据，可在 Node 测试）

- `type Season = 'autumn' | 'winter' | 'spring' | 'summer' | string`
- `interface SceneRecipe { id: ScenePainter; palette: {...}; }`
- `SCENE_RECIPES: Record<string, SceneRecipe>` 覆盖 `scenes.json` 全部 24 个场景。
- 画笔类型 `ScenePainter`：`station | dorm | teaching | canteen | library | street | gate | playground | hometown | office | fair | auditorium | subway | store | arena | comic | rental | study | summer | landmark | generic`。
- P0 六个场景必须使用六个不同画笔：`train_station→station`、`dorm→dorm`、`teaching_building→teaching`、`canteen→canteen`、`library→library`、`shopping_street→street`。
- 其余场景示例：`school_gate→gate`、`playground→playground`、`hometown→hometown`、`office/interview_building→office`、`job_fair→fair`、`auditorium→auditorium`、`subway→subway`、`convenience_store→store`、`competition_arena→arena`、`comic_con→comic`、`rental→rental`、`study_room→study`、`summer_choice→summer`、`landmark→landmark`、`major_building/club_center/exam_hall→generic`（配不同 palette）。
- 导出 `recipeFor(sceneId): SceneRecipe`（未知 id 回退 generic）。
- 导出季节滤镜：

```ts
export const SEASON_FILTER: Record<'autumn'|'winter'|'spring'|'summer', string> = {
  autumn: 'sepia(0.28) saturate(1.12) hue-rotate(-8deg) brightness(1.02)',
  winter: 'saturate(0.82) hue-rotate(12deg) brightness(1.02)',
  spring: 'saturate(1.16) hue-rotate(-5deg) brightness(1.04)',
  summer: 'saturate(1.2) brightness(1.06)',
};
```

- 导出 `isHeartbroken(flags: string[]): boolean`、`PARTICLE_MAX = 48`。
- 本文件不得 import Phaser / DOM。

### 4.3 新增 `src/game/backgrounds.ts`（Canvas 绘制 + 图集）

- `ensureSharedTextures(scene: Phaser.Scene): void`
  - 图集 key `bg-shared`，尺寸 768×200。
  - 帧：`sky`（320×360，另存独立画布？Phaser 图集帧不能超出画布，所以改为 384×360 的 `bg-shared`）、`far`（512×150）。
  - 实际尺寸：`bg-shared` 画布 768×360，`sky` 帧 (0,0,320,360)，`far` 帧 (320,0,512,150)。
  - 天空：竖向渐变 + 2～3 组像素云；远景：两层山脊 + 小房子剪影。
- `ensureSceneTextures(scene: Phaser.Scene, sceneId: string): void`
  - 图集 key `bg-atlas-<sceneId>`，画布 640×360。
  - 帧：`mid`（0,0,640,170）、`near`（0,170,640,140）、`ground`（0,310,640,90）、`front`（0,310,640,50）。
  - 注意 near 与 ground 有 30px 重叠、front 与 ground 同底，绘制时按图层各自透明处理。
  - 绘制函数按 `recipeFor(sceneId).id` 分派，使用统一画笔：
    - `paintSky/paintFar`（共享）
    - `paintBuildings(ctx, palette, variant)`：楼体、窗、屋顶、雨棚、招牌
    - `paintProps(ctx, palette, variant)`：树、路灯、围栏、长椅、自行车、行李、桌椅
    - `paintGround(ctx, palette, variant)`：地砖 / 沥青 / 草地 / 盲道 / 黄线
    - `paintFront(ctx, palette)`：底部灌木与栏杆剪影
  - 使用 D-24 调色板扩展色，所有颜色为有限 24～32 色，保证像素统一。
  - 纹理生成后 `texture.add(frameName, 0, x, y, w, h)` 注册帧。
  - 已存在则直接返回（同一场景来回走不重复生成）。
- P0 场景画面要点（定性，具体像素由画笔实现）：
  - 火车站：站房 + 雨棚 + 时钟；近景立柱、长椅、行李；地面站台砖 + 黄色安全线。
  - 宿舍楼：6 层阳台与晾衣；近景自行车、公告栏、树；地面草地与铺装。
  - 教学楼：长条教学楼 + 钟楼 + 连廊；近景树、车棚、台阶；地面方砖。
  - 食堂：食堂大厅 + 雨棚 + 菜单牌 + 蒸汽；近景遮阳伞餐桌；地面红砖。
  - 图书馆：柱廊 + 大窗；近景绿篱、路灯、长椅；地面石板。
  - 商业街：连排店铺 + 彩色招牌；近景路灯、垃圾桶、电动车；地面沥青 + 斑马线。
- 其他场景用对应画笔 + palette 变体，保证至少有一栋主建筑/主结构、一组近景道具、一套地面纹理。

### 4.4 新增 `src/game/Parallax.ts`

```ts
export class Parallax {
  constructor(scene: Phaser.Scene);
  preload(sceneId: string): void; // 生成并缓存该场景图集
  show(sceneId: string, season: Season): void; // 设置帧、tint、可见
  update(distance: number): void; // 6 层 tilePositionX
  destroy(): void;
}
```

- 6 个 `TileSprite` 的位置/尺寸/系数/深度：

| 层 | 纹理帧 | x, y | 宽×高 | 系数 | 深度 |
| --- | --- | --- | --- | --- | --- |
| L0 | `bg-shared:sky` | 0, 0 | 640×360 | 0.05 | -20 |
| L1 | `bg-shared:far` | 0, 120 | 640×150 | 0.2 | -19 |
| L2 | `bg-atlas-<id>:mid` | 0, 100 | 640×170 | 0.5 | -18 |
| L3 | `bg-atlas-<id>:near` | 0, 170 | 640×140 | 0.8 | -17 |
| L4 | `bg-atlas-<id>:ground` | 0, 270 | 640×90 | 1.0 | -16 |
| L5 | `bg-atlas-<id>:front` | 0, 310 | 640×50 | 1.3 | 4 |

- `show` 时对 L0 设置季节浅色 tint（autumn `0xffe8c0`、winter `0xdce9ff`、spring `0xffe6f0`、summer `0xfff6d8`），L1 使用场景 `color` 与白色 55:45 混合后的 tint，L2～L5 使用原画颜色（`clearTint`）。
- 每帧 `tilePositionX = Math.round(distance * factor)`；y 不变。
- `destroy` 只销毁对象，不删除纹理缓存（跨场景复用）。

### 4.5 新增 `src/game/Fx.ts`

```ts
export class Fx {
  constructor(scene: Phaser.Scene, player: Phaser.GameObjects.Container);
  setSeason(season: Season): void;
  setHeartbreak(on: boolean): void;
  get speedMul(): number;
  update(delta: number): void;
  destroy(): void;
}
```

- 粒子图集：`fx-particles` 画布 32×8，帧 `leaf`(8×8) / `snow`(8×8) / `petal`(8×8) / `rain`(2×8)。
- 季节粒子（单个发射器复用，`maxParticles: PARTICLE_MAX`）：
  - autumn：落叶，横向摆动、缓慢下落，暖黄色。
  - winter：雪，慢速下落，轻微横漂。
  - spring：花瓣，旋转下落，粉白色。
  - summer：无常态粒子；每 18～32 秒随机触发一次 4 秒雷雨（小雨 + 全屏白色闪一下 + 变暗），用 `scene.time` 计时，纯视觉。
- 心碎雨：第二个发射器，跟随主角 `player.x`，从 y≈60 落到地面，`maxParticles: PARTICLE_MAX`，仅在 `heartbroken` 时启用。
- 路人气泡：
  - 生成一张 10×26 的路人剪影纹理 `fx-passerby`，每隔 8～14 秒从左或右穿过画面底部（背景速度，不受 distance 影响）。
  - 气泡文本跟随路人，普通台词池：「今天食堂有糖醋排骨」「图书馆还有座」「下课去打球吗」。
  - 心碎时改为 emo 池：「算了」「都差不多」「雨好像不会停」，且出现更频繁（5～8 秒）。
  - 用 3 个复用的 `Container`（剪影 + 文本框），避免频繁创建对象。
- 全局滤镜：

```ts
// 组合后的 canvas filter
canvas.style.filter = `${seasonFilter}${heartbreak ? ' grayscale(1) brightness(0.88)' : ''}`;
canvas.style.transition = 'filter 1.6s ease';
```

- `setHeartbreak`：切换灰度、心碎雨、`speedMul`（1 → 0.68）；恢复时 1.6 秒渐变回去，雨停、气泡换回普通池。
- `speedMul` 由 RoadScene 乘到行走速度上。
- `destroy` 停止发射器、移除计时器、清空 `canvas.style.filter` 与 `transition`。

### 4.6 `src/game/Transition.ts` 升级

- API 不变：`play(kind, label, onDone)` / `skip()` / `isActive`。
- 时长：`scene 900`、`semester 1600`、`train 2600`。
- `scene`：路牌 + 半透明黑遮罩，220ms 淡入，停留后在结束前 220ms 淡出（整体 `Container` alpha 补间），不再硬切。
- `semester`：日历翻页动画——旧页从左边缘为轴 `scaleX 1→0`，新页 `scaleX 0→1`，标题与「新学期开始」淡入；背景保持深色。
- `train`：画一列像素火车（车头 + 3 节车厢、车窗、车轮、铁轨），从 x=-460 驶到 x=700，约 1.8 秒；同时大字显示「寒假 · 回家」或「暑假 · 回家」，下方小字学年。结束前整体淡出。
- 跳过：任意时刻点击 / 空格立即 `finish()`，销毁所有补间和计时器。

### 4.7 `RoadScene.ts` 接入

- 删除 `createPlaceholderTextures()` 与 `SKY_TEXTURE / DISTANT_TEXTURE / GROUND_TEXTURE`、`sky / distant / ground` 字段。
- `create()`：
  - `this.parallax = new Parallax(this)`；`this.parallax.preload('train_station')` 等实际首个场景。
  - `this.fx = new Fx(this, this.player.container)`。
- `enterScene()`：
  - `this.parallax.show(scene.scene, segment.season)`。
  - `this.fx.setSeason(segment.season)`。
  - `this.fx.setHeartbreak(isHeartbroken(this.state.flags))`。
  - 计算 `nextSceneRef(...)`，对下一场景调用 `this.parallax.preload(nextSceneId)`。
- `update()`：
  - `baseSpeed = WALK_SPEED * yearMul * appearance.speedMul * this.fx.speedMul`。
  - `this.parallax.update(this.distance)`。
  - `this.fx.update(delta)`。
- `handleChoice()`：
  - `apply()` 后，如果 `changes` 里出现 `{ key: 'fx', value: 'heartbreak' }` 或 flags 含 `heartbroken`，立即 `this.fx.setHeartbreak(true)`。
  - 如果 flags 出现 `recovered`，`this.fx.setHeartbreak(false)`（渐变恢复）。
  - 已有 `refreshAppearance()` 保留。
- `playSceneTransition()`：
  - `winter → '寒假 · 回家'`，`summer → '暑假 · 回家'`，副标题用学年。
  - `semester → '大一 · 上'` 这类标签保持不变。
- 事件标记：从 22×40 色块改为「细杆 + 小旗」的像素路标，仍保留固定橙色 / 随机蓝色，深度 6。
- `cleanup()`：`this.fx.destroy()`、`this.parallax.destroy()`。

### 4.8 文档

- `docs/credits.md`：新增背景图集、粒子图集、路人的来源行——「本项目原创，`src/game/backgrounds.ts` / `Fx.ts` 运行时程序化绘制」；删除或更新旧的「背景 / 地面 / 云朵占位图」行；注明未使用 itch.io 与 AI 图片。
- `docs/design.md`：补充 6 层视差表、四季滤镜与粒子表、道心破碎表现。
- `docs/devlog.md`：新增「阶段 11」条目，记录决策 D2（相机无 postFX）与验证结果。

### 4.9 测试

- 新增 `scripts/test-fx.ts`（Node，纯逻辑）：
  - 24 个场景都有 recipe，6 个 P0 的画笔互不相同。
  - `PARALLAX` 六层数值正确。
  - 四季滤镜字符串互不相同。
  - `isHeartbroken`：仅 `heartbroken` 为 true；同时有 `recovered` 为 false；都没有为 false。
  - `PARTICLE_MAX <= 60`。
- `package.json` 的 `test` 链增加 `test:fx`。

## 5. 验收与验证步骤

1. `npm run test`：原 6 组 + 新增 `test:fx` 全部通过。
2. `npm run validate`：0 错误。
3. `npm run build`：TypeScript 与 Vite 构建通过。
4. 开发环境浏览器：
   - 从标题进入新游戏，控制台无报错。
   - 依次查看火车站、校门、宿舍、教学楼、食堂、图书馆、商业街背景，确认 6 层滚动速度不同、无接缝闪烁。
   - 用调试键（Z 心态、B 学年、N 下一场景）检查四季切换、心碎（心态降到 <10 或临时置标记）与恢复。
   - 转场时确认路牌淡入淡出、火车与「寒假 · 回家」、日历翻页，点击可跳过。
5. 性能自查：DevTools Performance 录 10 秒行走，粒子数不超过 48；移动端模拟 4× CPU 无明显掉帧（人工目测）。

## 6. 明确不做

- 音乐音效、小游戏、新剧情事件、结局报告感情后日谈。
- 真正的第三方美术素材与 AI 生成图片。
- 字体替换。
