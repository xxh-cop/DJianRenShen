# 素材授权清单

| 素材 | 来源 | 授权 / 说明 |
| --- | --- | --- |
| 主角分层像素图（body / clothes / hair / face / fx，32×48 × 8 帧） | 本项目原创，脚本 `scripts/generate-art.ts` 程序化绘制 | 随项目使用；非第三方素材 |
| 调色板 D-24 | 参考 Lospec「Endesga 32」的明度关系，自行收敛为 24 色 | 色值本身不构成版权素材；记录以备查 |
| 中文像素字体（计划） | 缝合像素字体 Fusion Pixel Font，https://github.com/TakWolf/fusion-pixel-font | SIL Open Font License 1.1（OFL-1.1），尚未加入仓库 |
| Phaser 3 | https://phaser.io | MIT License |
| 背景 / 地面 / 云朵占位图 | 本项目用 Phaser Graphics 运行时绘制 | 随项目使用 |
| 场景图集：48 个建筑变体、24 个地标 key、41 个逻辑道具、5 组动画帧（旗帜 / 晾晒衣物 / 霓虹招牌 / 风筝 / 车厢）、树木四季帧、地面 / 天际线、建筑窗光与路灯光晕 | 本项目原创，`scripts/generate-buildings.ts` 程序化绘制；基础绘制 / PNG 工具为 `scripts/pixel-art.ts` | 随项目使用；非第三方素材。生成种子：建筑 `1000 + template.length×97 + variant×131`，天际线 `style.length×31`，场景布局由场景 id + 局种子派生 |
| 场景调色板 `campus_warm / campus_cool / city_cool / station_dusk / city_grey` | 本项目原创，全部为 D-40 子集（`city_grey` 用于道心破碎期间的雨夜商业街） | 随项目使用；不含外部素材 |
| 名场面附加层：火车车窗取景框、积水倒影亮带、落叶 / 花瓣 / 雪粒 / 烟花 / 飞鸟 / 蒸汽粒子 | 本项目原创，`src/game/scenery/Scenery.ts` 运行时用 Phaser Graphics / Canvas 绘制 | 随项目使用；不含外部图片 |
| 场景截图集 `docs/art/scenes/`（24 场景 × 四时段 + 6 个名场面，共 102 张） | 本项目原创，由预览页 `?capture=all` 的 `canvas.toDataURL` 导出，`scripts/capture-scenes.ts` 落盘 | 随项目使用；仅用于验收与文档，不进入游戏包 |
| 角色图集：80 个路人外观、31 个重要 / 固定 NPC 外观（32×48、12 帧）、橘猫 5 组动作 | 本项目原创，`scripts/generate-characters.ts` 程序化绘制；复用 `scripts/pixel-art.ts` 的 RGBA / PNG 工具 | 随项目使用；非第三方素材。所有身份、服装与配色均为通用原创组合，不对应现实人物或既有角色 |
| 对话头像：22 个角色 / 性别 / 学年变体 × 4 表情（64×64，共 88 张，含大四与父母白发变体） | 本项目原创，同一生成器绘制；通过 `image-rendering: pixelated` 在 HTML 对话框显示 | 随项目使用；不含外部图片、真实品牌或受版权保护的角色 |
| 角色设定图 `docs/art/characters/`（路人组合、角色总览、表情表） | 本项目原创，`npm run art:characters` 可重建 | 随项目使用；仅用于美术检查与文档，不进入运行时包 |
| 美术规范好坏对照图 `docs/art/bible-good-bad.png` | 本项目原创，`scripts/generate-art-bible.ts` 绘制 | 随项目使用；可通过 `npm run art:bible` 重建 |
| 音乐 8 首（title / year1～4 / vista / heartbreak / farewell，64～80 秒循环） | 本项目原创，`scripts/generate-audio.ts` 用确定性 PCM 合成共享主旋律、和弦与低音，FFmpeg 编码 OGG / MP3 | 随项目使用；不使用外部曲目。生成参数与种子均在脚本中，可通过 `npm run art:audio` 重建 |
| 环境音 20 条（校园、食堂、操场、图书馆、宿舍、车站、地铁、商业街、雨、雪等，24 秒循环） | 本项目原创，同生成器以周期滤波噪声与提示音合成；不含真实人声录音、报站语音或第三方采样 | 随项目使用；每条均为程序生成，无 Freesound 采样 |
| 音效 26 个（脚步 4 材质、打字、选项、属性、称号、小游戏、门 / 列车 / 车铃 / 猫叫、分享、翻页等） | 本项目原创，振荡器 / 噪声包络合成，未使用 jsfxr 预设或外部音效包 | 随项目使用；OGG / MP3 双格式，见 `public/assets/audio/manifest.json` |
| 场景 / 角色布局与图集清单 | `src/core/scenery.ts`、`src/core/characters.ts`、`src/data/sceneArt.json`、`public/assets/scenery/manifest.json`、`public/assets/characters/manifest.json` | 配置与生成脚本均随项目版本控制；不含外部图片 |

## 记录规范

- 自己画的 / 脚本生成的素材也要登记，并写明工具与文件路径。
- 外部素材必须写明作者、来源链接与授权协议；不确定授权的素材不使用。
