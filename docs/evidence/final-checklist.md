# 最终交付清单（N01～N56 + T0～T17）

> 更新时间：2026-12-19（T17 回归、性能与发布后全量重排）
> 状态口径：已完成 / 部分完成 / 未完成。提交号为 git 短哈希，证据链接为仓库内相对路径。
> 说明：T16 已补完（关于页重写与来源列表、`docs/credits.md` 同步、标题按钮文案、根目录 `README.md`、`docs/submission/demo-video-script.md`）；同时按 `story-v2.md` 对齐了结局矩阵、室友两结局、送别站台、快速时间轴人物节拍、机会落位与考题。验证：`npx tsx scripts/validate.ts` 通过，`npm test` 全绿，`npm run build` 成功，快速模拟 1200 局随机型 11 个结局全部出现。

## 问题清单 N01～N56

### A. 人物与地面（"悬浮"的直接原因）

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N01 | 人物横着走，却正脸朝向镜头 | 已完成 | `e7f1a7a` | `src/game/Player.ts`、`npm test`（test-display / test-characters） |
| N02 | 脚下有一条深色"马路"，后排的人像站在墙上 | 已完成 | `0da9e5f`、`8735677` | `scripts/test-display.ts`、`src/game/scenery/` |
| N03 | 前后遮挡是反的 | 已完成 | `0da9e5f`、`8735677` | `1f1369b` depth 层次化；`scripts/validate-scenery.ts` |
| N04 | 没有"踩在地上"的感觉（无脚底阴影） | 已完成 | `e7f1a7a` | `src/game/Player.ts` |
| N05 | 走得太快，速度依据是错的（320 vs 实际 360~414 px/s） | 已完成 | `e7f1a7a` | `src/core/walkFeel.ts`、`scripts/test-display.ts` |

### B. 场景

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N06 | 场景一闪而过（快速模式每个约 1.3s） | 已完成 | `b5bc8ee`、`707bcd7` | `src/data/timeline_quick.json`、`scripts/test-duration.ts` |
| N07 | 对话框盖住人物（占屏约 60%） | 已完成 | `0da9e5f` | `src/ui/ui.css`、`scripts/test-bubbles.ts` |
| N08 | 场景之间分不清（多数用同一居民楼模板） | 已完成 | `a08d4be`、`92609c9`、`1b3b471`、`5e93194`、`82b9bcb`、`888f7eb` | `docs/art/`、`public/assets/scenery/` |
| N09 | 新地面（walk/back/front 分层）没有铺开 | 已完成 | `0da9e5f`、`8735677` | `src/game/scenery/`、`scripts/test-scenery.ts` |
| N10 | 占位招牌上屏（"XX大学东门" verified=true） | 已完成 | `0da9e5f` | `src/data/sources.json`、`scripts/lint-text.ts` |

### C. 期末 / 考场小游戏

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N11 | 人物像两个方块（矩形拼头/身体/腿） | 已完成 | `b1c8b4d` | `src/scenes/HeadwindScene.ts`、`scripts/test-minigame.ts` |
| N12 | 犯困时整屏模糊（标题和倒计时一起糊） | 已完成 | `b1c8b4d` | `src/scenes/HeadwindScene.ts`、`docs/evidence/f0/` |

### D. 开场与送别站台

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N13 | 只看到列车一小截（露出 92px，不动） | 已完成 | `efbe6e6` | `src/scenes/FarewellScene.ts`、`scripts/test-story.ts` |
| N14 | 镜头位置说不通（铁轨在人前、列车在人后） | 已完成 | `efbe6e6` | `src/scenes/FarewellScene.ts`、`src/game/StageShot.ts` |
| N15 | 送别只有 0.73 秒 | 已完成 | `efbe6e6` | `scripts/test-story.ts`（送别时长 I14） |
| N16 | 开场站台同样如此 | 已完成 | `efbe6e6`、`8505544` | `src/game/StageShot.ts`（列车进站动画） |

