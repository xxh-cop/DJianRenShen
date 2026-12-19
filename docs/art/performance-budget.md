# 场景美术性能预算

阶段 22 的自动验收口径：

| 项目 | 预算 | 检查来源 |
| --- | ---: | --- |
| 同屏主要游戏对象 | ≤300 | `Scenery.getStats().objects`，含当前层建筑 / 道具 / 夜光、天空地面、环境动态与名场面附加层 |
| 图集页 | ≤2048×2048 | `manifest.pages` 与 `validate-scenery.ts` |
| 单学年未压缩纹理估算 | ≤30 MiB | 公共页 + `yearN` 页，按 `width×height×4` 估算 |
| 雨粒子 | ≤180 | `WEATHER_PARTICLE_LIMITS.rain` |
| 雪粒子 | ≤120 | `WEATHER_PARTICLE_LIMITS.snow` |
| 环境动态粒子 | ≤40 | `AMBIENT_PARTICLE_BUDGET`（含烟花爆发 10） |
| 同屏随机 NPC | ≤12 | `NPC_RANDOM_LIMIT`；固定 NPC 在场景配置中单独计数，离屏销毁 |
| 单个 NPC 的渲染对象 | 1 Sprite + 1 气泡 Text + 1 伞层（默认隐藏） | 外观在离线生成时已合成整人，不在运行时叠加 5 层；雨天只显示同一个低开销伞层 |
| 分块 | 640px | `SCENERY_CHUNK_SIZE` |
| 目标帧率 | 中端手机 ≥50 FPS | 需真机或等价浏览器实测，Node 测试不能证明 |

当前图集（`npm run art:buildings` 输出）：144 个主资产、219 帧、5 页；common 2048×1228、year1 / year3 2048×318、year2 / year4 2048×478。按 RGBA 宽×高×4 估算：Y1 ≈ 12.1 MiB、Y2 ≈ 13.3 MiB、Y3 ≈ 12.1 MiB、Y4 ≈ 13.3 MiB，均低于 30 MiB。

角色图集（`npm run art:characters` 输出）：路人 80 行、重要 / 固定 NPC 31 行，每行 12 帧（32×48）；路人 3 页、角色 1 页；另有 88 张 64×64 头像与一张 448×32 橘猫图。全部为小尺寸 PNG，运行时整人单 Sprite，头像按需由 HTML `<img>` 加载。角色页在 RoadScene / FarewellScene / 预览页 preload，不按学年重复加载。

## 加载策略

- `common`：三地标之外的公共道具、树木、地面、天空线与样板地标。
- `year1`～`year4`：对应学年可出现的建筑变体；每栋楼的夜光帧随同年分组。
- 进入学年时只加载公共组与当前学年组；当前场景走到约 55% 后预加载下一学年。
- 场景切换只销毁当前 Scenery 的块容器与天气，不销毁已缓存纹理。

## 统计入口

- 预览页左上角显示 scene / year / time / season / weather、distance、FPS、objects、chunks、memoryMB；画布 `data-preview-*` 同时提供只读验收字段。
- 浏览器实测（2026-12-05，Chromium，标签页处于 hidden / 节流状态，**不是性能结论**）：宿舍 / 图书馆均可渲染，公共 + 学年图集请求全部 200，WebGL `getError()=0`；图书馆冬夜约 77 个活跃对象，宿舍约 86 个（含夜光），低于 300。FPS 读数受后台节流影响，未用于宣称中端机达标。
- 正式游戏 DEV 调试文本显示 FPS、对象数与纹理估算。
- `npm run validate` 检查图集尺寸和学年内存估算。

## T17 实测：桌面笔记本大四行走帧率

**测试设备（普通笔记本）**

| 项目 | 值 |
| --- | --- |
| 机型 | ASUS TUF Gaming F16 |
| CPU | 13th Gen Intel(R) Core(TM) i7-13650HX（14 核 / 20 线程） |
| 内存 | 16 GB |
| GPU | Intel(R) UHD Graphics / NVIDIA GeForce RTX 4060 Laptop GPU（双显卡） |
| 系统 | Windows 11 家庭版 中文版 |
| 浏览器 | Microsoft Edge headless，1366×768，`--disable-gpu`（软件渲染） |

