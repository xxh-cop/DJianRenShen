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

## 构建体积（C9 验收）

`npm run build`（2026-12-10，生产模式）：

| 分类 | 大小 | 占比 |
| --- | ---: | ---: |
| dist 总计 | 16.6 MB | 100% |
| Audio 合计 | 14.3 MB | 86% |
| ├ music（year1~4 + farewell + heartbreak + title + vista） | 8.0 MB | 48% |
| ├ ambience（17 环境音效 mp3+ogg） | 6.3 MB | 38% |
| └ sfx（29 音效 mp3+ogg） | 0.3 MB | 2% |
| JS bundle（gzip） | 528 KB | 3% |
| Scenery 图集（common + year1~4） | 299 KB | 2% |
| Characters（含 NPC + 88 头像 + 橘猫） | 139 KB | 1% |
| CSS | 26 KB | 0.15% |
| Player 精灵 | 5 KB | 0.03% |

**结论**：总 16.6 MB < 20 MB 阈值，预留 3.4 MB 空间。音频是绝对大头（86%），如需压缩优先考虑：
- music：ogg 格式压缩率更高，yearN 的 BGM 可考虑减短或减码率
- ambience：ogg 格式压缩率更高，17 个环境 ambience 可考虑按需懒加载
- sfx：已经是最短的短音效，无需再压

JS bundle 1.9 MB 主要是 Phaser 3.90.0（约 1.7 MB）+ 业务逻辑（约 0.2 MB），已接近 Phaser 的不可再减。gzip 后 528 KB 在移动端首屏完全可接受。

中端手机 GPU / 浏览器帧率、真实触控和整数倍缩放仍需人工真机验收。若浏览器自动化可访问本机 preview，可补充桌面浏览器截图与 FPS；桌面结果不能替代中端手机结论。