### E. 结局报告

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N17 | 室友结局被截断（卡片固定 36px 高、hidden overflow） | 已完成 | `bdf529d` | `src/ui/ui.css`（`.report-section` 无固定高度/overflow visible）、`scripts/test-report.ts`（I13） |
| N18 | 室友卡片在画面外（SVG 1182px vs 容器 579px） | 已完成 | `bdf529d` | `docs/evidence/t15/accept-report.json`（无 overflowSections） |
| N19 | 岔路标签显示英文内部 id（"study"） | 已完成 | `4d19d5f`、`bdf529d` | `scripts/test-report.ts`（报告文本无内部 id） |
| N20 | 最有用的部分是空的（关键节点全部 verified 未设置） | 已完成（13/13） | `bdf529d` + 本轮 | C1 逐条核对 9 条：7 条改为 verified=true 并修正官方入口（intern_summer / ia / baoyan / i20 / job_autumn / job_spring / biyesheng）；`cert` 补充核实教资 / 法考 / 注会 / ACCA 四类常见证书后改为 true；`exchange` 按重庆大学国际交流处 2026 年秋季交换生通知示例核实后改为 true；3 道未核实考题也已核实，6 题全部 verified；核实记录见 `docs/evidence/c1-verification.md`；报告与 .ics 只展示已核实节点 |
| N21 | "三年后"与选择无关（只按专业取文案） | 已完成 | `f6c580b`、`bdf529d` + 本轮 | 本轮改为按「路线 × 结局」取 `ending.threeYears`，专业文案仅作旧数据兜底；`src/core/report.ts`、`scripts/test-report.ts` |
| N22 | 桌面端提示错误（"长按图片保存到相册"） | 已完成 | `bdf529d` | `docs/evidence/t15/accept-report.json`（桌面/触屏分享提示不同） |

### F. 室友

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N23 | 两位室友零出场（快速模式老陈、小林） | 已完成 | `b5bc8ee` | `src/data/chains/roommates.json`、`scripts/test-roommates.ts` |
| N24 | 结局没有铺垫，还会矛盾 | 已完成 | `f6c580b` | `src/core/farewell.ts`、`src/core/report.ts` |
| N25 | "室友"不点名、不露面 | 已完成 | `b5bc8ee` | `src/data/chains/roommates.json`、`scripts/lint-text.ts` |
| N26 | 送别站台人太少 | 已完成 | `f6c580b` | `src/core/farewell.ts`、`docs/evidence/final-checklist.md` |

### G. 心动线

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N27 | 重复询问（开局 crushPref 未写入、之后又问两次） | 已完成 | `b5bc8ee` | `src/data/chains/crush.json`、`scripts/test-crush.ts` |
| N28 | 心动对象没有名字（全程是"TA"，小美/小帅） | 已完成 | `f6c580b` | `src/core/farewell.ts`、`scripts/lint-text.ts` |
| N29 | 过滤规则留有隐患（crush.json 56 个事件仅带 `line`） | 已完成 | `f6c580b` | `src/data/chains/crush.json`、`scripts/test-crush.ts` |

### H. 核心玩法

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N30 | 机会路牌一块都没出现（运行时全部被跳过） | 已完成 | `0749019`、`9477607` | `src/core/opportunities.ts`、`scripts/validate.ts`（可达性阻断） |
| N31 | 岔路口不是玩家选的（按住 D 第一帧就确认第一个分支） | 已完成 | `06ee09e`、`1361997` | `src/core/inputGate.ts`、`scripts/test-forks.ts` |
| N32 | 结局与选择脱节（快速模式只看数值阈值） | 已完成 | `f6c580b`、`161f86a` | `src/core/ending.ts`、`scripts/test-ending.ts` |
| N33 | 按住 D 的时间里无事可做（214s 中 54s 步行、52s 阅读、14s 选择、53s 小游戏、39s 名场面） | 已完成 | `9477607`、`b5bc8ee` | `src/data/timeline_quick.json`、`scripts/test-duration.ts` |
| N34 | 开局没有目标 | 已完成 | `0749019` | `src/ui/Hud.ts`、`src/data/opportunities.json` |

### I. 音乐与音效

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N35 | 背景音乐单调、不贴合（8 首同旋律同和弦循环 64 秒，正弦/三角波，22.05kHz） | 已完成 | `58fe45c`、`8acbeca`、`d36baa3` | `docs/credits.md`、`public/assets/audio/music/`（T17 按 manifest 时长裁剪重编码） |
| N36 | 环境音不像环境（一堆低频正弦波叠加） | 已完成 | `58fe45c`、`d36baa3` | `docs/credits.md`、`public/assets/audio/ambience/`（T17 按 manifest 时长裁剪重编码） |

### J. 工程与验收

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N37 | 自动走查 7 局全部失败，没有一局走到结局 | 已完成 | `1123d86` | 旧基线：`docs/evidence/auto-playthrough-v2.md`；T17 回归：`docs/evidence/t17/playthrough-report.md` |
| N38 | final-checklist.md 重新定义 B 编号并全部打勾，无法追溯 | 已完成 | `1123d86` | 本文件（N01～N56 + T0～T17） |
| N39 | validate 有 5 条可达性错误；构建产物有 3 处 TODO(content)；约 17MB | 已完成 | `48a6cf8` | `npm run validate` 0 错误且默认阻断；`npm run release-check -- --strict` 通过；dist 16.5MB |
| N40 | 走查驱动绕过真实输入（forceHoldForward、直接 emit 结束事件） | 已完成 | `1123d86` | `scripts/playthrough.ts`（仅 CDP Input 真实输入） |