**测试方法**

- 脚本：`scripts/playthrough.ts`，通过 CDP `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实按键与点击，从标题页走到结局报告。
- 采样条件：`state.year === 4` 且 `!document.hidden`、`!waiting`、`!forkActive`、行走距离相比上次采样增加、`g.loop.actualFps > 0`；每一帧 tick 读取 `RoadScene.game.loop.actualFps`。
- 测试场景：快速模式 5 个种子（20260101 / 20240901 / 20240315 / 20250101 / 20231201）× 3 种策略（careful / random / holdD），共 15 局；完整模式 seed=20260101 careful 1 局。
- 环境说明：快速模式 5 个种子曾并行运行 5 个 headless Edge 进程（random 采样偏低的主要原因）；完整模式为单进程运行。

**实测结果（大四场景行走）**

| 轮次 | 平均 FPS | 最低 FPS | 最高 FPS | 样本数 |
| --- | ---: | ---: | ---: | ---: |
| 快速 · careful（5 个种子） | 60.5 | 60.0 | 60.9 | 101 / 局 |
| 快速 · holdD（5 个种子） | 60.4～60.6 | 60.1 | 60.8 | 98～101 |
| 快速 · random（5 个种子，5 进程并发） | 56.5～59.2 | 51.3 | 60.5 | 82～89 |
| 完整 · careful（seed=20260101，单进程） | 60.5 | 60.2 | 60.8 | 188 |

**结论**：在软件渲染的 Edge headless、1366×768 下，大四场景行走帧率稳定贴近 60 FPS 显示上限（多数样本 60.2～60.8），高于「中端手机 ≥50 FPS」目标；random 并发时受 5 进程抢 CPU 影响降到 56.5～59.2。桌面结果不能替代中端手机真机结论，真机触控与整数倍缩放仍需人工验收。

## 构建体积（T17 生产构建）

`npm run release-check -- --strict`（2026-12-19，生产模式，Vite 8.4.0）：

| 分类 | 大小 | 占比 / 说明 |
| --- | ---: | --- |
| dist 总计 | 16.54 MB（16935.1 KB） | 100%，低于 20 MB 阈值 |
| Audio 合计 | 12.76 MB | 77% |
| ├ music | 7.51 MB | 8 首 mp3 + ogg，按 manifest 时长裁剪重编码（64k / 淡出 0.6s） |
| ├ ambience | 4.96 MB | 17 组 mp3 + ogg，按 manifest 24s 裁剪（48k / 淡出 0.5s） |
| └ sfx | 0.29 MB | 29 组短音效 |
| JS 合计（未压缩） | 1975.5 KB | 拆成 3 个 chunk |
| ├ `index-*.js`（Phaser 3.90.0 + 业务逻辑） | 1745.3 KB（gzip 490.8 KB） | 主包仍触发 500 KB 警告，主体是 Phaser 引擎自身 |
| ├ `html2canvas-*.js`（动态加载） | 194.6 KB（gzip 46.5 KB） | 仅在分享卡片渲染时 `import('html2canvas')` |
| └ `Report-*.js`（动态加载） | 35.6 KB（gzip 12.5 KB） | 仅在 GAME_ENDED 时 `import('./Report')` |
| Scenery 图集（common + year1~4） | 309.5 KB | — |
| Characters（含 NPC + 88 头像 + 橘猫） | 190.6 KB | — |
| CSS | 33.7 KB（gzip 7.5 KB） | — |

**结论**：
- 音频是体积大头（77%）。T17 已按 manifest 时长裁剪重编码，音频从 119 MB 降到 12.76 MB；dist 从约 121 MB（未裁剪旧构建）降到 16.54 MB。
- 报告（`Report`）与 `html2canvas` 已改为动态加载，从主包拆出约 230 KB 未压缩体积；主包 gzip 490.8 KB 低于 500 KB，但未压缩 1.75 MB 仍超过 Vite 500 KB 警告线——其中约 1.7 MB 是不可再拆的 Phaser 3 运行时，暂无法通过业务拆包消除。
- 中端手机 GPU / 浏览器帧率、真实触控和整数倍缩放仍需人工真机验收。