### K. 第一次复核补充

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N41 | 金钱线在快速模式里没有意义（HUD 常驻显示 ¥，称号只看金额≤8） | 已完成 | `bdf529d` | `src/ui/Hud.ts`、`src/core/titles.ts`、`scripts/test-report.ts`（N41 断言） |
| N42 | 完整模式也没有机会路牌了（windows.json 只剩 3 条快速模式路牌） | 已完成 | `9477607` | `src/core/opportunities.ts`、`scripts/validate.ts` |

### L. 第二次复核新增

| 编号 | 问题 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|
| N43 | 按住 D 会跳过反馈、按住空格会自动选项（不检查 event.repeat） | 已完成 | `06ee09e` | `src/core/inputGate.ts`、`scripts/test-core.ts` |
| N44 | 心动线顺序颠倒（先遇见、后问喜欢谁） | 已完成 | `b5bc8ee` | `src/data/chains/crush.json`、`scripts/test-crush.ts` |
| N45 | 名字和头像都会出错（{crush} 被替换、头像性别回退主角） | 已完成 | `d74ded5` | `scripts/test-core.ts`、`scripts/test-crush.ts` |
| N46 | 室友代词写死"他"（roommates.json 60 处、farewell.json 6 处） | 已完成 | `d74ded5` | `src/data/chains/roommates.json`、`scripts/test-roommates.ts` |
| N47 | 岔路同行者与人物线不符（深造→小林、就业→老陈、考公→阿卷、自由无人） | 已完成 | `d74ded5` | `src/core/farewell.ts`、`scripts/test-forks.ts` |
| N48 | 路线内容错位（自由路线也去实习、考公路线考研考场） | 已完成 | `1361997`、`e6beb76`、`b1c8b4d` | `src/data/timeline_quick.json`、`scripts/test-timeline.ts` |
| N49 | 送别配置失效（farewell.json 写 walkSpeed=165 length=980，FarewellScene 用固定值） | 已完成 | `efbe6e6` | `src/data/farewell.json`、`scripts/test-story.ts` |
| N50 | 画面内文字发虚（11px 系统字体画在 640×360 画布上、再整数放大） | 已完成 | `0da9e5f` | `scripts/test-display.ts`、`src/ui/ui.css` |
| N51 | 学校名不统一（校门"XX大学东门"、简历"江州大学"） | 已完成 | `d74ded5`、`0da9e5f` | `src/data/sources.json`、`scripts/lint-text.ts` |
| N52 | flag 前后不一致（club_joined vs joined_club；约 75 个 flag 只设不读） | 已完成 | `d74ded5` | `scripts/check-flags.ts`、`npm run validate`（flag 检查阻断） |
| N53 | 数据小错（required.json departure 加 rel.parents） | 已完成 | `d8ae261` | `src/data/events/required.json`、`scripts/validate.ts` |
| N54 | 学长线不在快速模式 | 已完成 | `b5bc8ee`、`e2daf67` | `src/data/timeline_quick.json`、`scripts/test-story.ts` |
| N55 | 关于页内容未完成（about.json 三处 TODO(content)、资料来源为空） | 已完成 | 本轮 | `about.json` 重写（目标用户 / 问题 / 方案 / 验证 / 玩法 / 素材来源）；关于页从 `sources.json` 渲染官方入口列表；`docs/credits.md` 补全；`README.md` 与 `docs/submission/demo-video-script.md` 已创建 |
| N56 | 岔路口四个分支只有三条路（考公和自由都 laneHint="down"，两块路牌叠同一路） | 已完成 | `1361997` | `src/data/forks.json`、`scripts/test-forks.ts` |

---

## 任务清单 T0～T17

| 任务 | 名称 | 优先级 | 状态 | 提交号 | 证据 |
|---|---|---|---|---|---|
| T0 | 冻结、真实输入走查与基线（N37 N38 N40） | P0 | 已完成 | `1123d86` | `docs/evidence/v2/baseline/`、`docs/evidence/auto-playthrough-v2.md` |
| T1 | 角色侧面行走、速度与阴影（N01 N04 N05） | P0 | 已完成 | `e7f1a7a` | `scripts/test-display.ts`、`src/game/Player.ts` |
| T2 | 地面、遮挡、画面文字与对话框布局（N02 N03 N07 N09 N10 N50 N51） | P0 | 已完成 | `0da9e5f`、`8735677` | `scripts/test-display.ts`、`scripts/test-scenery.ts` |
| T3 | 输入统一：确认键边沿与按键重复（N31 N43） | P0 | 已完成 | `06ee09e`、`376bada` | `src/core/inputGate.ts`、`scripts/test-core.ts` |
| T4 | 剧情数据底座（N45 N46 N47 N51 N52 N53） | P0 | 已完成 | `d74ded5`、`d8ae261` | `scripts/validate.ts`、`npm test` |
| T5 | 机会系统 v2——精力与摊位（N30 N33 N34 N42） | P0 | 已完成 | `0749019`、`9477607` | `src/core/opportunities.ts`、`scripts/test-quick.ts` |
| T6 | 岔路口与四条路线（N48 N56 + N31 表现） | P0 | 已完成 | `1361997`、`1f1369b` | `src/data/forks.json`、`scripts/test-forks.ts` |
| T7 | 快速时间轴重排与剧情落地 | P0 | 已完成 | `b5bc8ee`、`707bcd7` | `src/data/timeline_quick.json`、`scripts/test-duration.ts` |
| T8 | 结局矩阵、室友线与心动线 | P0 | 已完成 | `f6c580b`、`e6beb76`、`4d19d5f` | `scripts/test-ending.ts`、`scripts/test-roommates.ts` |
| T9 | 简历在路上长出来 + HR 的视线（N20 N32） | P1 | 已完成 | `161f86a`、`3721a45`、`feed558`、`769bf19` | `src/core/resume.ts`、`scripts/test-resume.ts`、`scripts/test-interview.ts` |
| T10 | 学长的考题（前测与复测） | P1 | 已完成 | `e2daf67`、`8a9f15a`、`8a89402` | `src/core/quiz.ts`、`scripts/test-report.ts` |
| T11 | 重点场景 | P0 | 已完成 | `a08d4be`、`92609c9`、`53e1c35`、`4aba520`、`1b3b471`、`80b4d39` 等 | `docs/art/`、`scripts/validate-scenery.ts` |
| T12 | 开场与送别站台（N13 N14 N15 N16 N49） | P0 | 已完成 | `efbe6e6`、`8505544`、`24ff608` | `src/scenes/FarewellScene.ts`、`src/game/StageShot.ts`、`scripts/test-story.ts` |
| T13 | 小游戏美术与考场布置（N11 N12） | P1 | 已完成 | `b1c8b4d` | `src/scenes/HeadwindScene.ts`、`scripts/test-minigame.ts` |
| T14 | 音乐与环境音（N35 N36） | P1 | 已完成 | `58fe45c`、`1bcb845`、`65814e2`、`8acbeca`、`d36baa3` | `docs/credits.md`、`public/assets/audio/`、`scripts/test-audio.ts`；T17 裁剪重编码降体积 |
| T15 | 结局报告重做 + 我的毕业倒计时（N17 N18 N19 N20 N21 N22 N41） | P0 | 已完成 | `bdf529d` | `docs/evidence/t15/`（3 结局整页截图、手机横屏、.ics、accept-report.json） |
| T16 | 关于页、提交材料与可验证成果（N55 N39） | P1 | 已完成 | 本轮 | 关于页重写与来源列表、`docs/credits.md` 同步、标题按钮「开始（约 5 分钟）」+「完整四年（旧版）」移入更多、根目录 `README.md`、`docs/submission/demo-video-script.md` |
| T17 | 回归、性能与发布 | P0 | 已完成 | `48a6cf8` | `docs/evidence/t17/playthrough-report.md`（快速 15/15、完整 1/1）、`docs/art/performance-budget.md`、`docs/balance/`、`docs/evidence/t17/dist-manifest.md`（本地备份 `dist-backup/dkey-life-v1.0.0-dist.zip`）、`v1.0.0` 标签 |

---

## 注：上一轮"全部交付"的更正

~~全部阶段 F0～F12 交付、final-checklist 使用 B01～B61 并全部打勾、自动走查 7 局通过~~
- 更正依据：
  1. `docs/evidence/auto-playthrough.md` 记录 7 局全部失败、没有一局走到结局；
  2. 旧 final-checklist 把 B 编号重新定义（B13 从"报告插画占位"改成"岔路口"）然后全部打勾；
  3. T0 重写自动走查脚本和 final-checklist，改用 N01～N56 + T0～T17。
- T17 已按实际执行结果全量更新本清单，未完成项（N55 / T16）如实标注。
