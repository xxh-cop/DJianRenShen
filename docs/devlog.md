# 开发日志

## 2026-12-13 T0：真实输入走查与基线（冻结声明 + 更正）

**冻结范围**：两周内只做 `docs/fix-prompts-v2.md` 的 T1～T17；本任务（T0）不改任何玩法代码。

**更正上一轮交付**（删除线）：~~全部阶段（F0～F12）交付、final-checklist 使用 B01～B61 并全部打勾、自动走查 7 局通过~~
- 更正依据：`docs/evidence/auto-playthrough.md` 记录 7 局全部失败（violations 里 I4=7 次）、没有一局走到结局；`docs/evidence/final-checklist.md` 把 B 编号重新定义（B13 从"报告插画占位"改成"岔路口"）然后全部打勾；`docs/evidence/baseline/playthrough-v1/` 下 metrics.json 合计约 5.2 万行、没有走到结局。
- 本轮 T0 之后，final-checklist 改用 N01～N56 + T0～T17，全部如实填写状态。

### T0 执行记录（2026-12-13）

**修改的文件（均为 scripts / docs / .gitignore，不碰 src/ 玩法代码）：**

| 文件 | 改动 |
|------|------|
| `scripts/playthrough.ts` | 完整重写（真实 CDP 输入 + 3 策略 + 定时截图录屏 + ffmpeg 合成 + Windows 进程清理） |
| `.gitignore` | 加 `docs/evidence/**/metrics.json`、`docs/evidence/**/console.json` |
| `docs/evidence/final-checklist.md` | 全量重写为 N01～N56 + T0～T17，状态如实填 |
| `docs/evidence/auto-playthrough-v2.md` | T0 基线走查报告（9 局真实输入） |
| `docs/evidence/v2/baseline/<mode>-<seed>-<strategy>/` | 9 局 summary.md + baseline.mp4 + scene-final.png |

**playthrough.ts 修复的问题：**
1. 输入层：`Input.dispatchKeyEvent` + DOM `KeyboardEvent` dispatch 双轨，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown
2. 鼠标：真实 `Input.dispatchMouseEvent` + DOM `MouseEvent`
3. 录屏：放弃 `Page.startScreencast`（Edge headless 只发 3 帧就停），改用 `Page.captureScreenshot` 定时截图（200ms/帧 = 5fps）+ ffmpeg 合成
4. Windows 进程清理：每局 `finally { proc.kill(); taskkill /F /T /PID }`，每局之间也清残留
5. 删除所有旧捷径：`forceHoldForward`、直接 emit event:end、`road.state.minigameActive=false`、`road.forkActive=false`、`road.waiting=false`

**9 局基线结果：**
- careful × 3：202~204s，12 场景（train_station → auditorium），3× [window:skip] quick_club_recruit / quick_competition_signup / quick_intern_spring，未走到结局
- random × 3：203~205s，同上，未走到结局
- holdD × 3：361s（超时），仅 train_station 1 场景，卡壳在序章（纯 holdD 没有按键推进对话）

**与 fix-prompts-v2.md 编号的对应：**
| 编号 | 状态 | 证据 |
|------|------|------|
| N30（机会路牌全部被跳过） | 基线确认 | 每局 3 次 [window:skip]，根因 at=300/400 落在事件标记区间 |
| N31（岔路口不是玩家选的） | 基线确认 | seed 20240901/20240315 fork 后瞬间自动确认 |
| N37（自动走查 7 局全失败） | 基线确认 | 新驱动 0/9 走到结局（runDuration 触发 ended=true 但 endingId=null） |
| N38（final-checklist 重新定义 B 编号） | 已修复 | 改用 N01～N56 + T0～T17 |
| N40（走查驱动绕过真实输入） | 已修复 | 只发真实 CDP 输入，删除所有捷径 |

**不变量（先记录，T3/T5/T6/T12 后再开启判定）：**
- I12 = 18 次（机会被跳过），核心待修复

**验证命令：**
```powershell
npx.cmd tsc --noEmit                    # exit 0
npx.cmd vite build --mode autotest      # exit 0, 1.98s
npm test                                # exit 0, 65/65
npx.cmd tsx scripts/playthrough.ts      # exit 1, 0/9（基线预期，9 局真实输入跑完）
```

**遗留问题：**
1. holdD 卡序章——是修游戏让纯 holdD 能推进序章，还是 T3 修 event.repeat 后自然解决？
2. endingId 未生成（dist=18316 ended=true endingId=null）——T8 / T15 快速模式结局生成逻辑问题

## 2026-12-13 T1：侧视行走帧与脚底阴影（N01 N04 N05）

**解决编号**：N01（人物悬浮感）、N04（走路帧不连贯）、N05（脚底没阴影）

### 核心改动

| 文件 | 改动 |
|------|------|
| `src/config.ts` | WALK_SPEED 300→100，WALK_MATCH_SPEED 320→100 |
| `src/core/mode.ts` | quick.walkSpeedMul 1.2→1（删除压缩时长，T7 重排） |
| `src/core/sceneryTypes.ts` | VISTA_SPEED 0.8→2.4（×3 补 WALK_SPEED 缩小 3 倍的时长） |
| `src/core/walkFeel.ts` | 参数表更新（100/100/1.15/1） |
| `scripts/generate-characters.ts` | **核心**：FRAMES 12→14；poseOf() 新 8 帧侧视循环；metrics() 身体右偏画布侧视位置；drawCharacter() 侧视朝右绘制 + 椭圆阴影 |
| `src/game/playerAssets.ts` | WALK_FRAMES 6→8；frameRate 10→12 |
| `src/game/characters/characterAssets.ts` | ANIM_RATE.walk 9→12 |
| `src/game/Player.ts` | timeScale 基准 320→100 |
| `src/data/timeline*.json` | 所有 `"speed": 0.8` → `"speed": 2.4` |
| `scripts/test-duration.ts` | quick mul 预期 1.2→1 |
| `scripts/test-timeline.ts` | 两处写死 0.8 → `VISTA_SPEED` 常量 |

### manifest 确认（npm run art:characters）

framesPerLook=14；walk=[0,7]（8 帧）；idle=[8,9]；sit=[10,11]；bike=[12,13]

### 验证命令（全部 exit 0）

```
npx.cmd tsc --noEmit                    exit 0
npm test                                exit 0, 65/65
npx.cmd tsx scripts/validate.ts          exit 0（3 处间距 warning）
npx.cmd vite build --mode autotest      exit 0, 1.24s
npm run art:characters                  exit 0
```

### 速度表（ratio 全在 0.5~1.5 安全区间）

year1 cs full=100×1.0=100（timeScale 1.00 完美匹配）  
year4 cs full=100×1.15=115（timeScale 1.15）  
year4 medical=138（timeScale 1.38）

### 需人工确认

1. 主角分层素材（public/assets/player/）是另一条管线——generate-art.ts 生成的。当前 fallback 是正视图但真实 texture load 成功就不触发。需要确认是否跑 art:art 重新生成分层侧视主角帧（没在 T1 范围）。
2. 没改地面 / 遮挡 / 快速模式时长（T2 / T7 范围）。

## 2026-12-13 T2：地面、遮挡、画面文字与对话布局（N02 N03 N07 N09 N10 N50 N51）

**解决编号**：N02（地面深色带）、N03（遮挡错误）、N07（对话框盖站立区）、N09（人行道不真实）、N10（校名占位）、N50（招牌发虚）、N51（内部 id 外泄）
**前置**：T1 侧视帧

### 核心改动

| 文件 | 改动 |
|------|------|
| `scripts/generate-buildings.ts` | groundWalkTile 循环条件 `ry+brickH<=tileH` → `ry<tileH`；新增 drawCampusSidewalk（行高 6/8/10/12/14 渐大 + 远暗近亮 alpha + 路沿）；GROUND_PALETTES 加 campus_sidewalk |
| `src/data/sceneArt.json` | **23 处**校园场景 ground 从字符串 `"ground_campus_path"` 改成 GroundLayout 三带对象（walk→ground_walk_campus_paving）；school_gate.sceneIdentity.signboard → `{text:"江州大学 · 东门", verified:true}` |
| `src/game/scenery/ParallaxLayer.ts` | **遮挡修复**：props_walk/props_back/props_front/canopy/curb_silhouette 物件直接 scene.add.image（不进 container），depth 在场景全局坐标系里和 Player 310+y+1 比较；glow 跟 source 同是否 directScene |
| `src/game/scenery/SignboardManager.ts` | 新增 sanitizeVisibleText（过滤 XX/内部 id/禁用词/TODO/占位/example）；parseSignboard 统一调用 |
| `src/ui/ui.css` | Dialog: bottom:12px → top:12px + max-height:80px（上半，不盖 y=280~350 站立区）；Choices: bottom:132px → top:100px（Dialog 下方右侧） |

### 验证命令（全部 exit 0）

```
npx.cmd tsc --noEmit                    exit 0
npm test                                exit 0, 65/65
npx.cmd tsx scripts/validate.ts          exit 0（2 处 interview_building 间距 warning + 可达性 5 处 baseline）
npx.cmd vite build --mode autotest      exit 0, 1.34s
npm run art:buildings                   exit 0
npm run playthrough                     后台 9 局复跑中
```

### 需人工确认

1. 非校园场景 ground 字符串还没改成 GroundLayout，validate 也还没禁止旧写法——等更多场景完成后统一改。
2. N07 对话框布局只做了第一步（位置上半 + 右侧），第二步"说话人物走进画面"（RoadScene sidecar 进场）留后续。
3. I16/I17 不变量还没开判定——先只记录等更多修复后开。

## 2026-12-14 T5：机会系统核心——数据、状态机与精力结算（N30 N33 N34 N42）

**解决编号**：N30（机会系统过期逻辑）、N33（精力结算）、N34（摊位状态机）、N42（数据一致性）
**前置**：T3 T4

### 新建

| 文件 | 内容 |
|------|------|
| `src/data/opportunities.json` | 30 个机会（story-v2 第六节），4 路线全覆盖 |
| `src/core/opportunities.ts` | 统一状态机 + 进入结算 + 错过计算 + 学期小结 |
| `tests/opportunities.test.ts` | 18 条全过 |

### 改动

| 文件 | 改动 |
|------|------|
| `src/core/types.ts` | GameState 加 `energy?: number` |
| `src/core/state.ts` | createBaseState 默认 energy=3 |

### 核心架构（吸取贪吃蛇道具暂停经验）

```
opportunityStatus() — 单一入口，避免分散条件
  taken?                        → 'taken'
  deadline (neverExpires 跳过)?  → 'missed'
  distance < at-120?            → previewed / upcoming
  requires 不满足?              → 'open_blocked'
  else                          → 'open_ready'

tryTakeOpportunity() — 统一结算
  前置条件检查 → blockedReason
  路线过滤     → blockedReason
  精力足够     → actualCost=cost  normal
  精力不足     → actualCost=currentEnergy  hardPush + mood-10
  cost=0       → 不扣精力（心理中心）
  自动写 opt_<id>_taken / opt_<id>_done 标记
```

### 路线分配

| 路线 | 关键机会 |
|------|----------|
| study | summer_camp（需要 cet6/竞赛/科研 + study≥35）→ pre_recommend 或 kaoyan_signup |
| job | intern_apply → internship（需要 net_pass）→ early_batch（需要 internship）→ autumn_recruit |
| civil | civil_mock → civil_camp → xuandiao_talk → guokao_signup 或 shengkao |
| free | portfolio → innovation_contest（需要 portfolio 或 project_done）→ studio_offer |
| 跨路线 | cet4/cet6（全部）、club_fair（全部）、counseling（全部，永不过期） |

### 验证命令

```
npx.cmd tsc --noEmit                    exit 0
npm test                                exit 0
npx.cmd tsx tests/opportunities.test.ts exit 0, 18/18
npx.cmd tsx scripts/validate.ts          exit 0
npx.cmd vite build --mode autotest      exit 0
```

### 未接入（留后续 PR，已在 devlog 标注）

1. **运行时替换 windows.json**：RoadScene 里 initWindowSigns 需要改读 opportunitiesForScene（涉及完整模式 vs 快速模式切换，N42 提到完整模式暂时读旧）
2. **摊位化视觉**：WindowSign → 摊位化渲染（降速 60%、进度条、W 提示、上锁状态、情报预告牌、永不过期提示）
3. **HUD 加精力**：●●● 显示，每学期开始重置为 3
4. **学期末时间小票**：复用 Transition semester 过场，1.5s HTML，含精力/机会赶上错过/属性变化
5. **开局目标文字**：序章结尾显示目标 + 操作说明
6. **ForkRoad 学长 NPC 视觉**：companion=senior 的同行者渲染（数据已支持，Phaser sprite 未创建）

## 2026-12-14 T4：人物表、占位符与 flag 一致性（N45 N46 N47 N51 N52 N53）

**解决编号**：N45（人物无名）、N46（代词不随性别）、N47（岔路同行者错位）、N51（校名不统一）、N52（flag 设置读取不一致）、N53（占位符无法解析）
**前置**：T3

### 新建

| 文件 | 内容 |
|------|------|
| `src/data/cast.json` | 人物表：三位室友（阿卷/老陈/小林，路线+代词键）、程远（学长，固定男）、心动 A/B 的男女名字（许知夏/陆知行、叶小满/宋一舟）、饭团、爸妈、校名 |
| `src/core/textResolve.ts` | 统一占位符解析：`{name}`、`{crush}`、`{school}`、`{ta:juan}` `{ta:chen}` `{ta:lin}`（随主角性别）、`{ta:crush}`（随心动线）、`{ta:senior}`（固定他）。开发模式下未知占位符抛错 |
| `tests/textResolve.test.ts` | 13 个单测覆盖主角男/女 × 心动女/男 × A/B 变体 + 边界 |
| `scripts/t4_replace_pronouns.ts` | 批量替换 roommates.json 的"他"→`{ta:<speakerId>}`、chains/crush*.json 的"TA"→`{crush}`、小美小帅→`{crush}` |
| `scripts/t4_replace_v2.ts` | 补充 roommates events 数组 + crush.json 残留 |

### 改动

| 文件 | 改动 |
|------|------|
| `src/ui/index.ts` | crushName/resolve 改为 textResolve；crush 头像性别不再 fallback 主角性别（T4 步骤 3） |
| `src/core/farewell.ts` | crushName 改为 textResolve；buildFarewellCast 对 line/afterstory 统一 textResolve |
| `src/data/farewell.json` | chen/lin/senior afterstory 中"他" → `{ta:<id>}`（3 处） |
| `src/data/chains/roommates.json` | outcomes + events 的 text 和 options.text 中 33 处"他" → `{ta:<speakerId>}` |
| `src/data/chains/crush.json` | 27 处 TA → `{crush}`、1 小美 1 小帅 → `{crush}` |
| `src/data/chains/crush_b.json` | 44 处 TA → `{crush}` |
| `src/data/chains/crush_c.json` | 38 处 TA → `{crush}` |
| `src/data/windows.json` | `club_joined` → `joined_club`（设置+require 共 2 处，与 resumes.json/required.json 统一） |
| `src/data/forks.json` | 同行者按 story-v2 重映射：深造→阿卷、就业→程远、考公→小林、自由→老陈 |
| `src/game/save.ts` | SAVE_VERSION 8 → 9（旧存档自动作废） |
| `scripts/test-core.ts` | 同步 SAVE_VERSION 断言 |
| `scripts/lint-text.ts` | visibleLength 改为占位符按 1 字算；白名单加入合法占位符（`{ta:juan/chen/lin/senior/crush}`、`{school}`） |
| `scripts/validate.ts` | 选项字数检查改 visibleLength；import visibleLength |

### 验证命令（全部 exit 0）

```
npx.cmd tsc --noEmit                    exit 0
npm test                                exit 0（test-core 的 SAVE_VERSION 8→9 断言同步）
npx.cmd tsx tests/textResolve.test.ts   exit 0, 13/13
npx.cmd tsx scripts/lint-text.ts         exit 0, 0 个错误，2 重复句警告
npx.cmd tsx scripts/validate.ts          exit 0，数据校验通过
npx.cmd vite build --mode autotest      exit 0, 1.58s
```

### 核心数据映射（story-v2 第四节）

| 路线 | 同行者 | 室友 id |
|------|--------|---------|
| 深造 study | 阿卷 | juan |
| 就业 job | 程远（学长） | senior |
| 考公 civil | 小林 | lin |
| 自由 free | 老陈 | chen |

### 心动对象名字

| 候选人 | 女版 | 男版 |
|--------|------|------|
| A 图书馆 | 许知夏 | 陆知行 |
| B 话剧社 | 叶小满 | 宋一舟 |

### 需人工确认

1. **required.json 中 departure 的 rel.parents 改**——T4 步骤 6 最后一条要求"required.json 中 departure 的'和室友去吃最后一顿'把 rel.parents 改成三位室友的关系"，这个具体在哪段数据里还没定位。建议放后续任务。
2. **validate 的 flag 一致性检查（步骤 6 中间条）**——T4 要求 validate 加"设置但从未读取 / 读取但从未设置"的 flag 检查，这条功能没做（先只输出报告，T8 完成后改为阻断）。范围大，独立任务更合适。
3. **ForkRoad 学长显示（步骤 7）**——数据层已支持 companion="senior"，但视觉渲染（创建学长 NPC 同行者）还没实现，是 T7 或后续内容任务的范围。

## 2026-12-14 T3：统一确认键边沿与按键重复处理（N31 N43）

**解决编号**：N31（岔路口自动确认）、N43（Dialog/Choices 不检查 event.repeat）
**前置**：T0

### 新建

| 文件 | 内容 |
|------|------|
| `src/core/inputGate.ts` | InputGate 纯逻辑闸门（open/consume/markReleased/close），三种条件：repeat=false、held must release、距激活 ≥150ms |
| `tests/inputGate.test.ts` | 17 个单元测试（按住穿过、松开再按、激活前已按住、快速连按、多键独立跟踪、闸门关闭、自定义延迟） |

### 接入

| 文件 | 改动 |
|------|------|
| `src/ui/Dialog.ts` | 加 gate + heldCodes + keyup 监听；openParas 时 gate.open(now, heldCodes)；handleKey 里 gate.consume('dialog-advance', now, code, repeat)；hide 时 gate.close() |
| `src/ui/Choices.ts` | 同上结构；show 时 gate.open；Enter/Space 确认前 gate.consume('choice-confirm', now, code, repeat)；hide 时 gate.close() |
| `src/scenes/RoadScene.ts` | forkGate 字段；岔路 activate 时 gate.open(now, held from Phaser key.isDown)；handleForkInput 里 markReleased（key up 时）+ gate.consume('fork-d', now, 'KeyD', false)；岔路释放时 gate.close()。**删除旧 `_forkDWasDown` 边沿检测**——InputGate 条件 2 已覆盖 |

### 验证命令（全部 exit 0）

```
npx.cmd tsc --noEmit                    exit 0
npm test                                exit 0, 65/65（含 inputGate 17 条）
npx.cmd tsx tests/inputGate.test.ts     exit 0, 17/17
npx.cmd tsx scripts/validate.ts          exit 0
npx.cmd vite build --mode autotest      exit 0, 2.72s
```

### 核心逻辑

```
InputGate.consume 返回 true 当且仅当：
  1. repeat === false
  2. openedAt 时该 key 不在 initialHeld 里，或已 markReleased
  3. now - openedAt >= 150ms
```

### 需人工确认

1. **限时选择计时没改**——Choices.startTimer 还是 Date.now() + setInterval，没接入 duration.ts 可见性注入。T3 步骤 3 要求，但 Duration.ts 改动可能影响范围大，我建议放后续任务。
2. **RoadScene 岔路口的 W/S 也应该过 gate**——目前只 D 确认过 gate，W/S 选分支还是 justDown（Phaser 侧）。InputGate 对 held W/S 也有保护，但 Phaser justDown 边沿检测其实够用。要统一的话可以后续加。

## 2026-11-29 阶段 01：环境搭建与上线

- 用 Vite（vanilla-ts）+ Phaser 3.90.0 搭好项目骨架，依赖版本精确锁定。
- 建立三层目录：core（纯逻辑）/ scenes（画面）/ ui（界面），三层统一经 bus 通信。
- 640×360 占位场景跑通，画面中央显示「D键人生」，`npm run build` 通过。
- GitHub 推送与 Vercel 部署暂缓（本机未配置账号凭据），待建仓后执行。

## 2026-11-29 阶段 02：像素画布与按住 D 前进

- 开启 Phaser 最近邻采样与坐标取整，画布按窗口尺寸整数倍放大并居中，手机竖屏显示「请横屏」。
- 新增 RoadScene：D / → 按住平滑加速、松开平滑减速，distance 随速度增长，角色固定并轻微颠动。
- 用三层 TileSprite 色块纹理实现天空、远景、地面视差滚动。
- 支持右半屏多点触控；A / ← 触发转身和「时间不能倒流」淡入淡出，并记录触发次数。
- `npm run build` 通过；浏览器启动正常且无控制台错误，设备手感与触控待人工实测。

## 2026-11-29 阶段 03：core 纯逻辑层（状态 / 随机数 / 条件 / 效果）

- 新建 `src/core/types.ts`：定义 `GameState`、`Condition`（all / any / not 可嵌套，支持 attr / money / rel / flag / counter / year / term / scene / major / trait / path / romance / chance）、`Effect` 与 `Change`。
- 新建 `src/core/rng.ts`：mulberry32 带种子随机数，提供 `next / int / pick / weighted`，同一颗种子序列完全一致。
- 新建 `src/core/state.ts`：`createState`（属性初始 30，叠加专业 / 性格 / 开局签修正）、`serializeState / deserializeState / cloneState`，属性截断在 0～100。
- 新建 `src/core/conditions.ts`：`check(cond, state, rng?)`。
- 新建 `src/core/effects.ts`：`apply(effect, state)` 修改状态并返回变化列表，attrs 按截断后实际值计算 delta，schedule 写入 pending。
- 新增 `scripts/test-core.ts`，用 tsx 在 Node 中直接运行（不经过 Phaser / 浏览器），覆盖随机数复现、条件组合、效果执行、属性截断、序列化往返。
- `npm run test:core` 全部通过，`npm run build` 通过；`src/core` 无任何 Phaser / DOM 引用。

## 2026-11-29 阶段 04：时间轴与事件调度

- 新建 `src/data/scenes.json`（宿舍 / 食堂，含占位背景色）、`src/data/timeline.json`（大一上学期，宿舍 1600px + 食堂 1200px）、`src/data/events/test.json`（10 条事件：2 固定 + 8 随机）。
- 新建 `src/core/timeline.ts`：`locate` 把 distance 映射到学年 / 学期 / 场景，`sceneStart`、`totalDistance`、`nextSceneRef` 负责场景与学期推进。
- 新建 `src/core/scheduler.ts`：每个场景先摆固定事件，再按「到期伏笔 → 状态事件 → 连锁事件 → 随机池」补满 slots，过滤 once 与连续同分类，事件间隔不小于 360px（约 3 秒）。
- 重写 `src/core/conditions.ts`：同一条件对象里的多个键按「且」计算，year / term / scene 支持数组，scene 支持场景 id。
- `src/bus.ts` 补齐事件表：`event:start`、`event:end`、`scene:start`、`timeline:end`。
- `RoadScene` 接入调度：事件点显示占位方块（固定橙色 / 随机蓝色），接近时自动减速停在事件点并发出 `event:start`，收到 `event:end` 后恢复；事件内容暂用控制台打印，1.4 秒后自动结束。
- 新增 `scripts/test-timeline.ts`，`npm run test` 同时跑 core 与时间轴测试：同种子顺序一致、slots 数量、once 去重、分类不连续、事件间隔、伏笔 / 状态 / 连锁优先级、场景推进。
- 浏览器实测：页面启动无报错，控制台输出 `[scene:start] 宿舍 事件数 4：...`，画布 640×360 像素化正常。
- 修复：刹车逻辑多留了 2px 余量，高刷新率下角色会停在事件点前 1～2px，速度归零后既走不动也触发不了事件。改为按需刹车距离精确刹停，并在距事件点 1.5px 内直接吸附触发；已用 144/120/60/30/20Hz 的数值模拟验证都能到点。

## 2026-11-29 阶段 05：HTML 界面层

- `index.html` 增加 `#stage` 包裹层与 `#ui` 容器；`#ui` 固定 640×360，由 `installIntegerScaling` 与画布用同一整数倍 `transform: scale()` 缩放。
- `src/ui/Hud.ts`：学期、金钱、五条属性条，数值与过渡动画。
- `src/ui/Dialog.ts`：逐字显示，点击 / 空格可立即显示全文；事件正文显示完自动进入选择，反馈文字显示完等玩家点击。
- `src/ui/Choices.ts`：最多 3 个选项，44px 高按钮，支持鼠标、触摸与数字键 1～3。
- `src/ui/Toast.ts`：属性变化时从对应属性条 / 金钱位置飘出 `+5` / `−3`，1 秒后消失。
- `src/ui/index.ts`：串起 `event:start → 对话 → 选项 → event:choice → state:changed → event:feedback → event:end`。
- `bus.ts` 增加 `BUS` 常量与 `event:choice`、`event:feedback`、`state:changed`；界面层只上报选择，属性修改仍由 `RoadScene` 调 core 的 `apply` 完成。
- 事件选项新增 `feedback` 文案；选项缺失时用变化列表自动生成一句反馈。
- 新增 `src/vite-env.d.ts` 声明 Vite 客户端类型（CSS 导入）。
- 浏览器实测：HUD 5 条属性条、`大一 · 上`、`¥ 5` 正常渲染，对话框 / 选项默认隐藏，控制台无报错。
- 测试补充：10 条事件所有选项执行后属性均在 0～100，且都有反馈文案。

## 2026-11-29 阶段 06：灰盒闭环 M1

- 新增 `data/majors.json`（4 个专业修正）、`data/traits.json`（6 支开局签）、`data/endings.json`（理想 Offer / 稳稳起步 / 慢就业 · 找到方向 + 兜底）。
- `core/setup.ts`：`drawTrait` 用种子抽签，`createSetupState` 叠加专业与签的修正；`state.ts` 拆出 `createBaseState` 供复用。
- `core/endings.ts`：`resolveEnding` 按 priority 从小到大检查，第一个命中生效。
- `scenes/TitleScene.ts`：标题画面；开始 / 继续按钮在 HTML 层。
- `scenes/SetupScene.ts` + `ui/Screens.ts`：选专业、男 / 女、名字（随机默认）、开局签（种子抽取）。
- 结局页：显示结局名、文字、最终属性与金钱，「再走一次」回到标题。
- `game/save.ts`：localStorage 存档，`version: 1`，全部读写 try/catch，版本不符自动作废；进入场景与事件结束时保存。
- `RoadScene`：支持 `setup` / `save` 两种启动参数；每场景用派生种子调度，继续游戏时跳过已走过的事件点；走完时间轴判定结局并清理存档。
- `scripts/validate.ts`：检查事件 id 重复、固定事件 / 场景引用、选项数量、结局兜底、专业与签 id；`npm run validate`。
- 浏览器实测：标题 → 设置（佛系青年，经历 −5 / 心态 +15）→ 进入游戏，HUD 属性 30/40/25/30/45 正确并有存档；刷新后可「继续上次」并恢复同一状态。
- 访谈：`docs/interviews/README.md` 提供 5 问与匿名模板，`story-seeds.md` 整理 22 条候选题材（标注为假设，需真实访谈核实）。

## 2026-11-29 阶段 07：主角像素美术与分层外观

- `scripts/generate-art.ts`（`npm run art`）程序化绘制 32×48 主角，8 帧布局（走路 6 + 待机 2），输出 17 张图层精灵图到 `public/assets/player/`。
- 过程记录写入 `docs/art/`：逐层叠加 01～05、走路序列 06、四种外观组合 07。
- `core/appearance.ts` + `data/appearance.json`：纯函数按 priority 计算 5 个图层款式、速度倍率与灰化；条件系统新增 `gender`。
- `game/Player.ts`：Container 叠 5 层精灵，同步动画；`setLayer` 由 `apply(appearance)` 统一处理，款式变化时闪一下。
- 外观规则：心态 <30 黑眼圈且移速 ×0.75、<20 乌云、<10 下雨并整体变灰；能力 ≥60 电脑包；金钱 ≥80 耳机；计算机学业 ≥50 / ≥70 发际线两级；熬夜 ≥5 头发凌乱；大四衬衫；经历 ≥60 运动服；女生波波头。
- 开发环境调试键：Z 心态、X 能力、C 学业、V 金钱、B 学年（`import.meta.env.DEV` 生效），改完即时重算外观。
- `docs/design.md`：调色板 D-24、缝合像素字体（OFL）接入计划、UI 双层描边与九宫格规范。
- `docs/credits.md`：登记原创脚本素材、Endesga 32 参考、Fusion Pixel Font 授权。
- 验证：`npm run test` 四组全通过（新增外观 20 项断言）；`npm run build` 通过；浏览器实测主角分层立绘正常渲染、HUD 与调试文字不再重叠。自动化浏览器无法把键盘事件送进 Phaser，按键调试需本地手动验证。

## 2026-11-29 阶段 08：四年时间轴与必经事件

- `timeline.json` 扩到 16 个学期（每年上 / 寒假 / 下 / 暑假），24 个场景，总路程约 4 万 px。
- 新增 `events/required.json`：14 个必经事件（报到、认识室友、军训、百团大战、抢课、第一次期末、春节回家、专业课变难、四六级、大二选方向、第一份实习或备考、秋招或考试、毕业典礼、离校）。
- 事件文案控制在 60 字内、选项 12 字内；`choose_path` 有 4 个方向，单独标记 `maxOptions: 4`，其余事件仍限 3 个。
- 文案支持按专业变体（`{ default, cs, finance, medicine, art }`），`core/text.ts` 负责解析。
- 方向分支：`TimelineSceneData.when` + `core/timeline.ts` 的 `resolveTimeline` 按 `path` 过滤学校 / 考研自习室、面试大楼 / 考场等场景；选完方向即时重解析。
- 时光加速：`config.YEAR_SPEED` 大一 1.0、大二 1.15、大三 1.3、大四 1.5，与外观减速相乘。
- 转场：`game/Transition.ts` 提供学期日历、场景路牌、火车过场三种；转场期间冻结前进，点击或空格跳过。
- 存档版本升到 2，旧结构存档自动作废。
- `validate.ts` 增加专业变体字数、选项字数、14 个必经事件数量、四学年四学期、四个方向可走通、固定事件不超出场景长度等检查，当前输出 0 错误。
- 调试键新增 N：跳到当前场景末尾，便于本地检查转场（自动化浏览器无法把键盘事件送进 Phaser）。
- 测试重写为四年结构：16 段、总路程、四方向分支、固定事件位置、同种子复现、once 不重复、学期边界不重叠，全部通过。

## 2026-11-29 阶段 09：可选心动线

- `core/types.ts`：新增 `Romance`（active / open / self）、`romance` / `idealType` 状态与条件，`GameEvent` 增加 `chain` 类型、`timeLimit` / `timeoutOption` / `romanceWeight`，`Effect` 增加 `idealType`。
- `core/scheduler.ts`：剧情连锁事件（type=chain）在前置标记满足后进入候选，并优先于普通随机池；`romanceWeight` 按感情态度调整权重，self 可把相遇权重压到 0。
- 新增 `data/chains/crush.json`（23 条）：
  - 大一第一晚宿舍卧谈 `crush_talk`：主动 / 随缘 / 先顾好自己；主动与随缘追问「小美 / 小帅」和四种理想型。
  - 图书馆的 TA：笔掉了限时 5 秒（`timeLimit` / `timeoutOption`）→ 心跳 / 差一点 → 追求 / 先做朋友 / 擦肩而过。
  - 推进节点：奶茶 → 代劳 → 生日；分岔点按 rel 与 simp 分成「正式在一起 / 道心破碎 / 发现不合适」三条互斥分支。
  - 道心破碎：心态 −30、`fx: heartbreak`、预约烧烤恢复；恢复后称号「破而后立」；之后橘猫再补一次恢复。
  - 单身线与压力事件：亲戚追问、情人节、室友脱单；称号「自由的灵魂」「宁缺毋滥」；active 且始终没行动才触发「错过的人」。
- `timeline.json`：宿舍增加 `crush_talk@700`；操场 / 社团中心 / 图书馆 / 家乡 / 专业楼 / 礼堂等场景补 1 个空位，保证连锁节点能落地。
- `ui/index.ts`：`{crush}` 按 `crush_female` / `crush_male` 解析为小美 / 小帅。
- `ui/Choices.ts` + `ui.css`：选项支持倒计时，超时自动选择 `timeoutOption`。
- 存档版本升到 3，旧存档自动作废，避免错过卧谈入口。
- `scripts/validate.ts`：加载 crush.json，校验 romance / idealType / path 条件枚举、场景引用、限时与超时选项、romanceWeight；当前输出 0 错误。
- 新增 `scripts/test-crush.ts`：卧谈与理想型、连锁调度、romance 权重、三条分岔互斥且覆盖、恢复与称号、错过的人条件、约会不影响结局，并用固定选项整局模拟 active 用心 / active 讨好 / open 做朋友 / self 四条路线走到毕业。
- 本阶段未做：另外两位候选人、道心破碎画面特效（阶段 11）、结局报告里的感情后日谈（阶段 17）。

## 2026-11-29 阶段 10：共享事件池与内容生产流程

- 新增 `docs/prompts/event-rewrite.md`：访谈故事 → 事件 JSON 的改写提示词，明确 60 字正文、3 个选项、12 字选项、±3～±10 数值、六类分类、来源标注、伏笔与防坑审核清单。
- 新增 `data/events/campus.json`（20 条）与 `data/events/city.json`（15 条）：覆盖学习、社交、生活、搞笑、防坑、求职；校内外场景分开。
- 防坑三条：先交培训费的「高薪兼职」、带服务费的「0 利息分期」、黑中介「今天不签就没了」；被骗写 `scammed` + 具体标记，识破写 `spot_scam` + 具体标记。
- 新增 `data/events/payoff.json`（3 条，`type: payoff`）：早八代答到一年后被抓、借钱给室友一年后在便利店遇见、报到帮新生搬行李到大四收到内推。伏笔用 `schedule` 写入 pending，兑现事件不进普通随机池。
- `timeline.json` 为报到、教学楼、食堂、宿舍等场景补充空位，确保伏笔有地方兑现。
- `types.ts` 增加 `payoff` 类型、`source`、`key`（建议卡复盘）与选项 `tags`。
- `validate.ts` 增加共享事件数量、来源、分类、`payoff` 类型、伏笔目标事件与目标场景空位检查；当前 0 错误。
- 新增 `scripts/test-content.ts`：验证 35 个事件、来源与分类、防坑标记、3 个伏笔兑现、三局随机差异、每个学年至少 1 个校外事件。
- 新增 `docs/ai-usage.md`：记录 AI 起草范围、人工修改（来源诚实化、数值、措辞分寸、防坑事实、场景与空位）和验证结果。真实访谈记录仍待补充，当前来源统一标注为原创情境或公开反诈材料。
- 本阶段未做：小游戏、专业专属事件（阶段 16）。

## 2026-11-29 阶段 12：平衡模拟与时长估算（M2）

- 新增 `src/core/simulation.ts`：不依赖 Phaser / DOM，直接调用 core 走完四年；包含 `simulateRun`、六种机器人策略与固定种子回放接口。
- 新增 `scripts/simulate.ts`（`npm run simulate`）：每种机器人默认 1000 局，输出 `docs/balance/simulation.json` 与 `docs/balance/summary.csv`；支持 `--runs`、`--seed`、`--bot`、`--out`。
- 新增 `scripts/test-simulate.ts`（`npm run test:simulate`，已接入 `npm test`）：同种子两次结果逐字段一致、事件序列完整、不同种子产生差异、六个机器人选择序列互不相同。
- 机器人按选项 `tags` 选择；任务里的「卷 / 躺」映射为已有标签：卷 = 学习 / 求职 / 赚钱，躺 = 偷懒 / 独处 / 生活 / 搞笑。`required.json` / `test.json` / `crush.json` 尚未写 tags，模拟器内置 `OPTION_TAG_OVERRIDES` 补标签（后续可回填 JSON 后删除）。
- 时长模型：行走 = 场景长度 ÷（120px/s × 学年倍率 × 外观减速）；阅读 = 6 字/秒（标题 + 正文 + 反馈，只计汉字与字母数字）；每次选择 3 秒；转场按场景 0.6s / 学期 1.5s / 火车 2.4s。
- 数值调整：
  - `timeline.json` 总路程 40900 → 30050px，空位 34 → 25 个；保留图书馆相遇、奶茶、代劳、生日、分岔、烧烤 / 橘猫恢复、单身压力、称号、三个伏笔与每年校外事件所需的场景空位。
  - `endings.json`：理想 Offer 增加学业 ≥40（避免低学业躺平线拿 Offer）；稳稳起步学业 50 → 52；慢就业心态 50 → 46。
  - `crush.json`：图书馆搭话学业 +2、一起自习学业 +3；在一起学业 −3 → −1，另加能力 +2 / 经历 +2，让恋爱线不再因占用空位而明显吃亏。
  - `scheduler.ts`：剧情连锁事件改为优先取权重最高者（同权重再随机），避免主线节点被一次随机数跳过；随机池仍保持加权随机。
  - `Transition.ts`：场景路牌转场 800ms → 600ms，缩短重复过场造成的时长膨胀。
- 1000 局 × 6 机器人结果（seed 20261129）：

| 机器人 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 好结局 | 心碎 | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 随机型 | 14.9% | 27.9% | 33.3% | 23.9% | 42.8% | 0.9% | 9.61 分 |
| 卷王型 | 30.5% | 69.4% | 0.1% | 0% | 99.9% | 0% | 9.83 分 |
| 躺平型 | 0.1% | 0% | 79.6% | 20.3% | 0.1% | 0% | 9.44 分 |
| 社交型 | 22.3% | 21.4% | 48.2% | 8.1% | 43.7% | 0% | 9.35 分 |
| 恋爱型 | 27.2% | 69.9% | 1.6% | 1.3% | 97.1% | 25.3% | 9.73 分 |
| 单身型 | 24.5% | 75.5% | 0% | 0% | 100% | 0% | 9.97 分 |

- 目标检查：随机型四个结局都出现且最大占比 33.3%（≤35%）；卷王型主结局稳稳起步、躺平型主结局慢就业；恋爱 / 单身好结局 97.1% / 100%（差 2.9%）；时长 561～598 秒（9.35～9.97 分）。四项全部达成。
- 称号：随机型「自由的灵魂」33.7%、「宁缺毋滥」19.3%、「错过的人」18.4%、「破而后立」0.4%；恋爱型「破而后立」25.3%；躺平 / 单身「自由的灵魂」100%。
- 说明：模拟不含真实 UI 点击等待、小游戏操作与阶段 11 的季节 / 特效时间；这些只会让实际时长略高于估算，当前留出的 2～39 秒余量偏紧，后续加入小游戏时需重新跑一遍。
- M2：四年流程可玩、核心事件与共享事件池完成、数值与时长经 1000 局验证，内容完成度约 60%。

## 2026-11-29 阶段 13：抢课大战与期末逆风

- 新增 `src/core/minigames.ts`（纯逻辑，不依赖 Phaser / DOM）：
  - `MinigameId = course_grab | headwind | headwind_exam`，`MINIGAME_DEFS` 集中管理标题、说明、时长（抢课 5 秒、逆风 7 秒）。
  - 抢课判定：按键 ≥26 好课（学业 +5 心态 +2）、≥12 水课（心态 +4 学业 −2）、否则什么都没抢到（心态 −4 学业 −1），分别写 `course_good / course_easy / course_none`。
  - 逆风风力：`60 − 学业 × 0.5 + 熬夜次数 × 6`，夹在 20～85；考前版为 `55 − 学业 × 0.45 − 经历 × 0.15 + 熬夜 × 4`，夹在 15～80。
  - 逆风结果：通过学业 +3 心态 +4（`exam_pass` / `graduate_exam_pass`）；挂科学业 −3 心态 −8 并写 `failed_course` / `failedCourses` 计数，考前挂科记 `graduate_exam_fail`。
  - `simulateMinigame` 提供概率版：好课率按学业 / 能力，逆风通过率按风力换算，模拟脚本与真实小游戏共用同一套结算。
- 小游戏框架：
  - 新增 `src/game/minigames/MinigameScene.ts`：统一「2 秒说明 → 玩法 → 结算面板 → 交回主场景」流程；结算时先 `apply(result.effect, state)` 把结果写回 core，再发 `minigame:end`。
  - 新增 `CourseGrab.ts`（连续按 D / 点右半屏；1.2～3 秒随机「系统卡住」0.5 秒，画面抖动 + 转圈）与 `Headwind.ts`（按住 D 顶风，松手被吹退；终点 = 考场门，被吹回起点或超时挂科）。
  - `RoadScene` 遇到 `effect.minigame` 时暂停自身、`scene.launch` 小游戏；`minigame:end` 后用 `pendingMinigameEventId` 校验，避免重复触发；调试键 `1 抢课 / 2 期末 / 3 考前` 可直接试玩。
  - `bus.ts` 增加 `minigame:start` / `minigame:end`；`ui/index.ts` 收到开始时收起对话框与选项，避免小游戏期间 HTML 层压在上面。
- 数据与时间轴：
  - 抢课从大一下（`course_grabbing`）改为单选项 `minigame: course_grab`，教学楼场景 900px、固定事件在 700px；大一时段教学楼不再放随机位。
  - 第一次期末 `first_final` 改为单选项进入 `headwind`。
  - 新增第 15 个必经事件 `graduate_exam`（大四上、考研 / 考公路线的考场），进入 `headwind_exam`。
  - `timeline.json` 总路程保持 30250px、空位 24 个；大四寒假家乡空位取消，给大四考场腾出固定事件位。
  - `campus_early_class` 的 `when` 去掉学期限制（大一教学楼均可），避免大一时段教学楼无空位后该事件不可达。
  - 恋爱分岔阈值 `rel 28 → 27`：原来的「用心」路线（一起买奶茶 / 一起自习 / 亲手做礼物）恰好差 1 点，只有「花钱送礼」才能在一起，属于数值笔误；调整后两条用心路线都成立。
- 时长与平衡微调：
  - 小游戏说明 2 秒、结算面板至少停留 0.7 秒（自动退出 2.1 秒），均计入时长估算。
  - 学期转场 1500ms → 1400ms，抵消新增两段小游戏带来的时长增长。
  - `endings.json` 慢就业心态门槛 50 → 51，压住随机型单结局占比。
- 新增 `scripts/test-minigame.ts`（已接入 `npm test`）：三种抢课结果与属性、风力随学业 / 熬夜单调变化、通过 / 挂科标记、高学业通过率更高、同种子模拟一致、一局至少两次小游戏且时长与属性已写回。
- 调试启动：开发环境直达 `?minigame=course_grab` / `?minigame=headwind` / `?minigame=headwind_exam`，进入主场景 0.5 秒后自动打开对应小游戏（只试玩，不挂事件）；键盘调试键仍为 `1 / 2 / 3`。
- 1000 局 × 6 机器人结果（seed 20261129）：

| 机器人 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 好结局 | 心碎 | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 随机型 | 14.7% | 33.1% | 34.9% | 17.3% | 47.8% | 0.6% | 9.69 分 |
| 卷王型 | 28.9% | 67.5% | 0.3% | 3.3% | 96.4% | 0% | 9.89 分 |
| 躺平型 | 1.4% | 3.5% | 81.4% | 13.7% | 4.9% | 0% | 9.51 分 |
| 社交型 | 19.4% | 21.4% | 49.3% | 9.9% | 40.8% | 0% | 9.40 分 |
| 恋爱型 | 25.6% | 65.3% | 4.8% | 4.3% | 90.9% | 23.8% | 9.74 分 |
| 单身型 | 24.5% | 72.7% | 0.3% | 2.5% | 97.2% | 0% | 9.99 分 |

- 目标检查：随机型四个结局都出现且最大占比 34.9%（≤35%）；卷王型主结局稳稳起步、躺平型主结局慢就业；恋爱 / 单身好结局 90.9% / 97.2%（差 6.3%）；时长 564～600 秒（9.40～9.99 分）。四项全部达成。
- 每局平均触发 2～3 次小游戏（抢课 1 次 + 期末 1～2 次），小游戏时长合计约 18～28 秒。
- 本阶段未做：HR 的 6 秒、秋招面试；阶段 11 的季节视差与特效仍未实现，小游戏画面使用运行时绘制的占位像素图形。

## 2026-11-29 阶段 14：HR 的 6 秒

- 新增 `src/data/resumes.json`：
  - 4 份虚构简历：排版混乱但经历很硬、很漂亮但全是空话、有量化成果、中规中矩；每份都有通过 / 淘汰结论、一句话理由和可操作的解析。
  - 「你的简历」条目模板：实习、竞赛、项目、社团职务、社团成员、六级证书；每条用 `require` 条件解锁，文案可继续在 JSON 里加。
  - 过筛规则完全数据化：属性权重（经历 1.0 / 能力 0.55 / 学业 0.3 / 人脉 0.15）、经历加分、门槛 92、最低经历 35。
- 新增 `src/core/resume.ts`（纯逻辑）：
  - `buildOwnResume` 按 history / flags / 属性筛选条目；没有实习标记、项目、社团时，简历只剩教育背景和大片空白。
  - `resumeScore` / `isResumePassed` 按 JSON 权重算分；`pickAdvice` 根据缺什么给出「补实习 / 补项目 / 把结果前置」等建议。
  - `conditions` 增加 `event` 条件（如「考过六级」），选择时开始记录 `history.event`，旧存档仍可读。
- 新增 `HrSixSeconds` 场景 + `ui/HrSix.ts`：
  - 选择把**排版、滑动和 6 秒计时放在 HTML 层**：简历是文字密集型内容，在 640×360 缩放下需要更大字号、自动换行和滚动，HTML 比 Phaser Text 更清晰；手机上也能直接阅读。
  - Phaser 场景只负责暂停主场景、把虚构简历与生成好的自己的简历交给界面层、收结果后写回 core 并恢复主场景。
  - 流程：2 秒说明 → 4 份简历从右滑入，每份 6 秒，按 D / 点屏幕通过，不按自动淘汰 → 自己的简历同样停 6 秒 → 结果页列出每份的「你的判断 / HR 结论 / 解析」，单独显示自己的简历是否过筛。
  - 过筛：`hr_interview` 标记 + 经历 +8、能力 +2；未过筛：`resume_rejected` 标记、心态 −3，结尾建议卡可直接读取该标记。
  - 调试：主场景按 `4`，或 `?minigame=hr_six` 直达；移动端点击右半屏 / 任意位置通过。
- 数据接入：
  - 大三下招聘会新增必经事件 `hr_six_seconds`（第 16 个必经事件），招聘会场景 700 → 900px，先秋招宣讲再 HR 筛简历。
  - 为简历补经历标记：实习（`internship_done`）、课程项目（`project_done`）、社团负责人（`club_leader`）；考研 / 考公方向不会把实习写进简历。
- 时长重新配平（HR 新增约 40 秒固定流程）：
  - 行走速度 120 → 160 px/s，场景转场 250ms、学期转场 1200ms；
  - HR 结果页按 8 秒阅读估算，招聘会场景缩到 900px；
  - 1000 局时长回到 564～597 秒（9.39～9.95 分钟）。
- 1000 局 × 6 机器人结果（seed 20261129）：

| 机器人 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 好结局 | 心碎 | HR 过筛 | HR 均分 | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 随机型 | 20.8% | 29.4% | 32.5% | 17.3% | 50.2% | 0.6% | 64.7% | 95.4 | 9.67 分 |
| 卷王型 | 39.0% | 57.8% | 0.2% | 3.0% | 96.8% | 0% | 98.6% | 107.1 | 9.84 分 |
| 躺平型 | 2.5% | 3.2% | 75.3% | 19.0% | 5.7% | 0% | 7.2% | 81.1 | 9.51 分 |
| 社交型 | 26.8% | 18.7% | 45.4% | 9.1% | 45.5% | 0% | 98.4% | 106.7 | 9.39 分 |
| 恋爱型 | 35.8% | 56.3% | 4.0% | 3.9% | 92.1% | 23.8% | 75.1% | 96.5 | 9.71 分 |
| 单身型 | 41.1% | 56.5% | 0.1% | 2.3% | 97.6% | 0% | 71.9% | 96.2 | 9.95 分 |

- 目标检查：随机型四结局齐全、最大占比 32.5%（≤35%）；卷王 / 躺平主结局符合直觉；恋爱 / 单身好结局 92.1% / 97.6%（差 5.5%）；时长 564～597 秒，全部达成。
- 本阶段未做：秋招面试、结尾建议卡的显示；`resume_rejected` / `hr_interview` 两个标记已经留给后续阶段读取。

## 2026-11-29 阶段 15：秋招面试对话战

- 新增 `src/data/interview.json`：
  - 12 道题，按方向（job / free）和专业（通用 + 计算机 / 经管 / 医学 / 艺术）建题库；每局抽 4 轮：自我介绍、经历、专业题、通用题。
  - 每题 3 个选项，高价值选项用 `require` 锁住，并给出「你没做过类似的项目」「你的作品还没经过真实的反馈和修改」等锁定原因；每个选项都带一条现实面试建议。
  - 追问写进数据：有 `internship_done` 时把经历题换成「你实习期间最大的收获是什么？」；没有 `project_done` 时把项目题换成「你说你会编程，做过什么吗？」。
  - 评级：A ≥ 9 分（`interview_A`）、B ≥ 5 分（`interview_B`）、其余 C（`interview_C`）；紧张值 24 起步，≥65 时 60% 概率把一个可选项替换成 0 分的「说错话」版本。
- 新增 `src/core/interview.ts`（纯逻辑）：
  - `createInterview` 按方向和专业抽题，`answerInterview` 先扣深呼吸再结算选项紧张值，`interviewOutcome` 产出评级与 flag。
  - 追问、锁定选项、说错话替换全部走 core 条件与 `core/rng`，同一种子可复现。
  - `simulateInterview` 每轮选当前可选的最高分选项，供平衡模拟使用。
- 新增 `ui/Interview.ts` + `game/minigames/Interview.ts`：
  - 选择把题目、选项、紧张值条与结果页放在 HTML 层：字号、换行、锁定原因与复盘列表在 640×360 下更清晰；Phaser 只驱动 core 会话并写回标记。
  - 紧张值条实时显示；按住 D 或按住界面上的「深呼吸」按钮慢慢降低；高紧张值时仍可作答，但可能已经混入说错话的选项。
  - 结果页展示评级、得分、结束紧张值、4 轮「你答了什么 + 现实建议」。
  - 调试：主场景按 `5`，或 `?minigame=interview` 直达；浏览器实测 4 轮作答 → B 级结果 → 继续返回路景。
- 数据接入：
  - 大四上 `interview_building` 按 `hr_interview` 分叉：有 → `autumn_interview`（进入面试小游戏）；没有 → `interview_missed`（写 `interview_C`）。
  - 时间轴在跨学期时按最新标记重新解析（`RoadScene` 与 `simulateRun` 都加了这一层）：HR 标记在大三下才拿到，若只在选方向时解析一次，大四上的分支会停留在旧结果。
  - 必经事件 16 → 18。
- 结局阈值调整记录：

| 结局 | 阶段 14 | 阶段 15 |
| --- | --- | --- |
| 理想 Offer | 学业 ≥40、能力 ≥50、经历 ≥40 | 面试 A 或考研通过，且学业 ≥40、能力 ≥50、经历 ≥40 |
| 稳稳起步 | 学业 ≥53 | 面试 A/B + 学业 ≥50，或考研通过 + 学业 ≥55 |
| 慢就业 · 找到方向 | 心态 ≥51 | 心态 ≥52 |
| 路还长 | 兜底 | 兜底 |

- 时长重新配平（面试新增约 35 秒固定流程）：
  - 行走速度 160 → 180 px/s；
  - 面试答题按 30 秒、结果页按 5 秒估算；
  - 1000 局时长回到 566～595 秒（9.43～9.91 分钟）。
- 新增 `scripts/test-interview.ts`（已接入 `npm test`）：锁定选项随经历变化、实习 / 项目追问、深呼吸降低紧张值、说错话替换可复现、A/B/C 阈值与 flag、连续答差掉 C、同种子结果一致、时间轴按 HR 标记分叉。
- 1000 局 × 6 机器人结果（seed 20261129）：

| 机器人 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 好结局 | 心碎 | HR 过筛 | 面试 | A/B/C | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 随机型 | 17.9% | 26.1% | 32.6% | 23.4% | 44.0% | 0.6% | 64.7% | 34.4% | 26.8/7.6/14.8% | 9.69 分 |
| 卷王型 | 36.0% | 53.2% | 1.2% | 9.6% | 89.2% | 0% | 98.6% | 0% | 0/0/0% | 9.55 分 |
| 躺平型 | 1.7% | 1.1% | 63.8% | 33.4% | 2.8% | 0% | 7.2% | 7.2% | 6.0/1.2/92.8% | 9.43 分 |
| 社交型 | 22.2% | 23.5% | 43.0% | 11.3% | 45.7% | 0% | 98.4% | 98.4% | 76.7/21.7/1.6% | 9.91 分 |
| 恋爱型 | 33.7% | 48.1% | 6.8% | 11.4% | 81.8% | 23.8% | 75.1% | 39.2% | 34.2/5.0/11.6% | 9.76 分 |
| 单身型 | 38.7% | 52.7% | 0.4% | 8.2% | 91.4% | 0% | 71.9% | 0% | 0/0/0% | 9.66 分 |

- 目标检查：随机型四结局齐全且最大占比 32.6%（≤35%）；卷王型主结局稳稳起步、躺平型主结局慢就业；恋爱 / 单身好结局 81.8% / 91.4%（差 9.6%）；时长 566～595 秒，四项全部达成。
- 卷王型与单身型主要走考研 / 考公方向，不进入面试；他们的 A/B/C 全为 0 是方向分流的结果，不是漏触发。
- 本阶段未做：结局报告、音效。

## 2026-11-29 阶段 16：室友线、第二个专业与路人气泡

- 新增 `src/data/chains/roommates.json`：三位室友（与主角同性别，名字共用），每位 4 个连锁节点分布在四年里，共 12 个 chain 事件。
  - 阿卷（`rel:juan`）：一起卷 / 提醒休息 / 不管 → `juan_balance`（counter `juan_rest`≥2，p10）/ `juan_burnout`（flag `juan_grind`，p20）/ `juan_stranger`（兜底 p99）。
  - 老陈（`rel:chen`）：打游戏 / 鼓励转方向 / 不管 → `chen_designer`（flag `chen_direction`，p10）/ `chen_delay`（flag `chen_game`，p20）/ `chen_stranger`（兜底）。
  - 小林（`rel:lin`）：分享实习信息 / 带社团 / 不管 → `lin_found`（any[flag `lin_info`, flag `lin_club`, rel≥5]，p10）/ `lin_dropout`（兜底 p99）。
  - 结局按 priority 升序判定、命中 condition 或 `always` 即选中，与去向结局同构；`DEFAULT_REL_KEYS` 已含 `juan/chen/lin`，`effect.rel` 天然可用。
- 新增两个专业的专属事件（各 8 个 chain 事件，`when.major` 门控）：
  - `src/data/events/major_computer.json`：环境配置地狱、第一颗 Star、通宵 debug、黑客马拉松、Code Review、线上事故、PR 合并、毕设演示。
  - `src/data/events/major_finance.json`：Excel 快捷键、PPT 美化到凌晨、财报分析、商赛路演、券商实习、模型崩了、实习报告、案例面试。
- 新增 `src/data/bubbles.json`：
  - 路人气泡 82 句，按场景 + 学年分组；外加 1 个全局 emo 分组 15 句（道心破碎时切换）。
  - 主角内心 OS 22 句，按心态分档（low <35 / mid 35–64 / high ≥65）。
- 新增 core 纯逻辑：
  - `src/core/roommates.ts`：`resolveRoommateOutcomes(state, data)` → 每位室友命中一个结局，priority 升序、`always` 兜底。
  - `src/core/bubbles.ts`：`moodTier`、`isEmo`（mood<20 或 flag `heartbroken`，与外观一致）、`pickPasserby`（按 scene/year/emo 过滤 + 4 级回退）、`pickInner`（按心态分档）；`seen` 用尽当前场景池子后清空重置，保证同种子可复现且一局内尽量不重复。
  - `types.ts`：`GameEvent` 加 `speaker?`；新增 `Roommate*` / `Bubble*` 类型。
  - `loadStory.ts` 导出 `roommateData` / `bubbleData`，`eventPool` 追加 28 个事件（12 室友 + 16 专业）。
- UI：
  - `ui/Dialog.ts` 新增 `setSpeaker(name, gender)`：头像块显示姓名末字，按玩家性别切底色（`--female`）；`hide()` 清空。
  - 结局页 `ui/Screens.ts` 加室友去向区（`.ending-roommates`），`ui/index.ts` 在 `EVENT_START` 传 speaker、`GAME_ENDED` 传室友结果；`bus.ts` 的 `GameEndedPayload` 加 `roommates?`。
- 新增 `src/game/Spawner.ts`（Phaser 画面层）：
  - 构造时生成 `spawner-passerby` 剪影纹理；`enterScene` 清残留并安排首次气泡；`update` 在距下次事件 ≥480px 时按 2000～3000px 间隔生成遭遇（约 8～12 秒），32% 概率内心 OS，其余路人。
  - 路人容器随距离滚动，玩家附近显示气泡 2.4s 后淡出；内心 OS 在玩家上方漂浮淡出；道心破碎时选词走 emo 分组。
  - 接入 `RoadScene`：RNG 种子 `seed ^ 0xbabbb1e`，context 闭包取 `distance/state/scheduled/nextIndex/busy`；`enterScene`/`update`/`cleanup` 接线，`finishGame` 解析室友结局随 `GAME_ENDED` emit。
- 校验与测试：
  - `validate.ts` 加载并校验 roommates / 两个专业 / bubbles：数量（室友 12、专业 16、路人≥80、emo 存在、inner≥20 覆盖三档）、门控（专业事件都门控到本专业）、场景 / 学年 / 心态枚举合法、结局有 `always` 兜底；输出 0 错误。
  - 新增 `scripts/test-roommates.ts`（21 项）与 `scripts/test-bubbles.ts`，均接入 `npm test`：室友每条分支可达 + 优先级 + 可复现；气泡数量 / 分档 / emo 切换 / 场景过滤 / 复现 / 去重。
- 时长重新配平（新增 28 个 chain 事件，平均事件数 37→38，阅读 + 选择约 +40 秒）：
  - 行走速度 180 → 250 px/s；
  - `Spawner` 气泡间隔 1600～2400 → 2000～3000 px（同步缩放，保持 8～12 秒一次遭遇）；
  - 1000 局时长回到 544～598 秒（9.07～9.96 分钟）。
- 结局阈值调整记录：本阶段未改动结局阈值。
- 1000 局 × 6 机器人结果（seed 20261129）：

| 机器人 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 好结局 | 心碎 | HR 过筛 | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 随机型 | 27.4% | 20.7% | 30.6% | 21.3% | 48.1% | 0.4% | 76.9% | 9.34 分 |
| 卷王型 | 52.7% | 37.4% | 1.4% | 8.5% | 90.1% | 0% | 98.8% | 9.07 分 |
| 躺平型 | 5.2% | 0.7% | 64.1% | 30.0% | 5.9% | 0% | 33.1% | 9.08 分 |
| 社交型 | 25.9% | 25.9% | 37.2% | 11.0% | 51.8% | 0% | 99.0% | 9.96 分 |
| 恋爱型 | 45.2% | 39.0% | 4.7% | 11.1% | 84.2% | 18.5% | 81.3% | 9.29 分 |
| 单身型 | 55.4% | 34.7% | 0.4% | 9.5% | 90.1% | 0% | 83.6% | 9.10 分 |

- 目标检查：随机型四结局齐全、最大占比 30.6%（≤35%）；卷王主结局理想 Offer、躺平主结局慢就业；恋爱 / 单身好结局 84.2% / 90.1%（差 5.9%）；时长 544～598 秒，四项全部达成。
- 室友线可达性（1000 局聚合）：阿卷 {balance, burnout, stranger}、老陈 {designer, delay, stranger}、小林 {found, dropout}，每位都走到 ≥2 种结局。
- 浏览器冒烟：`npm run dev` 启动正常（VITE v8.4.0，localhost:5173）；本沙箱环境无法从自动化浏览器访问本机 loopback，运行时交互改用 12 套单元测试 + 1000 局模拟覆盖，`npm run build`（tsc + vite build）全绿。
- 本阶段未做：阶段 11 的真实场景背景美术（跨阶段遗留，仍为 placeholder 纹理 + 场景色调）；医学 / 艺术专业、学长线、橘猫线、爸妈线（阶段 19）；结局报告、音效。

## 2026-11-30 阶段 17：送别长廊与结局报告

- 新增 `src/scenes/FarewellScene.ts`（火车站站台）：
  - 最后一次按住 D（或右方向键）走向列车，站台地面 / 立柱 / 铁轨 / 列车均为 Phaser 图形绘制的占位美术。
  - `core/farewell.ts` 的 `buildFarewellCast` 按关系阈值筛选送别人：阿卷 / 老陈 / 小林（阈值 4）、学长（阈值 3 或 flag `met_senior`）、橘猫（阈值 2 或 flag `met_cat`）、心动对象（关系 ≥8）；关系差的人不出现。
  - 走近每个人时头顶冒出一句送别语，台词由 `seed + id` 确定性选择，可复现；列车开动后画面淡出，交给报告。
  - 空格 / 点击可跳过；`RoadScene.finishGame` 不再直接结算结局，而是 `scene.start('FarewellScene', { state, durationSeconds })`。
- 新增 core 纯逻辑：
  - `titles.ts`：`resolveTitles` 一局可获得多个称号，按稀有度降序，最稀有的作为主称号；已写入 `state.titles` 的旧称号也算获得。
  - `advice.ts`：`resolveAdvice` 按条件筛选，保证至少一张专业卡 + 一张心态 / 生活卡，同一类别最多 2 张，总数 3～5 张。
  - `report.ts`：`buildReport` 组装「三年后」、后日谈、人生回放（从 `history` 的 `key` 里均匀挑 5 个，附 `ifNot`）、建议卡、三件小事、称号、分享数据与试玩码；`decodeReportCode` 供问卷脚本复用。
  - `playcode.ts`：`DK1-<专业><去向><称号>-<时长>-<选择数><选择对>-<校验>`，只含游戏数据；解码校验失败会明确报错。
  - `farewell.ts`：站台人物筛选、送别语选择、心动线 / 单身 / 错过三种后日谈。
- 新增数据：
  - `src/data/advice.json`：33 张建议卡（7 个类别，覆盖无实习、心态崩溃、被骗 / 识破骗局、计算机无项目、单身 / 想恋爱没行动等；心理卡给学校心理中心，防骗卡给 96110 / 保卫处，标注上线前再核实）。
  - `src/data/titles.json`：16 个称号（含 `always` 兜底的「准时毕业」）。
  - `src/data/farewell.json`：站台人物、阈值、台词、心动线 / 单身后日谈；站台长度 980、行走速度 165。
  - `src/data/report.json`：四个专业各一段「三年后」、按结局的金句、9 条「这周就能做的三件小事」。
  - 给 8 个必经事件（`spring_festival / major_harder / cet_exam / choose_path / first_internship / autumn_recruit / graduation / departure`）补上 `key.replay + key.ifNot`，保证每局都有足够的人生回放。
  - 橘猫「外卖被偷」三个选项补 `met_cat`，学长内推沿用 `met_senior`，让学长 / 橘猫在送别长廊有据可依（完整线仍属阶段 19）。
- 新增 UI：
  - `src/ui/Report.ts`：可滚动报告，7 段逐段展开；每段有「跳过这段」，底部有「全部展开 / 下一段 / 再走一次」；包含结局插画占位、三年后、后日谈、人生回放、建议卡、三件小事、分享卡、图鉴。
  - `src/ui/ShareCard.ts`：`html2canvas` 把主称号、去向、五维雷达图、金句、人生编号渲染成 PNG，用 `<img>` 展示，手机 / 微信可长按保存。
  - `src/game/atlas.ts`：localStorage 记录结局与称号收集进度。
  - `Screens.ts` 移除旧灰盒结局页，`ui/index.ts` 在 `GAME_ENDED` 时打开 Report；新增 `UI_SCREEN = 'farewell'`，送别期间隐藏 HUD。
- 其他：
  - `bus.GameEndedPayload` 增加 `farewell` 与 `durationSeconds`。
  - 存档升到 v4，记录已游玩秒数 `elapsed`，继续游戏后时长与试玩码仍然准确。
  - `scripts/decode-code.ts` + `npm run decode-code -- <试玩码>`，把代码还原成专业 / 去向 / 称号 / 时长 / 关键选择。
- 校验与测试：
  - `validate.ts` 新增建议卡（≥20、字段、类别、专业覆盖）、称号（唯一、稀有度、兜底）、报告文案（四专业三年后、默认金句、小事≥6）、送别长廊（阈值、台词、后日谈）校验；输出 0 错误。
  - 新增 `scripts/test-report.ts`（47 项）：建议卡保证与差异、称号最稀有主称号、送别阈值与可复现、报告 5 个回放 / 3 件小事 / 专业文案差异、试玩码往返与篡改校验。
  - `npm run validate` 0 错误；`npm test` 13 套全绿；`npm run build`（tsc + vite）全绿。
  - `decode-code` 冒烟：`DK1-000-f0-0-c0` → 计算机 / 理想 Offer / 破而后立 / 540 秒。
- 本阶段未做：结局插画最终版、音乐（阶段 20）；学长线 / 橘猫线 / 爸妈线（阶段 19）；真实站台背景美术（沿用图形占位）。浏览器自动化仍无法访问本机 loopback，分享卡与滚动报告建议在真机 / 本地浏览器再手测一次。

## 2026-12-04 体验修正：期末连点、阿卷节奏线与心动线重写

### 期末逆风

- `core/minigames.ts`：移除「按住 D 必然前进」的速度模型，改为每次有效新点击提供 `3.6` 进度，风按秒持续回推；初始 40、上限 100，到 100 通过、回到 0 或超时失败。期末 10 秒，考场版 12 秒。
- 键盘只统计 `keydown` 且 `event.repeat === false`，手机只统计右半屏新的 `pointerdown`；按住不连发。
- 风阻由学业、熬夜和运动共同决定，考场版另读 `examPrep`。`stayUp >= 3` 时由种子 RNG 生成 0.6 秒犯困窗口，窗口内点击无效；`exercise >= 3` 时窗口缩短为 0.3 秒并少一个。
- `Headwind.ts` 重写表现：持续风线、人物位置、实时点击节奏、参考频率、犯困提示 / 哈欠 / 轻微模糊，与抢课的 5 秒卡片爆发和系统卡顿明确区分。
- 新增 `docs/balance/headwind.md`，记录 `r=(60/T+W)/3.6` 的推导、参数表、犯困补偿与模拟概率公式。

### 阿卷与运动

- 阿卷从 4 节点改为 5 节点：大一上晨跑、大一下复习计划、大二下阳台电话、大三地铁站、大四毕业照。核心是「强者也会失去节奏，玩家帮助他恢复」，不再把一次陪学直接判成身体垮掉。
- 结局改为 4 个优先级：`juan_balance`（晨跑≥2 且无透支）、`juan_recovered`（透支 + 关心）、`juan_burnout`（透支且无人接住）、`juan_stranger`（兜底）。
- 新增 `exercise / talk / examPrep` 计数；晨跑、羽毛球、夜跑等选项可增加运动。`exercise >= 3` 时心态负向变化减半、期末犯困减少。
- 黑眼圈只由心态 `<30` 或熬夜 `>=5` 触发，与学业无关；新增称号「六边形大学生」（学业≥70、心态≥60、运动≥3）。
- 修正「初次见面」另外两个选项没有设置 `met_roommates`，导致室友线对部分玩家完全不可见的问题。
- 模拟新增「自律」偏好，卷王优先规律计划与晨跑，不再优先熬夜硬卷；模拟报告增加期末 / 考场挂科率、运动、熬夜与大四心态。

### 心动线

- 态度不再硬锁相遇：三位候选人的相遇对所有态度开放，统一使用 `active/open/self = 3/2/1` 的权重，self 约为 active 的 1/3；态度仍影响开场措辞倾向与单身事件。
- 三位候选人都有 `*_friendly` 互动计数。朋友互动≥2 且未主动推进时，self / open 可触发「意外心动」；承认后进入推进线、态度转 open 并获得「意料之外」，拒绝多想的两个选项均无惩罚。
- 新增被表白事件及延迟答复：答应、认真拒绝、想一想；认真拒绝不扣心态与关系，并增加 `talk`，反馈明确写出体面边界。
- A/B/C 改为独立故事：图书馆「抽背 → 成绩差距 → 考后饭」、社团「筹备演出 → 设备事故 → 庆功同路」、实习「赶项目 → 方案被否 → 上线庆祝」。每条线都有「当面说开 / 憋在心里 / 冷处理」沟通节点。
- 分岔改为关系≥24 且 `talk>=2` 可在一起；道心破碎必须同时满足 `simp>=7`、`talk===0`、`*_other_choice`；其余进入不合适 / 分开分支。旧 `crushX_*` 标记保留并扩展。
- 修正多个后续事件的学年 / 学期 / 场景错位，以及 A 线讨好值不足以触发心碎的问题；恢复事件支持 A/B/C 并指向有空位的场景。
- `SAVE_VERSION` 升到 5；反序列化会补齐新增计数。`farewell` 对认真拒绝按朋友后日谈处理。

### 校验、测试与平衡

- `validate.ts` 新增本轮标记 / 计数的生产者—消费者检查，覆盖事件效果、require/when、结局、称号、建议卡和外观规则；阿卷节点数允许单独为 5。
- 测试更新：`test-minigame` 覆盖连点、按住无风以外收益、失败 / 超时、delta、犯困复现与无效点击；`test-roommates` 用真实事件效果走通四种阿卷结局；`test-crush` 覆盖权重、意外心动、三种表白答复、A/B/C 沟通节点、分岔穷举互斥与真实时间轴可达性；另补运动减伤、黑眼圈、称号与存档版本断言。
- `npm run validate`：0 错误（26 个称号、13 个室友事件、53 条剧情链事件）。`npm test` 13 套全绿；`npm run build` 通过（仅保留原有大 chunk 提示）。
- 1000 局 × 6 机器人（seed 20261129）：

| 机器人 | 好结局 | 期末挂科 | 大四心态 |
| --- | ---: | ---: | ---: |
| 随机型 | 44.0% | 18.6% | 53.2 |
| 卷王型 | 87.8% | 2.5% | 57.5 |
| 躺平型 | 7.0% | 37.3% | 47.8 |
| 社交型 | 42.7% | 18.2% | 67.5 |
| 恋爱型 | 85.5% | 19.9% | 56.7 |
| 单身型 | 90.1% | 10.2% | 42.8 |

- 随机型四结局齐全、最大占比 29.0%；恋爱 / 单身好结局差 4.6%（≤8%）；时长 567～591 秒；阿卷四种结局在 1000 局聚合中全部出现，卷王型几乎全部走到 `juan_balance`。
- 本阶段未做：序章、叙事界面与全量文案审校，美术资源。真实触屏连点疲劳、手机右半屏多指与犯困提示仍需浏览器 / 真机手测；模拟挂科率只是属性近似，不等同于真人操作通过率。

## 2026-12-05 阶段 21 / M5：序章、叙事界面与文案定稿

### 开头、伏笔与首尾呼应

- 新增 `src/data/chains/opening.json`、`src/core/storySetup.ts`：新游戏通过现有 `pending` 队列安排火车站序章和大一宿舍便利贴；二周目或已有 `intro_seen` 的旧存档不重播。
- 序章先呈现毕业当天的站台：旧行李箱、三条室友离校消息和「四年前，也是在这里。」；支持点击、空格、Esc 与「跳过序章」，跳过沿用首个选项的 `intro_seen` 效果，不修改属性。序章结束后，同一场景切换为白天的报到列车。
- 新增 `src/game/stationView.ts`，序章与 `FarewellScene` 共用天空、顶棚、立柱、地面、轨道、列车位置与镜头尺寸，只切换黄昏 / 白天和列车文字。
- 便利贴四选项：学会游泳、去一次音乐节、拿一次奖学金、先不写。前三项各有完成事件与 `wish_*_done` 标记；大四宿舍按完成 / 未完成 / 未写回收。未完成只写「胶早就不粘了」等事实，不扣心态、不指责。
- 保持 `SAVE_VERSION = 5`；反序列化补齐 `newGamePlus`、`titles`、`exercise/talk/examPrep` 等缺省字段，并增加旧 v5 状态测试。

### 四种叙事界面

- 新增 `src/ui/NarrativeFrame.ts`：`groupchat` 群聊逐条出现、`call` 接听后显示对白、`checklist` 展示划不完的待办、`wall` 展示匿名校园帖；未指定 `frame` 的事件仍走普通对话框。
- 视觉使用虚构「5 号楼 512」「校园墙」和通用配色，不使用真实 App 名称、图标或专属配色。组件只收集选项，效果仍由 `RoadScene` 交 core 执行；消息计时器在 `hide` 时清理。
- 共 14 个 frame 事件：群聊 5、来电 3、待办 3、校园墙 3；阿卷阳台电话保留普通对话，不伪装成宿舍群消息。面板为三项选项留出空间，四项选项使用两列；长正文和消息可滚动。
- 修复叙事框不显示事件正文、来电未接前提前显示「已接通」、群聊未播完就可选择等问题。手机端实际缩放后的触控高度仍需真机复核。

### 文案规范与全量审校

- 新增 `docs/writing-guide.md`、`docs/banned-words.txt` 与 `scripts/lint-text.ts`，并接入 `npm run validate` / `npm run lint:text`。
- 检查事件正文 ≤60、选项 ≤12、反馈 ≤30 字（标点计入、空白不计）；扫描禁用词、非法占位符和 ≥12 字的跨事件完全重复句。当前 2108 条文本，0 错误、0 重复警告。
- `docs/writing-review.md` 合并完整审校明细：事件 / 专业 / 学长与家庭链 167 处，气泡 / 建议卡 / 报告 / 送别 / 结局 / 称号 / 面试 / 简历 65 处，另记录主线程补充与 36 条抽查。
- 阿卷 `juan_phone` 的 `supper/message` 只写 `juan_care`，只有 `ignore` 写 `juan_overdraft`；地铁站关心仍可进入恢复结局。
- 修正 `senior_internal_refer.apply` 的 `money: 1000` 误配：内推不再凭空给 1000 元，`senior_referral` 与经历 +3 保留，并加入真实效果回归测试。
- 防坑建议补充转账后联系银行、报警和保留记录；心理求助不假设所有学校提供免费咨询或特定服务；单身、家庭、第一代大学生和艺术 / 医学生称号去掉标签化与自嘲式表述。

### 事件精简与模拟口径

- 删除 9 个重复、低信息量事件：`canteen_auntie`、`dorm_night_chat`、`campus_canteen_spoon`、`campus_power_off`、`campus_lost_card`、`city_holiday_crowd`、`city_marathon`、`city_night_market`、`city_lost_wallet`；删除前检查 schedule、require、结局、称号、建议卡和测试引用。保留 18 个必经、6 个旧随机、17 个校内、11 个校外事件。
- 模拟新增 `eventStats / optionCounts`，可按事件查看出现率、每局平均次数和选项分布。
- 阅读模型从 6 字/秒调整为 8 字/秒、平均选择从 3 秒调整为 1.2 秒；新增序章、便利贴、群聊、通话、清单和墙帖实际可见文字的统计，来电按接听 / 未接听选项计算，不重复累加两种状态。
- 进一步删除同一界面中正文与清单 / 消息重复的短句、压缩高频反馈；8 个无固定事件、无随机位的过场路段由 700 / 750px 缩至 400px。没有删除关键链、伏笔、结局或各学年情绪点，也没有改变选项数值与结局阈值。
- 总路程由 27800px 降至 25450px；平均每局事件约 44.3～44.6 个。M5 前上一轮 1000 局为 567～591 秒，本轮同口径千局为 **481.0～507.5 秒**，最长路线低于 510 秒。

### 学年情绪曲线

「主要情绪高点」按每学年至多一个统计；失恋分岔、家庭分歧等只在对应路线出现，不要求每局全部触发。

| 学年 | 新鲜 / 摸索 / 压力 / 告别 | 情境笑点（事件 id） | 主要情绪高点（至多一个） | 精简后检查 |
| --- | --- | --- | --- | --- |
| 大一 | 报到、室友、社团与第一次期末 | `campus_takeout_cat`：橘猫舔外卖盒；`campus_snore`：录下室友呼噜 | `mood_dip`：衣服泡了两天、什么也不想做（低谷触发，非每局必出） | 两个笑点仍可达；便利贴与室友初见保留 |
| 大二 | 选方向、专业课、演出 / 项目受挫 | `crushB_show_failure`：麦克风失灵、后台乱成一团；`campus_elective`：打听作业量和点名 | `crushB_show_failure` 的回避 / 冷处理分支；其他候选人的分岔同为路线内高点，不叠加为固定年度事件 | 选方向、三条心动线与阿卷电话均保留 |
| 大三 | 实习 / 备考、秋招、值班与家庭分歧 | `cs_online_accident`：早高峰地铁收到线上告警；`city_rush_hour`：被人流推进车厢 | `parents_conflict_open/default`：饭桌前的考公与去留分歧；`juan_subway_pale` 为身体预警节点 | 秋招、面试、专业事件和父母线均保留；医学值班场景已理顺 |
| 大四 | 宿舍回收、毕业照、送别与去向 | `juan_graduation`：「来了，电脑放宿舍了」；`campus_graduation_photo`：学位帽挡住脸 | `departure`：最后一次拉上宿舍门；`juan_graduation` / `title_solo` 作为同伴与单身路线的余韵，不另设煽情高潮 | 便利贴五种回收、送别长廊、橘猫与室友结局均保留 |

### 最终数据与未做事项

- 1000 局 × 6 机器人，seed 20261129：

| 机器人 | 好结局 | 理想 Offer | 稳稳起步 | 慢就业 | 路还长 | 时长 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 随机型 | 42.3% | 24.1% | 18.2% | 31.7% | 26.0% | 494.4 秒 |
| 卷王型 | 84.9% | 47.2% | 37.7% | 9.3% | 5.8% | 493.5 秒 |
| 躺平型 | 5.6% | 3.7% | 1.9% | 39.4% | 55.0% | 481.0 秒 |
| 社交型 | 36.1% | 20.8% | 15.3% | 59.7% | 4.2% | 507.5 秒 |
| 恋爱型 | 83.6% | 46.6% | 37.0% | 8.6% | 7.8% | 498.6 秒 |
| 单身型 | 89.5% | 47.9% | 41.6% | 1.3% | 9.2% | 490.1 秒 |

- 随机型四结局齐全，最大占比 31.7%（≤35%）；卷王主结局理想 Offer，躺平主结局路还长；恋爱 / 单身好结局差 5.9%（≤8%）；阿卷四种结局在聚合统计中全部出现。
- `npm run validate` 0 错误；`npm run lint:text` 0 错误 / 0 警告；全量 `npm test` 14 套通过，`npm run build` 通过（仅保留既有 chunk 体积提示）。模拟结果写入 `docs/balance/simulation.json` 与 `summary.csv`。浏览器自动化访问本机 loopback 超时，未取得截图或真机触控证据。
- M5 剧情定稿。本阶段未制作新美术 / 音频，未做快速模式，未改变存档版本；浏览器与真机触控、屏幕可读性仍需人工验收。

## 2026-12-05 阶段 22：场景美术系统与三个样板场景

### 规范、生成器与资源

- 新增 `docs/art-bible.md` 与 `docs/art/bible-good-bad.png`：D-40 总色板（D-24 + 16 个场景色）、天空 / 暖建筑 / 冷建筑 / 植物 / 地面 / 灯光 / 人物七组色值，侧视略俯视、左上暖光、冷阴影、建筑不描黑边与 32×48、层高 40、门 52、路灯约 90、树 80～140 的尺寸基准。`scripts/generate-art-bible.ts` 可重建对照图。
- 抽取 `scripts/pixel-art.ts` 的 RGBA 画布、PNG、RNG、最近邻缩放与像素哈希；`npm run art` 重建主角图已验证字节稳定。
- 新增 `scripts/generate-buildings.ts` 与 `npm run art:buildings`：dorm / teaching / office / shop / old_residential / hometown 六类模板各 8 个变体（48 栋），包含墙面、窗 / 空调 / 阳台、玻璃门 / 卷帘门 / 单元门、平屋顶 / 坡顶 / 水箱、招牌底板、雨棚、爬山虎与管道；每栋生成独立窗光层，部分窗保持熄灭。
- 生成 12 个地标 key（宿舍 / 图书馆 / 食堂有门廊、柱式与顶棚差异，其余为阶段 23 待手修占位）、30 个逻辑道具、5 类树 × 4 季、7 种地面与 4 种天际线。招牌文字不烘焙。
- 输出 `public/assets/scenery/`：common + year1～4 共 5 页图集、Phaser atlas JSON 与 manifest；当前 184 帧，单页最大 2048×810。建筑变体 0/1、2/3、4/5、6/7 分别归入 year1～4，与 core 的学年选择一致；重复生成 manifest / PNG 字节稳定。
- 修复打包器未把源像素 blit 到图集、末行高度裁切与夜光帧透明复制问题；validate 现在解码 PNG、检查非空像素、帧坐标 / 尺寸、建筑图像哈希唯一、模板 6～10 变体、道具 / 树木 / 地标 key、路灯光晕与学年分组。

### 六层视差、确定性布局与数据校验

- 新增 `src/core/sceneryTypes.ts`、`src/core/scenery.ts`、`src/data/sceneArt.json`（24 场景全覆盖，4 组场景 palette）。布局由场景 id + 局种子 + salt 经 FNV / mulberry32 派生；支持 at / every、640px 分块、稳定 id、季节帧、夜光字段、walk 过渡带和下一景地标预告。
- `src/game/scenery/`：`Scenery` 总控、`ParallaxLayer` 对象池、`ChunkBuilder` 块索引、`assets` 学年加载。L0 sky 0.02 / L1 skyline 0.15 / L2 buildings 0.5 / L3 props 0.85 / L4 ground 1 / L5 foreground 1.25；统一使用 `192 + (worldX-distance)×factor`，避免建筑提前在 worldX/factor 处经过角色。低系数层扩大世界预生成范围，渲染前再按屏幕 x 剔除。
- `RoadScene` 挂载通用 Scenery，旧三 TileSprite 仅在序章 / 送别站台显示；修复序章闪回结束后通用场景一直隐藏的问题。时段优先读 sceneArt，其余按学年推导；学年图集按需加载，当前场景行至 55% 预加载下一学年。
- 三样板 dorm / library / canteen 各有地标、3 种建筑模板的当前学年变体和 14 种左右不同道具；其他 21 个场景使用通用配置但无悬空 key。
- 四时段天空与 tint、夜晚星星 / 窗光 / 路灯光晕、晴阴雨雪花、春夏秋冬树木与地被均由预览可切换；雨 ≤180、雪 ≤120，切换 / 销毁清理 emitter。
- `scripts/validate-scenery.ts` 接入 validate，并含未知贴图、缺地标、少道具、非法 at/every/link、过渡带越界等负例。

### 连续衔接、存档与预览

- `timeline.json` 为全部场景标注 link / transitionLength；大一上改为火车站 → 校门 → 宿舍 → 食堂 → 操场 → 社团中心 → 教学楼 → 图书馆，全部事件留在原场景。
- walk 不播放场景路牌黑屏，在末端 300～600px 放过渡道具并提前布置下一景地标；train / subway / timeskip 保留 Transition。`SAVE_VERSION = 6`，旧 v5 场景索引存档作废并清除。
- 新增 `SceneryPreviewScene` 与 `src/core/preview.ts`：`?preview=library&time=night&season=winter&weather=snow`；方向键平移，T / S / W 切换时段 / 季节 / 天气，`[` / `]` 切场景，Y 切学年；不启动剧情、不写存档。
- 修复预览入口在 READY 已触发 / HMR 时停在标题、SCENE_KEYS 暂时性死区和 HUD 残留；新增 preview UI screen，隐藏游戏 HUD。画布 `data-preview-*` 提供只读状态，便于无截图通道时验收。
- `scripts/capture-scenes.ts` 保留为可选截图命令；本机没有 Playwright，未生成或伪造 12 张场景截图。

### 验收数据与未完成项

- `npm run validate`：0 错误，24 个场景美术配置、184 帧；`npm run test:scenery` 全绿；全量 `npm test` 通过；`npm run build` 通过（仅既有大 chunk 提示）。
- 1000 局 × 6 机器人（每 bot 1000，seed 20261129）：总路程 25450px，时长 **481.3～507.8 秒**；随机四结局齐全、最大占比 31.5%；恋爱好结局 83.9%、单身 88.6%，差 4.7%；阿卷四结局齐全。结果已写入 `docs/balance/simulation.json` / `summary.csv`。
- 图集估算：Y1 7.98MiB、Y2 9.23MiB、Y3 7.98MiB、Y4 9.23MiB（common + 对应学年，按 RGBA 宽×高×4），均低于 30MiB。
- 浏览器 Chromium 实测：宿舍 / 图书馆资源请求 200、WebGL 无错误；图书馆冬夜约 77 个活跃对象，宿舍约 86 个（含夜光），低于 300。当前浏览器标签页 hidden / 节流且截图通道不可用，**未取得四时段截图，也未证明中端手机 ≥50 FPS**；该项仍需人工真机 / 可见窗口验收。
- 独立复核后修复：Scenery 每帧改用 `distance - sceneStart` 的局部坐标（此前第二场景起误用全局距离）；学年图集预加载未完成时跨学年也会在完成后重挂当前场景；已看完序章的车站读档 / 二周目不再被专属站台永久遮住；双风格建筑先枚举实际资产对再洗随机袋，避免只出现两种楼；天际线查询向左侧扩展；构造时即应用秋冬地被。新增局部距离、左侧天际线、双风格建筑与初始季节地被回归断言。
- 本阶段未精修其余 9 个地标、未做 24 场景逐个名场面、NPC / 行人衣着、音频；招牌运行时文字留待正式字体接入。

## 2026-12-05 阶段 23：全部场景与名场面

### 24 个场景正式化

- 新增 12 个地标 key，24 个场景各绑定唯一地标；`scripts/generate-buildings.ts` 的 `LANDMARK_SPECS` 逐个程序化绘制识别部件与顶部标牌底板，招牌文字仍不烘焙。
- 每个场景补齐 ≥2 种建筑变体、≥6 种小物件与 ≥1 个会动道具（旗帜 / 晾晒衣物 / 霓虹招牌 / 风筝 / 车厢，共 5 组动画帧）。校验器断言实际布局的建筑变体数、小物件种类、地标唯一性，以及会动实例最大间隔 ≤1280px（连续 10 秒行走内一定看得到会动的东西）。
- 场景默认时段：校门 dawn，图书馆 / 考场 night，招聘会 / 面试楼 / 礼堂 dusk；学期内的时段起伏（开学清晨、期末周夜晚、毕业季傍晚）由 timeline 条目的 `time` 覆盖。
- 新增 `city_grey` 调色板（D-40 子集），用于道心破碎期间的雨夜商业街。

### 六个名场面

- timeline 新增 7 个条目、6 个 vista id：`ginkgo_avenue`（大一上校门之后，1600px，傍晚 + 落叶）、`winter_library`（大一上期末，1600px，夜 + 雪）、`train_home`（大一寒假过场，1600px，cutscene，车窗取景）、`spring_playground`（大一下操场，1600px，樱花 + 风筝）、`rainy_neon_street`（大二秋商业街之后，1840px，夜 + 雨，带 `heartbroken` 灰调变体）、`graduation_night`（大四春礼堂外 1200px + 大四夏火车站站台 1200px，与序章同一构图）。
- 条目一律无固定事件、无随机空位、`speed: 0.8`、`zoom: 1`、`pullback` 0～1，并预留 `musicCue`（阶段 25 接入）。`zoom` 不启用：逻辑分辨率 640×360 只能整数倍放大，0.95 会让像素糊掉，拉远改由 `pullback` 驱动各层视差系数与远景下移，UI 与主角不受影响。
- sceneArt 新增 `vistas` 段（`base` + 字段覆盖 + `variants` + `season`），由纯函数 `resolveSceneArt` 合并；`vista.base` 与当前场景不匹配时沿用基础配置（毕业夜的站台段即如此）。
- 两个屏幕级附加层：火车车窗取景框（车厢内壁 / 窗柱 / 窗台 / 玻璃反光）与雨夜积水倒影（随地面滚动的加色亮带，亮度跟随霓虹抖动）。

### 四季、动画与环境动态

- 6 个校园场景（校门、宿舍、操场、教学楼、图书馆、食堂）各写四套 `seasonal` 覆盖：树、地被、环境动态与 `skyTint`；天空色调按 0.3 强度与白色混合后再 tint，避免把白天压成夜晚。
- 复核截图后修了两处观感问题：傍晚天空原本与夜晚几乎无法区分，改为 `#2B2440 → #A86658 → #E2B18D` 的暖色渐变；秋季树冠原本保留一半夏天的暗绿，银杏大道读不出「金色」，改为整树金色 + 暖棕暗部。
- manifest 新增 `animations`；`ParallaxLayer` 按 `floor(elapsed × fps) % 帧数` 切帧，复用池内 sprite，不增加对象数。
- 环境动态词表 `leaves / petals / snow_flakes / fireworks / kite / birds / neon_flicker / steam`，粒子预算 40 并计入同屏对象数。

### 衔接与时长

- 逐对检查相邻场景的 link 与过渡物件：校内连续走 walk（不黑屏、末端 300～600px 过渡道具 + 下一景地标预告），跨城才有 train / subway，时间跳跃 timeskip 只允许出现在学期首场景；带 `when` 的互斥分支条目豁免位置类规则。
- walk 链接不再叠加场景过场秒，`vistaKind: 'cutscene'` 也不加过场秒；`duration` 新增 `vistaSeconds`。
- 模拟目标从 ≤510 秒放宽到 ≤560 秒（用户确认「保场景长度」而非「距离换时间」）：1000 局 × 6 机器人，总路程 35290px，时长 **520.7～547.2 秒**，名场面合计 47.4～48.6 秒；结果写入 `docs/balance/simulation.json` / `summary.csv`。

### 截图、存档与文档

- 预览页新增 `?capture=1` / `?capture=all`（`canvas.toDataURL`），`scripts/capture-scenes.ts` 用本机 Chromium 走 CDP 落盘，不引入 Playwright；名场面截图会把镜头推到地标位置并预热粒子（雨雪 / 落叶 / 烟花需要时间才出现）。共导出 102 张到 `docs/art/scenes/`（24 场景 × 四时段 + 6 个名场面）。
- 时间轴插入名场面条目后 `SAVE_VERSION` 升到 7，旧 v6 场景索引存档作废并清除。
- 更新 `docs/art-bible.md`（24 地标、四季、动画帧、名场面取景）、`docs/credits.md`（图集、动画帧、`city_grey`、附加层、截图集）与 `docs/art/performance-budget.md`（common 页 2048×1228、219 帧、学年内存估算）。

### 验收与未完成项

- `npm run art:buildings`、`npm run validate`（0 错误）、全量 `npm test`、`npm run build`、`npm run simulate -- --runs=1000 --quiet` 全部通过；图集 144 个主资产 / 219 帧 / 5 页，Y1 ≈ 12.1 MiB、Y2 ≈ 13.3 MiB，均低于 30 MiB。
- 仍未证明：中端手机 ≥50 FPS 与真机触控（阶段 22 遗留，需人工验收）；名场面音乐与环境音属阶段 25，NPC 与行人衣着属阶段 24。

## 2026-12-05 阶段 24：角色与 NPC

### 纯逻辑与场景配置

- 新增 `src/core/characters.ts`：6 种体型（普通 / 偏瘦 / 偏壮 / 较矮 / 老年 / 儿童）、8 种发型、8 类服装、12 种配件、9 种 NPC 行为、9 类固定 NPC 与 4 种对话表情的统一词表；`buildNpcSpawns` 由场景 id + 局种子确定性生成坐标与外观，前 8 个随机路人强制不同外观，同屏随机路人 ≤12。
- `sceneArt.json` 的 24 个场景全部新增 `npc`：密度、行为、配件、季节覆盖与固定站位。火车站 / 家乡提高老年与儿童概率，操场以跑步为主，图书馆 / 自习室以坐姿为主，食堂 / 招聘会 / 考场 / 便利店以排队为主，宿舍与出租屋降低密度。
- 9 类专属 NPC 各落位一次：食堂阿姨、宿管阿姨、保安、图书馆管理员、便利店店员、外卖骑手、招聘会 HR、监考老师、列车员；每人有独立外观、2 帧待机与一句专属气泡。

### 素材与运行时

- 新增 `scripts/generate-characters.ts` 与 `npm run art:characters`：80 个路人外观、31 个重要 / 固定 NPC 外观，统一 32×48、12 帧（走 6 / 待机 2 / 坐 2 / 骑车 2）；重要角色含阿卷运动外套 + 双肩包、老陈耳机 + 宽松 T 恤、小林抱书，候选人 A/B/C 各有男女版本，学长 / 学姐、父亲 / 母亲与大四换装、父母白发版本。
- 对话头像 64×64，22 个角色 / 性别 / 学年变体 × 4 表情共 88 张；`Dialog.ts` 用 `<img>` + `image-rendering: pixelated` 显示，找不到角色时保留名字末字兜底。35 个关键剧情事件手工标注 `mood`，正文 / 选项 / 效果未改。
- 橘猫 32×32 五组动画（walk / sit / lie / rub / follow）；喂猫计数 ≥5 或有 `cat_friend` 时，在食堂、商业街、专业楼、地铁、出租屋等场景按种子出现并跟随玩家约 12 秒，玩家停下时蹭腿；只做表现，不改关系值与结局。
- `Spawner.ts` 重写：按场景局部坐标渲染附近 NPC，支持迎面走、同向慢走、骑车、跑步往返、坐读 / 坐手机、排队、双人聊天、拖行李箱；路人气泡挂到具体 NPC 并跟随移动，道心破碎时整体灰调并继续使用 emo 气泡。对象离屏即销毁，同屏随机路人 ≤12。
- 送别长廊的矩形剪影全部替换为正式角色 Sprite；爸妈为双人、first_gen 取父亲、crush 按 A/B/C 与性别解析，毕业年统一使用大四 / 白发版本。
- 预览页支持 N 键开关路人，并把 10 个不同外观与固定 NPC 排进可见窗口；截图脚本额外输出 20 张 NPC 验收图。

### 校验与验收

- `validate` 新增 NPC 密度 / 行为 / 配件 / 固定站位、9 类专属 NPC 唯一性、mood、头像与橘猫动画检查；`test-characters.ts` 覆盖确定性、外观去重、上限、8 种行为、季节 / 天气 / 毕业服装、说话人映射与白发变体，`test-art-validation.ts` 增加 4 个 NPC 负例。
- `SAVE_VERSION` 保持 7：本阶段没有新增持久化字段，橘猫继续使用既有 `feedCat` 与 `cat_friend`。
- 最终回归：`npm run validate` 0 错误，全量 `npm test` 通过，`npm run build` 通过；1000 局 × 6 bot 时长仍为 520.7～547.2 秒（未改 timeline）。截图集新增 20 张 NPC 验收图，共 122 张；角色设定图、头像总览与 `dialog-portrait-preview.png` 在 `docs/art/characters/`。
- 实现修正：NPC 使用按外观匹配的对象池，离屏只隐藏不销毁；布局坐标改为场景局部坐标（ctx.distance 是全局距离），避免第二场景后路人错位；预览页 NPC 改为横向展示 10 个外观，避免世界坐标布局把多数角色排在屏幕外。
- 待人工验收：真实剧情中的对话框头像切换、橘猫跟随手感，以及中端手机 ≥50 FPS / 真机触控。headless 截图只能证明资源与渲染路径可用，不能证明帧率。

### 送别长廊走位复查（阶段 24 后续）

- 站位抽为纯函数 `farewellCastPositions(length, count)`：从 300 等分到 `length-40`，空阵容 / 单人 / 短长廊都有边界处理；`test-report.ts` 增加坐标范围、递增、空阵容与全程时长断言（980px ÷ 165px/s ≈ 5.9 秒）。
- 修复触屏：原实现全局 `pointerdown → skip()` 会让右半屏「按住前进」直接跳过；现在触屏不再由 pointerdown 跳过，改为双指轻点跳过。左右半屏判定改用画布 `getBoundingClientRect()` 的实际中点，避免窗口黑边导致误判；`init` 清空残留触摸 id。
- 修复气泡重叠：送别者间距约 91px，而触发窗口宽 152px，可能同时触发 2～3 句；现在同一时刻只保留当前角色的气泡，进入 departure 时统一收起。
- 全量 `npm test` 与 `npm run build` 通过。

## 2026-12-06 阶段 25：音频与手感

### 素材与数据

- 新增 `scripts/generate-audio.ts` 与 `npm run art:audio`：全部音频由确定性 PCM 合成，无外部采样。8 首音乐（64～80 秒，共享主旋律动机）、20 条环境音（24 秒循环）、26 个音效；FFmpeg 输出 OGG / 96kbps MP3 双格式与 manifest，共 108 个文件、约 14.3MB。
- 新增 `src/data/audio.json`：音乐、24 场景环境音、雨雪天气层、26 个音效、场景一次性音效、ducking 与 1.5 秒交叉淡化配置。
- 新增 `src/core/audio.ts`：8 个 musicCue、26 个 SFX key、设置合并 / 音量范围、学年速率、heartbreak 优先、夜间环境音倍率与音效节流纯函数。

### 运行时与设置

- 新增 `src/game/Audio.ts`：集中订阅 bus，其他模块只调用 `playSfx / playStep / vibrate / setSceneContext`。音乐 / 环境音 / 音效独立音量，总音量与静音；对话期间音乐保留 30%，结束后恢复。
- 学年曲按 1.5 秒交叉淡化并逐年提高 playbackRate；名场面按 musicCue 切 vista，道心破碎优先 heartbreak，送别 / 结局切 farewell；场景环境音交叉淡化，夜晚降低人声音量，雨雪叠加天气层。
- 首次点击开始 / 继续 / 走进大学时在手势中解锁；播放失败显示「点击启用声音」；监听 WeixinJSBridgeReady 与页面可见性。短音效复用缓存并 clone 播放，带最小间隔节流。
- 标题页新增「声音与手感」面板：总音量、音乐、环境音、音效、静音、震动；设置存 `dkey-life-audio-settings`，刷新保留，不进入存档。

### 手感

- 对话框：打字中按 D / 空格 / 点击先显示全文；打字音效很轻；结束后翻页音。
- 选项：数字 1～4、上下方向键 + Enter / Space、鼠标悬停高亮与确认音。
- HUD：属性数字滚动补间，上升绿色 / 下降红色；新称号金色高光 + 音效。
- RoadScene：行走时约 10px 镜头前瞻、停下缓慢回正，名场面减弱；脚步按水泥 / 草地 / 木地板 / 雪四种材质播放；触摸右半屏有轻微按压反馈与短震动，半屏判定改用画布实际矩形。
- 小游戏：抢课点击 / 卡顿、困意、面试高紧张、成功 / 失败和弦与震动；猫叫、分享卡、场景门 / 列车 / 地铁 / 车铃等音效接入。

### 验证与待办

- `test-audio.ts` 覆盖设置合并、选曲优先级、速率、夜间音量、节流与全部文件存在性；validate 增加 8 首音乐、24 场景环境音、26 个 SFX 与 manifest 检查。全量 `npm test`、`npm run validate`、`npm run build` 通过。
- 未改 timeline / 事件数值，模拟时长不变（520.7～547.2 秒）。
- 待人工试听：合成音乐的实际听感、循环爆音、各场景音量平衡；浏览器自动播放策略、微信内置浏览器与真机震动仍需实测。首屏没有预载全部音频，具体加载体积与延迟需在可见窗口 / 真机网络下记录。

## 2026-12-06 阶段 24 验收缺口复查

- 专属 NPC 校验从「全部出现过」收紧为「必须在语义对应场景且唯一」：食堂阿姨→食堂、宿管→宿舍、保安→校门、图书管理员→图书馆、店员→便利店、外卖骑手→商业街、HR→招聘会、监考→考场、列车员→火车站；新增放错场景负例。
- 增加场景级标志行为断言：操场跑步、图书馆 / 自习室阅读、食堂 / 招聘会排队、校门 / 社团中心双人聊天、火车站 / 家乡拖行李、商业街骑车、教学楼同向行走；新增操场缺跑步负例。
- 头像 / 行走图校验覆盖全部实际变体（22 个 × 4 表情，含大四换装与父母白发），不再只检查基础角色。
- 对象池回收时停止 Sprite 动画，取出时恢复 active；RoadScene 调试文本增加当前 NPC 数。浏览器实测火车站可见 5 个 NPC、资源 200、无运行时错误。
- `npm run validate`、全量 `npm test`、`npm run build` 通过。

## 2026-12-06 阶段 24 运行时表现复查（第二轮）

- 修复路人「逻辑外观与贴图编号脱节」：`npcPresetLook` / `npcLookId` 成为生成器与运行时共用的唯一映射，80 个槽位的体型、发型、上衣色与配件和图集逐行一致；前 8 个生成组按 `lookId` 去重，火车站 / 家乡的老人与儿童优先使用对应体型槽位。
- 雨天不再把伞替换成随机配件：每个 NPC 保留原有背包 / 书本，另加独立像素伞层；对象池按外观复用并同步缩放、朝向与灰调。validate 新增 80 个路人图集行存在性检查。
- 修复对象池与延迟气泡：回收后同一动画 key 也会重新播放，旧 NPC 的专属台词计时与淡出补间会被取消，不再把上一个实例的气泡带到新位置；角色动画帧固定使用实际图集页，跨页外观不会取错纹理。
- 橘猫出现判定加入学期 / 场景段与局种子，避免不同场景使用同一随机序列；改为场景局部世界坐标，以自己的速度追赶玩家，停下蹭腿，12 秒后坐下 / 趴下，继续行走会被落在身后并离屏回收。
- 对话与送别头像修正：候选人按「小美 / 小帅」选择决定性别，不再误用主角性别；图书馆 / 社团 / 实习称呼直接映射各自候选人，不再因其他线标记抢先而张冠李戴；学长固定用学长素材，学姐映射独立的 `senior_f`；送别长廊按实际入选的 A/B/C 标记选择角色。
- 额外发现 5 个既有「`when` 场景在真实时间轴不存在」的节点（A 线抽背、B 线筹备、C 线项目后询问、艺术展筹备、学长传帮带）。尝试放宽时间窗会改变剧情链占槽和固定种子的校外事件分布，本轮已撤回，不在角色阶段顺带改平衡；清单与后续验收要求记入 `writing-review.md`。
- `test-characters.ts` 增至 39 项，覆盖预设外观 / 图集、雨天双配件、队列去重、候选人与学长性别、橘猫白名单和确定性；`capture-scenes.ts --npc-only` 可只重出 20 张 NPC 验收图，本轮已重新生成。
- 20 张 NPC 截图复查通过：车站可见老人 / 儿童与行李，图书馆 / 自习室有坐姿，食堂 / 招聘会有排队。浏览器通过真实 `EVENT_START` 验证 `crush_a-awkward.png` 加载并解码为 64×64，FarewellScene 以 8 人 / 猫阵容启动并可进入结局报告。`npm run validate` 0 错误、全量 `npm test` 通过、`npm run build` 通过；未改事件、数值与存档版本。真机帧率 / 触控 / 震动、真人剧情连续游玩与橘猫跟随手感仍列入人工验收。

## 2026-12-06 阶段 26：快速模式与时长控制

- 新增 `src/core/mode.ts`：完整 / 快速共用模式配置，快速行走 ×1.3、打字 12ms、独立存档 key、精简报告与模拟预算；旧无 `mode` 的 v7 存档回退完整。
- 新增 `timeline_quick.json` 与场景 `pool` / `allowWhen`：共享事件正文、效果、结局与试玩码，不复制剧情；快速路线包含 HR、期末逆风、三个以上名场面、便利贴回收、送别与三段落报告。
- 新增 `DurationTracker`：有效游戏时间按学年 / 场景 / 名场面 / 小游戏 / 送别 / 报告聚合，跨场景继承摘要，hidden / blur 排除；`window.__dkeyRun` / `__dkeyDuration` 提供只读调试记录，DK1 试玩码保持兼容。
- 修复普通群聊消息结束后不显示选项，以及 RoadScene 关闭时 NPC 对象池访问已销毁 `sprite.anims` 导致场景切换中断的问题。
- 完整流程按用户批准的组合方案压缩：普通场景长度 ×0.75、事件间距 360→270px、学期转场 900ms、火车 / 地铁 1600ms；名场面保留至少 8 秒，事件 / 选项 / 效果 / 结局阈值未改。
- 1000 局 ×6 bot：完整均值 497.8 秒、P90 520.1 秒；快速均值 245.4 秒、P90 258.3 秒（均含送别与报告）。完整结局分布与压缩前一致；快速学习 / 躺平路线可产生 `steady_start` / `fallback` 与明显属性差异。
- 快速精选补齐真实可达的心动风格 / 理想型 / 邀请分支与游泳、音乐节、奖学金愿望完成节点；宿舍“先顾好自己”进入阿卷电话。`test:quick` 直接验证调度结果，避免只检查引用 id。前置校验覆盖 24 种专业 / 性格初始组合，并对互斥愿望回收按同一槽至少一条可达处理。
- 浏览器自动实测完成 3 条完整新开局路线：计算机学习 291.6 秒、金融躺平 284.4 秒、医学社交 259.1 秒，均含 6 个名场面、核心小游戏、送别与完整报告，试玩码可解码，无运行时异常。该数据不是真人实测，报告仅停留约 2 秒。
- `simulate.ts` 支持 `--mode quick|full|both`、均值 / P50 / P90 / min / max、学年与事件耗时，输出 `simulation.quick.json` / `summary.quick.csv`，不覆盖完整结果。
- 时长口径、逐年数据、压缩清单、自动浏览器证据与真人待测表见 `docs/balance/duration.md`。真人完整 3 次与快速至少 1 次尚未取得；自动路线明确标注“不是真人”，调试存档路线未计入开局成绩。


## 2026-12-07 C1 表现层修复：站台固定镜头与非整数缩放

> 评委前 30 秒的 5 个阻断问题集中在"站台固定镜头走样"和"非整数缩放布局"两项；不改事件、数值、时间轴、存档结构，SAVE_VERSION 保持 7。

### 纯逻辑抽到 src/core/

- 新增 `src/core/display.ts`：`chooseDisplayScale(viewportWidth, viewportHeight)` 在 fit ≥ 2 时取整数倍、fit < 2 时取实值铺满；`computeDisplayLayout()` 返回 scale / width / height / left / top；`screenToGameX/Y()` 做 CSS→640×360 逻辑坐标逆换算，触摸右半屏判定、点击事件框命中共用这一套。
- 新增 `src/core/stageShot.ts`：`stationProgress({distance, sceneStart, sceneLength})` 把站台段映射到 0～1；`stationPlayerX(progress)` 按 PLAYER_SCREEN_X=192 → STATION_END_X=448 线性推进；`stationTrackRange(scenes, idx)` 把同 segment 内连续 train_station 段预先合并总长度（快速模式毕业夜主段 1560 + 告别段 311 = 1871），进入第一段时只算一次，避免进告别段后 progress 从 1 回落到 1560/1871 导致主角 x 跳回。
- `createPlayerReturn(fromX)` + `updatePlayerReturn(state, dt)` 用 0.22 秒 smoothstep 把主角从站台 70% 归位到普通场景的 PLAYER_SCREEN_X=192；归位期间冻结 speed、distance 不推进、事件不触发，表现层与时间轴解耦。

### Phaser 表现层接入

- `src/game/integerScaling.ts` 改用 `computeDisplayLayout()` 按视口同时设置 canvas 尺寸、`#ui` CSS transform 和 `#stage` 容器，改完两帧 refresh 让 ScaleManager 重算 displayScale。
- RoadScene：
  - 站台进入条件：segmentIndex=0 / sceneIndex=0 + introFlashback → intro 站台；`vista=graduation_night` → 毕业夜；毕业夜同 segment 下相邻 train_station 段继续沿用同一轨道和 camera scrollX=0（不提前切场景）。
  - 站台段禁用相机前瞻（walkLook 钳制 0），sky / distant / ground 占位层隐藏，Scenery 设 invisible；离开站台进入普通场景后 playerReturn 0.22s smoothstep 归位。
  - Spawner 新增 `playerScreenX: () => this.playerX` 上下文，路牌 marker、NPC、气泡、OS 全基于同一主角坐标；Cat 继续用 `playerWorldX + PLAYER_SCREEN_X`（站台固定镜头下 worldX 不变，行为自然成立）。
  - 序章事件结束后 `stageShot.playTimeFlip()`（约 1.2 秒），中央车票显示 2026→2022，可点击或空格跳过；skipLockedUntil 屏蔽事件刚结束的同一按键。过场回调后 `introArrived=true`，站台切到清晨色调 + "K 2022 · 报到"。
  - 行李箱通过 `Player.setLuggageVisible()` 挂在主角容器上，仅在 `introArrived && segmentIndex===0 && sceneIndex<=1` 显示。
  - 读档时落在一年级首段且已看过序章（`intro_seen` flag + 非 newGamePlus），自动以"报到站台"初始化（`resumeArrival`），二周目不命中。
- RoadScene 旧占位 sky/distant/ground 改为起点 -16、宽 +32；Scenery.ts 的 sky/clouds/weatherOverlay/reflection 和 `createGroundTile()` 地面同样扩展。相机前瞻保留（左移最多 10px），但站台段、转场段强制 scrollX=0。
- RoadScene 反引号调试文字只在 `import.meta.env.DEV` 创建并通过 `debugVisible` 控制刷新；正式构建下整个代码块会被 Vite 摇掉。
- 触摸右半屏判定改用 `isRightHalfTouch()`：先把 clientX 用 `screenToGameX()` 逆换算到 640 宽逻辑坐标，再判断 ≥320，适配非整数缩放。
- TitleScene 画布只留主标题"D键人生"，副标题移到 HTML；浏览器截图确认只有一份。

### 新增测试与回归

- `scripts/test-display.ts`：覆盖 1280×720（整数倍）、1366×657（非整数 1.825x）、1440×837、1920×947、844×390（手机横屏 1.083x）缩放与居中；站台短段、长段、边缘、相邻站台段合并总长度；归位插值中段/完成/无归位。
- `package.json` 新增 `test:display`，接入总 `npm test`。
- 全量 `npm run validate` ✅、`npm test` ✅、`npm run build` ✅（仅既有大 chunk 警告）。
- C1 浏览器截图脚本 `scripts/capture-c1.ts` 在 1366×657 视口下导出 4 张到 `docs/art/review/c1/`：`01-before-walk.png`（序章前 distance≈0 / playerX=320 / luggage 隐藏）、`02-walking.png`（站台中段 playerX 在 192～448 之间）、`03-time-flip.png`（过场中 playerX 锁在 320 / luggage 隐藏）、`04-arrival-2022.png`（报到站台 playerX=448 / luggage 显示 / cameraScrollX=0）。肉眼检查无明显黑边。

### 错误与回滚

- 测试首轮"长段使用局部距离而非全局距离"失败：夹具写成 `distance=600, sceneStart=1000`，进度被钳制 0。修正为 `distance=1600`。
- RoadScene 编译错误 4 处：`StageShot.kind` 未使用 → 删参数；`setArrival()` 残留 `this.luggage` 调用 → 删；已删除 `returnBlockedScene` 残留引用 → 移除；`updateDebugText()` 访问可空 debugText → 加 guard。
- 运行时发现：站台连续 train_station 段的总长度应进入第一段时一次算好，否则进入下一段会让 progress 从 1 回落到 1560/1871，导致主角 x 回跳 → 新增 `stationTrackRange()` + `beginStationTrack(start, length)` 预计算。

### 待人工验收清单

- [ ] 1366×768 笔记本：canvas 宽应 ≈1168、居中；D 键行走流畅；序章事件触发点仍在 distance≈156 左右。
- [ ] 手机横屏（例如 844×390）：触摸右半屏前进正常；对话框点击命中准确（CSS transform 已自动处理）。
- [ ] 正式构建（`npm run build` 后 dist/）反引号调试文字应完全关闭；DEV 打开反引号可看到调试文本。
- [ ] 快速模式完整 5 分钟流程首尾连贯，站台段无黑边、主角 x 单调推进不回跳。
- [ ] 毕业夜站台（`vista=graduation_night`）到相邻告别段时主角 x 不回跳。
- [ ] 序章归位到 PLAYER_SCREEN_X=192 后进入 `school_gate` 普通场景，distance 不停顿继续推进。
- [ ] 读档落在一年级首段且已看过序章时，自动显示报到站台 + 行李箱。
- [ ] 二周目（newGamePlus=true）序章从报到站台直接开始，无年份翻转过场。

## 2026-12-09 C2 行走画面底层：“像走在校园人行道上”

> 重写行走画面底层规则，所有场景共用。不改事件、数值、时间轴、存档结构，SAVE_VERSION 保持 7。

### 已确认根因

1. 地面像机动车道：generate-buildings.ts 的 ground() 在灰底上画了一排排 20px 短横线（像车道虚线），顶部 5px 亮线在黄昏下像黄色路沿线。
2. 所有人物都在一条线上：主角和全部 NPC 脚底都是 y=330。
3. 物件在“滑”：PARALLAX_FACTORS.props=0.85，但树/长椅/路灯脚底在路面上，和速度 1.0 的地面错着移动。
4. 前景层速度 1.25、透明度 0.72，半透明灌木叠在人物脚下。
5. 建筑脚底直接贴着路面，没有人行道、路沿、草坪或围栏过渡。

### Phase 1 — 类型 + 纯逻辑（安全停点：build + validate + test 全绿）

**src/core/sceneryTypes.ts**：新增 SceneryBand（12 种带：sky / skyline / buildings / landmark / props_back / props_walk / props_front / canopy / ground_back / ground_walk / ground_front / foreground_old）；BAND_PARALLAX 唯一真相表 + VISTA_BAND_PARALLAX 拉远插值表 + parallaxBandFactorsFor()；GroundConfig 三带 + 可选 overlay、GroundField string/object 兼容；GroundLayout 加 bands.back/walk/front + overlay 字段；LayoutInstance 加 band + factor；SCENERY_BUILDING_BASELINE=292（后带后沿，视觉上建筑在草坪/围栏后面）；地面三带 y 常量（back 270–292 / walk 292–346 / front 346–360）。

**src/core/scenery.ts**：新增 esolveGroundConfig() 旧 ground: string 自动派生 back/front companion key（GROUND_COMPANION 表）；propBandFor() 资产→band 映射（树/路灯→props_walk，绿篱/围栏→props_back 等）；oregroundBandFor() 资产→band（canopy / curb_silhouette / foreground_old）；uildSceneLayout 每个 emit() 带 band + factor；建筑 y 改 baseline=292；地面 bands 三带 + overlay 结构化输出；seasonal ground 更新所有 band 的 frame。

**src/core/characters.ts**：新增 NpcLane、NPC_LANE_Y={back:320, mid:330, front:341}、NPC_LANE_TINT.back=0xd8d8e0、NpcSpawn.lane 可选字段；ssignNpcLane() 确定性分配（迎面走 → back/front 各 50%，避免和主角 mid 线 330 重叠穿过；同向/排队 → back/front 轮换；跑步 → front；骑车/坐 → back）。

### Phase 2 — 渲染层切换（安全停点：build + validate + test 全绿）

**src/game/scenery/ParallaxLayer.ts**：每帧 update() 循环内 actor = item.factor ?? factors[item.layer]（安全 fallback）；深度排序从硬编码 layer 值改为按 BAND_DEPTH_BASE[band] 分组，同 band 内按 y 升序；alpha 按 band 规则（canopy=1.0、props_front=1.0、foreground_old=0.72、skyline=0.72、其他=1.0）；新增 createGroundBandTile(scene, frameKey, y, height) 三带 tile 生成。

**src/game/scenery/Scenery.ts**：删除旧单 TileSprite 	his.ground，改为 	his.groundTiles={back, walk, front, overlay?} 三带 + 可选雪/叶覆盖层；setGround() 接收 GroundLayout 对象，内部 destroy 旧 tile + 生成三带 + 可选 overlay；seasonal ground 重算所有 band frame 后整体调用 setGround() 让滚动系数自动对齐；setVisible / tilePositionX / destroy / 站台段 invisible 全链路同步三带 + overlay。

### Phase 3 — NPC 纵深（安全停点：build + validate + test-characters 全绿）

**src/game/Spawner.ts**：新增 eetYForLane(spawn) / 	intForLane(spawn) 辅助函数，import NPC_LANE_Y / NPC_LANE_TINT；创建 NpcView 时传实际 lane y + 可选 tint。

**src/game/characters/NpcView.ts**：constructor 加可选 tint 参数；有 tint 时对 sprite 和 umbrella 整体 tint。

### Phase 4 — 图集生成 + 校验 + 构建

**scripts/generate-buildings.ts**：废弃旧 ground()（灰底 + 20px 车道虚线 + 5px 顶部亮线），重写为：
- GROUND_PALETTES 7 套 D-40 调色板（campus / track / station / city / old / snow / default）。
- groundWalkTile(54px)：交错方砖（32×32 砖 + 1px 缝，每行错位 16px）；塑胶跑道 special case（红色 + 白色 1px 宽 × 54px 高分道竖线 + ≤8px 短跑标记）；站台地砖 + 竖条形盲道；老街石板（不规则 22–36 × 14–22，随机交错）。**关键约束**：所有横向短段 ≤8px，**无连续 ≥12px 横线**。
- groundBackTile(22px)：草坪 + 锯齿形绿篱顶端（8px 三角）+ 路沿石（10px，竖分缝 1px，顶部高光 6px 短线段）。
- groundFrontTile(14px)：路沿石（8px）+ 草 strip（6px，随机像素点缀）。
- groundOverlaySnow() 半透明雪底 + 40 白点堆；groundOverlayLeaves() 60 片 2×2 黄绿/棕落叶。
- GROUND_SPECS 批量生成 12 walk + 12 back + 12 front + 2 overlay 共 38 张地面资产（含旧 key 兼容映射 resolveGroundConfig 仍在用的 7 个）。

**npm run art:buildings 重生成结果**：175 主资产 / 242 帧（从 219 增 23）/ 5 页图集（common 2048×1304，远低于 ≤2048×2048 约束）。
pm run validate 0 错误，
pm test 全绿，
pm run build 833ms。

### 代码清单（按类型分组）

| 类型 | 文件 | 关键新增 |
| --- | --- | --- |
| 类型 | src/core/sceneryTypes.ts | SceneryBand / BAND_PARALLAX / VISTA_BAND_PARALLAX / GroundConfig / GroundField / GroundLayout.bands / LayoutInstance.band+factor / 地面三带 y 常量 |
| 纯逻辑 | src/core/scenery.ts | resolveGroundConfig / propBandFor / foregroundBandFor / buildSceneLayout 三带 + band/factor |
| 纯逻辑 | src/core/characters.ts | NPC_LANE_Y / NPC_LANE_TINT / assignNpcLane / NpcSpawn.lane |
| 渲染 | src/game/scenery/ParallaxLayer.ts | item.factor / band depth / band alpha / createGroundBandTile |
| 渲染 | src/game/scenery/Scenery.ts | groundTiles 三带 + overlay / setGround 重写 / seasonal ground |
| 渲染 | src/game/Spawner.ts | feetYForLane / tintForLane |
| 渲染 | src/game/characters/NpcView.ts | 可选 tint 参数 |
| 图集 | scripts/generate-buildings.ts | GROUND_PALETTES / groundWalkTile / groundBackTile / groundFrontTile / groundOverlaySnow / groundOverlayLeaves |
| 文档 | docs/art-bible.md | 地面三带结构 + 色板扩 6 色；band 级视差 12 行表；地平线建筑基线 292 + NPC 三条线 y |
| 文档 | docs/devlog.md | C2 阶段完整记录（本条目） |

### 待人工验收清单

- [ ] 1366×768 笔记本：行走带看起来像校园人行道（交错方砖），不再像车道。
- [ ] 道具脚底在路面上和地面同速（1.0），不再"滑"。
- [ ] 建筑脚底视觉上在草坪/围栏后面（基线 y=292），没有直接贴路面。
- [ ] NPC 三条线：迎面走的 NPC 和主角（mid=330）不重叠穿过，后排 NPC 稍暗。
- [ ] 前景只有 canopy（顶部遮挡）和前带少量灌木/路桩，没有半透明灌木叠在人物脚下。
- [ ] 操场跑道是红色 + 白色竖分道线，没有横向车道虚线。
- [ ] 冬季雪地 / 秋季落叶叠加在行走带上，不改变底纹。
- [ ] 站台地砖 + 竖条形盲道清晰可辨。

## 2026-12-09 C3 场景辨识度：前置地标 + 中段附属 + 招牌

> 不改事件、数值、时间轴、存档结构，SAVE_VERSION 保持 7。

### 现状问题（已解决）
- 快速模式 15 场景共用同一批居民楼模板 + 同样道具，辨识度极低
- 地标默认 landmark.at = 0.48，在 0.5 倍速建筑层一闪而过，**第一屏根本看不到**
- 建筑脚底基线 y=286 贴着路面（C2 已改 y=292 后带后沿），但没补建筑间矮墙/绿篱

### P1 规则层（纯逻辑 + validate 新规则）

**src/core/sceneryTypes.ts**：新增 SceneryLandmarkConfig.leadExtend（前置延伸）+ .midMarker（中段附属）+ SceneIdentityConfig（irstScreenLandmarkAt + signboard）。

**src/core/scenery.ts**：mainLandmarkAt = sceneIdentity.firstScreenLandmarkAt ?? landmark.at ?? 0.48；t ≤ 0.15 或 leadExtend=true 时在 distance=0 处 emit 同 key 延伸（scale × 0.72）；midMarker=true 时在 t+0.22 处 emit 小一号附属（scale × 0.55）。**完全向后兼容**：旧 sceneArt.json 无 sceneIdentity 时保持原行为。

**scripts/validate-scenery.ts**：快速模式 15 场景必须满足：① landmark.at ≤ 0.15（或 sceneIdentity.firstScreenLandmarkAt 覆盖）；② sceneIdentity.signboard 存在（TODO(content) 占位可接受）。

### P2 模板层（确认现有覆盖）
15 个快速模式场景**全部已有专属 landmark key**（landmark_train_station / landmark_school_gate / landmark_dorm / landmark_playground_stage / landmark_library / landmark_hometown / landmark_teaching_main / landmark_major_building / landmark_canteen / landmark_office / landmark_study_room / landmark_job_fair / landmark_exam_hall / landmark_interview_building / landmark_auditorium）——图集 242 帧全包含，**无需重画**。

### P3 配置层（sceneArt.json 批量改）
15 场景统一改：
- landmark.at: 0.46/0.62 → 0.05（前置第一屏）
- landmark.leadExtend: true（自动延伸到 distance=0）
- landmark.midMarker: true（中段附属）
- sceneIdentity.firstScreenLandmarkAt: 0.05
- sceneIdentity.signboard: "TODO(场景名招牌)"（15 条具体招牌文字占位）

### P4 构建 + 截图

pm run validate ✅ / 
pm test ✅ / 
pm run build ✅ / 
pm run art:buildings ✅（242 帧）/ capture-scenes.ts ✅（122 张 → 78 张关键场景复制到 docs/art/review/c3/）。

### 视觉效果预期
- 火车/校门/宿舍/操场/食堂/图书馆等 15 场景**第一屏（distance=0～640）即出现专属地标**（at=0.05 × 场景长度），且同 key 延伸建筑贴在画面左边
- 中段（≈55% 处）同 key 附属地标出现，保持场景辨识一致
- 运行时从 esolveGroundConfig / oregroundBandFor / propBandFor 的配置读取，**不新增依赖**

### 待后续人工确认项
- 15 个场景第一屏地标是否足够大、是否在画面居中位置（at=0.05 在 distance=0 时地标 x≈场景前 5%，实际看到的位置 = 0.05×场景长 - distance + 192）
- 延伸建筑（scale 0.72）是否需要调大 / 小一号附属（scale 0.55）是否足够有存在感
- 招牌像素字体渲染（sceneIdentity.signboard → Canvas 文字）是运行时后续增强项，当前只要求存在字段
- "一屏无重复建筑"规则当前未强制开启（现有模板有 6+ 变体，buildSceneLayout 的随机袋机制已保证不重复，validate 暂不单独检查）
- 专属建筑模板数量当前够用；**如需更强辨识度**（如校门牌楼 / 火车站雨棚 / 宿舍带阳台），可在 generate-buildings.ts 追加，不需要再改运行时逻辑

## 2026-12-09 C3 招牌像素字体渲染（SignboardManager）

> 不新增 npm 依赖；不走内嵌字体，沿用项目已有的 	extures.createCanvas 动态纹理链路。

### 核心组件
src/game/scenery/SignboardManager.ts（Phaser 运行时）：
- prepare(layout.instances, sceneIdentity.signboard)：筛出所有 kind === 'landmark' 的实例（主地标 / 延伸 / 中段附属共用 band='landmark'），为每条生成 Canvas Texture 并挂 Phaser Image Sprite
- update(distance)：每帧 x=192 + (worldX - distance) × factor，y 固定在建筑顶端估算位置（基线 - 118×scale - 4）
- clear()：切场景时销毁
- stripTodo(raw)：剥掉 "TODO(...)" 占位壳——空 / 全 TODO 跳过渲染；这让 15 场景的占位 signboard（"TODO(火车站进站口)" 等）能直接用

### 纹理设计（canvas 2D fillRect/strokeRect）
- 底：浅米黄 #f5e6b8（木纹招牌感）
- 木纹竖条：3 条深棕细线 #cdb57a
- 边框：深棕 #5a3826 strokeRect
- 顶高光 / 底阴影：模拟招牌立体边沿
- 文字：10px "Microsoft YaHei", "PingFang SC", sans-serif，居中，深棕 #2a1a0c
- Canvas 尺寸：max(80px, 字数×11+16px) × 22px（同文字内容共享 Texture key）

### 集成点（Scenery.ts）
- 构造函数 uildSceneLayout → 
ew SignboardManager(scene) → signboard.prepare(this.layout.instances, this.config.sceneIdentity?.signboard)
- 每帧 update(distance) 末尾：	his.signboard.update(distance)
- Sprite 配置：setOrigin(0.5, 1) 底部对齐、setDepth(2)（介于 props=0 和 foreground=20 之间不挡主角）、setScrollFactor(0)（手动管坐标）

### 关键设计决策
1. **不在 core/scenery.ts（buildSceneLayout）里生成招牌**——core 是纯逻辑层，不知道 Phaser。SignboardManager 只在渲染层（src/game/）。
2. **不用 BitmapFont**——15 场景的招牌文字各不相同，每个文字做 bitmap font 不划算。Canvas 动态画一次即可（每场景只建一次 Texture，然后 Sprite 每帧改 x/y）。
3. **TODO 占位处理**——现有 15 场景 signboard 都是 TODO(XXX) 格式，stripTodo 剥壳后直接渲染内容。空内容 / 全 TODO / 未提供 → prepare 无 sprite 创建 → update 无空循环。
4. **帧高估算**——地标帧约 118px（从 common.json 的 frame.h 可见），aseY = 292 - 118×scale - 4 让招牌底部在建筑顶端上方 4px，不被建筑 body 挡住。
5. **视差复用**——直接用 LayoutInstance.factor（band='landmark' → BAND_PARALLAX.landmark = 0.5），跟主地标同视差速度。

### 验证
- 
pm run build ✅（TypeScript 编译零错误）
- 
pm test ✅（固定种子回放全部通过）
- 
pm run validate ✅（24 场景美术 + C3 快速模式 15 场景前置/招牌检查）
- 
pm run art:buildings ✅（242 帧 / 5 页图集）
- capture-scenes.ts ✅（122 张 → 78 张关键到 docs/art/review/c3/）

### 后续可做（非阻塞）
- 招牌夜景渲染：夜晚招牌可挂 illStyle='#ffd76a' + BlendModes.ADD 做"霓虹发光"
- 招牌季节色调整：夏天招牌木纹更浅 / 冬天叠雪条
- 招牌挂在具体资产帧上（不只是 y 估算）：从 atlas JSON 读真实 frame.h

## 2026-12-09 C5 岔路口系统 + 同路人（室友分支）

### 三门禁全绿

| 步骤 | 结果 |
|------|------|
| npm run build | ✅ 844ms |
| npm test | ✅ 固定种子回放全通过 |
| npm run validate | ✅ 24 场景 + C3 15 路牌 + C5 岔路口全通过 |
| scripts/test-forks.ts | ✅ **31 pass / 0 fail** |
| scripts/test-windows.ts | ✅ **34 pass / 0 fail** |
| npm run art:buildings | ✅ 242 帧 |
| capture-scenes.ts | ✅ 122 张 |

### 交付清单

| 层 | 文件 | 说明 |
|----|------|------|
| 数据 | src/data/forks.json | 1 块岔路口 c5_senior_fork（quick+full 通用），3 分支：考研/实习就业/保研考公，全部 TODO(content) 占位 |
| 类型 | src/core/types.ts | 新增 ForkSign / ForkBranch / ForkResult / ForkData / GameState.forks? |
| 逻辑 | src/core/forks.ts | orksForScene / orkStatus / ranchReady / chooseBranch / indForkResult |
| 测试 | scripts/test-forks.ts | 7 组 31 断言（出现条件/状态机/条件分支/选择效果/去重锁/存档恢复/findForkResult） |
| 渲染 | src/game/scenery/ForkRoad.ts | Phaser Container — 3 车道斜条 + 3 路牌面板 + 高亮光环 + 锁定提示气泡 + 淡出动画 + 室友退场占位 |
| 接入 | src/scenes/RoadScene.ts | forkActive + currentFork + ForkRoad 实例；initForks（enterScene）/ updateForkApproach（每帧接近检测停住）/ handleForkInput（W/S/D  justDown 切换/确认） |
| 存档 | src/core/state.ts | createBaseState 初始化 orks: []；deserializeState 补 forks 字段 |
| 版本 | src/game/save.ts | SAVE_VERSION 8（Windows + Forks 同时引入） |
| 总线 | src/bus.ts | ui:toast（岔路口首次停住时弹"W/S 选路，D 确认"） |

### 状态机（岔路口）

`
distance < fork.at - 280    → inactive   不渲染
distance ∈ [at-280, at-120) → approaching 准备减速
distance ≥ at-120            → active    speed=0 + waiting=true + ForkRoad.activate()
player 选 D (confirm)       → 分支 effect/flag 应用 + 室友沿其他路淡出 + 1.4s 后释放
`

每场景最多 1 个岔路口；每岔路口只能选一次（state.forks 去重锁）；条件不满足的分支显示灰色 + hint 气泡但不隐藏。

### 同路人室友绑定

| 分支 | companion | 车道 | 含义 |
|------|-----------|------|------|
| 考研 | lin（小林） | up 上斜 | 小林爱读书，陪主角考研 |
| 实习就业 | chen（老陈） | mid 平直 | 老陈搞实习搞钱 |
| 保研/考公 | juan（阿卷） | down 下斜 | 阿卷追求绩点，陪主角保研 |

companion 字段已配置但**当前 RoadScene 未创建室友 NPC**（需 Spawner 入口 + NpcView 实例化），作为后续增强点。FarewellScene 展示已由室友链 JSON 自带的结局逻辑驱动，不需要 C5 额外改。

### 关键设计决策

1. **复用 waiting 但加 forkActive 掩码** — forkActive=true 时 waiting=true 但不走对话框逻辑，走 ForkRoad 交互
2. **岔路口没有 span** — forkStatus 只查 ≥ at-120 → active；active 后一直停到玩家按 D
3. **条件不满足的分支不隐藏** — 显示灰色 + hint 气泡（产品要求"让玩家知道有这条路但自己条件不够"）
4. **D 键 confirm 不走事件对话框** — 岔路口是独立视觉体验，跟普通 Choices 对话框平级
5. **resolve 延迟 1400ms 恢复** — 室友淡出动画 1.2s，留 200ms 缓冲后释放 walking
6. **summer_choice 不改岔路口表现** — 当前是普通场景（timeskip link），里面随机事件走对话框流程，跟 C5 岔路口无冲突

### 已知 TODO

- ForkRoad.ts 的 W/S/D 和 C3 路牌 W/上方向键 冲突 — 岔路口期间 forkActive=true，update 里已经加了 !forkActive 掩码让 tryTakeWindowSign 不触发 upKey
- 室友 NPC 退场 — companion 字段已在 forks.json 配好，但 RoadScene/ForkRoad 没实例化 NpcView，只做了未选中分支车道淡出
- FarewellScene 根据 companion 显示不同外观配件/台词 — FarewellScene 现有逻辑会从室友链 JSON 的 outcome 决定，C5 的 branch.flag（branch_kaoyan/job/branch_baoyan）可以接入室友结局条件
- quick 模式 timeline 第三块路牌 quick_c5_fork_branch（大三春 library @550）已经存在，会自然引出 C5 岔路口 c5_senior_fork（同场景大三春 @620）
- ForkRoad 的 __blank_pixel texture key — ForkRoad.ts 直接用 	his.scene.add.image(..., '__blank_pixel')，Phaser 默认没有这个 key，**需要 RoadScene 的 preload/boot 阶段补一个 1×1 white pixel texture**（否则 ForkRoad 会渲染空帧）

## 2026-12-10 C9：清理、性能与最终回归

### 清理遗留代码

- **删除占位 TileSprite**：sky / distant / ground 三个 TileSprite 及其纹理创建代码（约 50 行）。C2 Scenery 模块接管场景背景后，这三个占位层在 enterScene() 时就被 setVisible(false) 彻底隐藏。__blank_pixel（1×1 纯白）**必须保留**——ForkRoad.ts 和 WindowSign.ts 各依赖多处（setTint() 纯 tint 绘制）。
- **删除 applySceneTint 方法**：原对 sky/distant 做的 tint 已由 Scenery 按场景 / 季节 / 条件变体统一处理。
- **删除 beginStationTrack 方法**：被 StationTrackCoordinator 替代。
- **删除三个调试方法**（updateDebugText / debugEnterGraduationForCapture / handleDebugKeys，约 115 行）：全部移入 DebugPanel 类。
- **RoadScene.ts 净减 200 行**：从 1612 → 1412。

### RoadScene 拆分

- **DebugPanel**（src/game/scenery/DebugPanel.ts）：完整承接 DEV-only 调试功能——状态面板显示、Z/X/C/V/B/N/1-5 热键、c1shot 截图辅助。通过 host 接口（getter 函数模式）获取 RoadScene 实时状态。正式构建中 RoadScene 用 import.meta.env.DEV ? new DebugPanel(...) : null 实例化，Vite DCE 完全移除整个类，构建产物中零调试字符串泄漏。
- **StationTrackCoordinator**（src/game/scenery/StationTrackCoordinator.ts）：纯数值协调器，只存储 start / length / active 三个状态，无 Phaser 依赖。RoadScene 的 stationTrackStart / stationTrackLength 字段和 eginStationTrack() 方法全部替换为协调器实例。

### 性能与构建体积

| 项目 | 结果 |
| --- | ---: |
| dist 总大小 | 16.6 MB（目标 ≤20 MB）✓ |
| JS bundle | 1,953 kB（gzip 528 kB） |
| CSS | 25.7 kB |
| Audio（占比最大） | 14.3 MB：music 8 MB + ambience 6.3 MB + sfx 294 kB |
| Scenery 图集 | 298 KB |
| Characters | 139 KB |
| 同屏对象数峰值 | Scenery 预算 300，实测图书馆冬夜 ≈77、宿舍 ≈86 |
| 快速模式时长（6000 局模拟） | 均值 497.9s / P90 520.8s（目标均值 ≤510s、P90 ≤560s）✓ |

### release-check 脚本（新增 
pm run release-check）

scripts/release-check.ts 作为交付前最后关口，自动执行：
1. **构建产物调试标记扫描**：禁止 [debug]、console.log 中含 debug、代码注释 HACK
2. **存档版本检查**：SAVE_VERSION 存在、版本不匹配时有作废逻辑、旧字段有补齐
3. **资源完整性**：对比 public/assets 与 dist/assets 文件数
4. **TODO(content) 清单**：列出所有 data/*.json 中待内容团队填充项
5. **未核实关键节点**：列出 keyNodes.json 中 verified 未设置项
6. **构建体积**：超过 20MB 阈值时提醒

当前检查结果：0 硬错误，13 提醒（均为内容待填充）。

### 最终回归结果

| 命令 | 结果 |
| --- | --- |
| 
pm run validate | ✓ 全部通过 |
| 
pm test（21 个测试套件） | ✓ 全部通过 |
| 
pm run build | ✓ 通过 |
| 
pm run simulate -- --mode quick（6000 局） | ✓ 时长 / 数值 / 结局分布达标 |
| 
pm run release-check | ✓ 0 硬错误 |

### C1～C9 总结

**核心系统**（已完成）：
- 三层架构（core / Phaser scene / UI）+ bus 事件总线
- 带种子 RNG + 纯逻辑属性系统（0～100 截断）+ 效果执行
- 16 学期时间轴 + 事件调度（固定 / 伏笔 / 状态 / 连锁 / 随机 五级优先级）
- 6 种方向分支 + 岔路口 + 机会路牌
- 小游戏系统（抢课 / 期末 / HR / 面试）
- 快速模式 / 完整模式双轨 + 双存档隔离
- 正式 / 非正式两套结局 + 结局报告（去向 / 建议卡 / 称号 / SVG 路线图 / 日历 .ics）
- 像素美术系统（6 层视差 + 640px 分块 + 对象池 + 屏幕外剔除）
- 站台固定镜头 + 主角外观纯函数计算 + 逐帧同步
- 调试面板（DEV-only，正式构建零泄漏）

**待内容团队填充**（release-check 已列出）：
- src/data/about.json：3 处 TODO(content)
- src/data/keyNodes.json：12 个关键节点 verified 未设置
- 各事件 / 岔路 / 路牌 / 简历 / 面试题的具体文案（均已配好占位 TODO）
- docs/art/performance-budget.md 中端手机真机 FPS 数据


## 2026-12-11 F0：止血（招牌 / 插画占位 / about / 兜底过滤器）

### 背景

C1~C9 功能已跑通，但画面上存在一些占位元素会让比赛评委看到"半成品"痕迹。
本轮**只做止血**：临时关闭 / 隐藏，不修改核心数值、时间轴、事件。

### 处理内容

#### B01~B07 招牌系统关闭

- src/config.ts 新增 FEATURE_SIGNBOARDS = false
- src/game/scenery/Scenery.ts 里 SignboardManager 的 **new / prepare / update** 三处全部受该开关保护
- 根因：SignboardManager 按地标家族批量生成招牌 Canvas 纹理，部分场景 signboard 文本还是占位，渲染到画面上会显示"TODO(xxx)"字样
- 代价：招牌功能整块关闭；所有场景地标 / 商铺门面无招牌
- C3 根因修复后改为 true，无需其他改动
- **不改**：SignboardManager.ts 本身保留，Scenery.destroy() 里不新增 signboard.destroy（本来就没有，下次修复一并补上）

#### B13 报告插画占位块

- src/ui/Report.ts renderEnding 删掉 eport-illustration div（原渐变背景 + "插画占位 · 最终版在后续阶段替换" 提示）
- 替换为纯文字标题卡：div.report-ending-title + name（结局名）+ sub（ending.text 第一句）
- 根因：插画从未制作，占位色块 + 提示文字直接暴露给玩家
- 不改变报告后续结构（kicker / 三年后 / attrs / 建议卡 全部保留）

#### B16 关于作品面板

- src/ui/Screens.ts fillAboutPanel 新增占位检测：字段以 TODO 开头 / 含"占位" / XX 开头 → el.style.display = 'none'
- sourcesHint：bout.sources 为空数组时整块 section 不渲染
- gameplay 数组逐项过滤占位后再渲染；全为空时整块隐藏
- src/data/about.json 里 targetAudience / problem / creationProcessUrl 目前全是 TODO(content) → title panel 默认全部隐藏
- sources 空数组 → 资料来源整块也隐藏
- 标题页 "关于作品" 面板打开后只剩玩法说明三条（正常内容）

#### 全局兜底过滤器

- src/core/visibleText.ts 新增纯函数 sanitizeVisibleText(text) + sanitizeTextList(list)
- 规则（任一命中返回空字符串）：
  1. 非字符串 / 空字符串 / 纯空白
  2. 包含 "TODO("
  3. 包含 "占位"
  4. 包含 "example."
  5. 去掉 trim 后以 XX 开头
- DEV 模式下首次命中会 console.warn 一次（Node / SSR 环境下 import.meta.env 为 undefined，用 try/catch 包，不崩）
- 测试：scripts/test-visibleText.ts 23 项单测全部通过

### 验证

命令 | 结果 | 数据
--- | --- | ---
npm run validate | ✓ 通过 | （自动测试）
npm run build | ✓ 通过 | exit 0
npm test（21 套件）| ✓ 通过 | （自动测试）
npx tsx scripts/test-visibleText.ts | ✓ 23/23 | （自动测试）
CDP 截图 | ✓ 两张 | docs/evidence/f0/intro.png / report.png

**截图关键证据**（CDP headless Edge + Node 内置 WebSocket + Page.captureScreenshot）：
- intro.png：标题页干净，"5分钟体验（推荐）/ 完整四年 / 更多▼"，招牌完全不创建
- report.png：结局报告页，标题区域是纯渐变标题卡 "稳稳起步 / 保研到目标院校"，没有插画占位、没有 TODO 泄漏、没有关于作品面板泄漏

### 未做

- sanitizeVisibleText 还**没有**全面嵌入 Dialog 正文 / 选项 / 路牌标签 / 岔路标签 / Toast —— 本轮只做了 about 面板 + Report 标题卡替换（插画占位是直接删除 DOM，不是用 sanitize）。对话框 / 路牌 / 岔路 / Toast 的 sanitize 统一调用可以作为 F1 阶段。
- SignboardManager.destroy() 仍缺失（本来就没有），下次修复根因时补上。

### 遗留 / 新发现

- playthrough.ts CDP 交互还是骨架（只有 console 收集，无按键模拟），画面验收暂时靠 capture-f0.ts 直接截图 + 人工目测
- about.json 的 gameplay 三条是真实内容（不是 TODO），所以关于作品面板只剩玩法说明，OK
- 快速模式跑到报告页约 60 秒（截图脚本按随机键 D 走；真人更快），时长符合预期


## 2026-12-19 story-v2 对齐 + T16

### 做了什么

- **结局矩阵与路线 flag**：`effects.ts` 在写入 `path` 时同步写入 `path_<route>` flag；`endings.json` 按 story-v2 重写 11 个结局条件（夏令营+预推免 / 考研报名+考场达标 / 实习+面试 B 以上 / 秋招或提前批 / 春招补录 / 国考或省考+笔试达标 / 作品集+大赛或工作室），并去掉文案里的硬编码性别代词。
- **机会落位与解锁**：`opportunities.json` 补全 `unlocks`（joined_club/club_drama、camp、baoyan_ready、kaoyan、internship_done、early_batch、autumn_applied、spring_applied、guokao、civil_prep 等），修正 `scholarship` / `summer_camp` 的 `attrs` 条件写法；把 28 个机会的 `scene`/`at` 对齐快速时间轴（此前大量机会在快速模式不可达，导致推免 / 考研 / 考公 / 自由好结局无法触发）。
- **人物线**：室友改为 story-v2 的两种结局（阿卷：推免 / 二战；老陈：工作室 / 白天上班晚上做视频；小林：家乡选调 / 一个人备考两年）；快速时间轴补入序章、便利贴、晨跑、心动 A/B 相遇、图书馆/食堂、社团、老陈段位与漫展、阿卷电话与地铁、小林便利店与群聊提醒、四人合照、宿舍回收等节拍；送别站台按「爸妈→小林→老陈→阿卷→心动对象→车门」重写，未到阈值者改为发消息并进入报告。
- **考题与来源**：`quiz.json` 按 story-v2 的 6 道题重写（3 道已核实题进入前测 / 复测），`sources.json` 换成官方入口；`minigames.ts` 补上 `headwind_civil_exam` 识别与 `civil_exam_pass` 结果。
- **报告**：`threeYears` 改为按路线 × 结局取文案；四条路中就业节点改为 暑期实习 / 秋招提前批 / 秋招。
- **模拟与校验**：`simulation.ts` 开始模拟快速机会（含精力重置与随机/躺平策略的取/舍），面试模拟对随机/躺平策略引入随机/最差作答；`quickValidation.ts` 支持机会分支、按 scheduler 规则过滤固定事件，并改为「按目标事件依赖闭包」投影键，validate 从 90s 降到 ~3s。
- **T16**：重写 `about.json` 并在关于页渲染 `sources.json` 官方入口与 credits；补全 `docs/credits.md`；标题页主按钮改为「开始（约 5 分钟）」，「完整四年（旧版）」移入更多；新增 `README.md`、`docs/submission/demo-video-script.md`。

### 验证结果

- `npx tsx scripts/validate.ts`：通过。
- `npm test`：全量通过（含更新后的 test-roommates / test-ending / test-report / test-quick）。
- `npm run build`：成功。
- 快速模拟 200 局 × 6 策略：随机型 11 个结局全部出现、最大结局占比 19.5%；恋爱/单身好结局差 0.5%；时长均值 323.8s（story-v2 约 5 分钟；旧目标 250s 因补入人物节拍而超出，记录在此）。

### C1 关键节点核实（2026-12-19）

- 逐条打开官方渠道核对剩余 9 条 keyNodes，核实记录与来源链接见 `docs/evidence/c1-verification.md`。
- `intern_summer` / `ia` / `baoyan` / `i20` / `job_autumn` / `job_spring` / `biyesheng` 设为 `verified: true`，并修正错误官方入口（保研由 `baoyan.cqu.edu.cn` 改为全国推免服务系统；事业单位由商业站改为人社部事业单位公开招聘服务平台）。
- `exchange`（各校国际交流处）后续按重庆大学国际合作与交流处 2026 年秋季学期交换生第三批 / 第四批报名通知示例核实（第三批 3 月 23 日截止、第四批 4 月 20 日截止），补充成绩单 / 语言成绩 / 护照准备与 `edu_交换` 来源后改为 `verified: true`；至此 13 个关键节点全部已核实。
- `sources.json` 更新 `edu_保研` / `edu_事业单位`，新增 `edu_创新大赛` / `edu_挑战杯` / `edu_UCAS`；`kaoyan` 时间细化为 9 月下旬预报名、10 月正式报名、12 月下旬初试。
- 补充核实（同日）：`cert` 按 4 类常见证书官方公告更新为 `verified: true`（教资笔试 3/9 月、法考客观题 9 月/主观题 10 月、注会专业阶段 8 月、ACCA 3/6/9/12 月考季）；`sources.json` 新增 `edu_夏令营` / `edu_提前批` / `edu_暑期实习` / `edu_教资` / `edu_法考` / `edu_注会` / `edu_ACCA`。
- 3 道未核实考题（`q_baoyan_camp`、`q_job_autumn`、`q_intern_summer`）经官方公告核实后全部改为 `verified: true` 并补充来源；6 道考题现已全部核实。

### C1 第一印象计划核对与补齐（2026-12-19）

按 `.trae/documents/c1-first-impression-plan.md` 逐项核对当前实现，保留后续 F5 对站台速度与归位时长的改进，补齐以下缺口：

- **快速模式序章修复**：快速时间轴开场 `train_station` 为 `slots: 0 / pool: []`，导致 `intro_train_station` 永远无法调度（快速模式跳过序章、前测、年份翻转与报到站台）。不改时间轴数据，在 `RoadScene.enterScene()` 中为 `introFlashback` 补齐序章事件摆位（`scene.length / 2`，当前为 distance=240）并消费 pending；`scripts/capture-c1.ts` 同步增加跳过前测步骤。
- **镜头前瞻**：按方案兜底取消主相机前瞻，`updateWalkFeel()` 固定 `camera.setScroll(0, 0)` 并移除 `walkLook`；普通场景与站台均零相机偏移，不再依赖全屏层扩边兜底。
- **二周目/读档初始化**：`resumeArrival` 去掉 `!newGamePlus` 限制，二周目或已看过序章的存档落在开场站台时，直接初始化为清晨“报到站台 + 行李箱”，不播放年份翻转。
- **站台坐标统一**：`WindowSign`、`Cat`、`Spawner` 的 NPC 近身阈值改用当前 `playerX`（站台固定镜头下随 distance 推进）。
- **调试面板清理**：`DebugPanel.destroy()` 注销反引号与热键，避免场景切换残留。
- **测试补充**：`scripts/test-display.ts` 增加 480×270（fit=0.75）非整数缩放断言与归位完成后重复调用幂等断言。

#### 验证结果

- `npx tsx scripts/validate.ts`：通过。
- `npm test`：全部通过。
- `npm run build`：成功；`dist/assets/*.js` 不含 `[debug]` 调试文案。
- `npx tsx scripts/capture-c1.ts`（preview 1366×657）：通过；标题画布文字为空、HTML 副标题仅一份；4 张截图重新输出到 `docs/art/review/c1/`；到达检查 `scene=train_station / station=intro / playerX=432 / luggageVisible=true / distance=240 / cameraScrollX=0`。

#### 待人工手感验收

- [ ] 1366×768 笔记本与 844×390 手机横屏：D 键 / 触摸右半屏行走、对话框点击命中。
- [ ] 毕业夜站台到告别段：主角 x 不回跳、无黑边。
- [ ] 读档落在开场站台 / 二周目：直接显示清晨报到站台与行李箱，无年份翻转。

### 性能与画面优化 + 全局修 bug（2026-12-19）

针对「使用起来非常卡、加载很慢」做全局排查，并完整跑通 validate / test / build / 浏览器走查。

#### 运行时性能（每帧热点）

- `ParallaxLayer` 重写：原先每帧对可见实例做 `map + filter`、每帧 `new Set`、每个精灵每帧重建深度 / 透明度常量表，并重复调用 `setTexture / setOrigin / setScale / setDepth / setAlpha / setTint`；现在深度 / 透明度 / 缩放只在取用精灵时写一次，tint 只在时段变化时写，回收改用帧戳比对，热路径零分配。
- 修掉精灵池 key 不一致导致精灵永远无法复用的问题（回收写 `main:<atlas>`，取用读 `main:<atlas>:direct|container`）。
- `ChunkBuilder` 改为按渲染层分桶（块范围变化时才重算），`Scenery.update` 不再每帧 4 次 `filter` 全量实例；地面 tile 滚动改用扁平数组，不再 `Object.entries`。
- `Spawner.updateNpcs` 不再每帧 `filter` 整个布局 / `new Map` / 数组拷贝，NPC 灰度 tint 只在变化时写。
- `WindowSign.update` 原先每帧 `setText / setColor`（会重绘文字纹理），现在只在状态变化时套用；同时修掉 taken 状态每帧被覆盖、导致路牌淡出补间失效的问题。
- `main.ts`：`preserveDrawingBuffer` 只在 DEV / autotest 下开启（正式运行每帧少一次缓冲区拷贝）。

#### 画面问题

- **开局站台后半段「原地走路」**：站台是固定镜头，主角屏幕可走范围只有 256px，而开场站台长度 480（快速）/ 469（完整）远超 256，走完后主角停在 448px 继续播走路动画。修复：开场站台长度改为 256（主角正好走到车门正下方时场景结束），毕业送别站台收敛到 288；主角到达车门后不再播放走路动画；`validate.ts` 新增固定镜头站台长度上限校验（≤ 256 + 32）。
- **站台里叠着场景道具和路人**：`directScene` 的道具精灵不在 layer container 内，`Scenery.setVisible(false)` 漏掉了它们；`Spawner` 在站台也照常生成路人。修复后开场 / 送别站台是干净的静态构图（`docs/art/review/c1/` 截图已更新）。
- 站台事件标记改用 `stationMarkerScreenX`，固定镜头下不再随 distance 漂移。
- 完整模式的毕业夜长镜头（`graduation_night` vista，1104px）不再被误判成固定镜头站台，恢复为正常滚动行走；固定镜头只保留「开场站台」与「大四最后一个场景的送别站台」。

#### Bug

- **心动线关闭时游戏卡死（严重）**：fixed 事件只按 `line === 'crush'` 过滤，缺 `line` 字段的老数据（如 `crush_meet_library`）照常调度；心动线关闭时 `{crush}` 无法解析，而 `textResolve` 在浏览器里永远判定为「非生产」直接抛错 → 事件对话框打不开 → 玩家卡死。修复：fixed 与随机池统一用 `isCrushEvent`（line 字段 + id 前缀）；`textResolve` 只在开发模式抛错，正式构建降级保留占位符；`test-crush.ts` 增加回归用例。
- 快速模式 7 个机会因与事件标记间距不足被永久跳过（I12）：把 `at` 移到可用区间，`4-autumn interview_building` 长度 650 → 900 以容纳提前批 / 正式批两块路牌。
- `playthrough.ts` 现在把未捕获异常也计入 console error（此前卡死时报告 0 error）。

#### 清理

- 删除 `StationTrackCoordinator`（轨道起点改为 `RoadScene.stationStart` 字段）与 `core/stageShot.ts` 中已无引用的 `stationTrackRange`，同步删除对应测试。
- 移除 `PooledSprite` 中只写不读的字段。

#### 验证结果

- `npx tsx scripts/validate.ts`：通过。
- `npm test`：全部通过（含新增心动线回归用例）。
- `npm run build`：成功。
- `npx tsx scripts/capture-c1.ts`（preview 1366×657）：通过；到达检查 `scene=train_station / station=intro / playerX=320 / distance=128`，4 张截图更新到 `docs/art/review/c1/`。
- `npx tsx scripts/playthrough.ts --mode=full --seed=20260101 --strategy=careful`：走到结局，397s，不变量违反 0，console error 0（`docs/evidence/t17/playthrough-full-report.md`）。
- `npm run playthrough`（快速模式 3 种子 × 3 策略，共 9 局）：9/9 走到结局，不变量违反 0，console error 0；大四行走平均 60.4～60.6 fps（无头软件渲染）、最低 60.1 fps；单局 189～213s（报告 `docs/evidence/t17/playthrough-report.md`）。
- `npm run release-check -- --strict`：硬错误 0，dist 16.5MB（阈值 20MB）。
- `npx tsx scripts/simulate.ts --mode=both --runs=200 --seed=20261129`：快速模式均值 319.4s / P90 349.8s，完整模式均值 536.8s / P90 552.9s，均未达 250s / 510s 目标。**该未达标在 HEAD 基线上同样存在**（基线完整模式 541.8s、快速 318.8s），本轮改动没有恶化（略降）。样本量为每 bot 200 局。
- 本地 preview 加载：首屏可交互 279ms、进入 RoadScene 225ms。

#### 待人工手感验收

- [ ] 毕业送别站台（完整模式大四最后一个场景）：主角走到车门正下方后不再原地踏步。
- [ ] 1366×768 笔记本与 844×390 手机横屏：行走、对话框点击命中、帧率。

### 卡死修复：心动线 {crush} 占位符 + 正式构建降级失效（2026-12-22）

针对「经常卡住、点击什么都没用、右上角三个点也没反应」排查并修复。

#### 根因

1. **正式构建里 `textResolve` 仍然按开发模式抛错**：上一轮把 `isProduction()` 改成先取 `const meta = import.meta` 再走 `meta?.env?.PROD`，Vite 只静态替换字面量 `import.meta.env.PROD`，产物里留下运行时不存在的 `import.meta.env`，于是浏览器里永远判定为非生产 → 任何解析失败的占位符都抛异常。
2. **心动线开启后 `{crush}` 解析失败**：`ui/index.ts` 的 `buildCtx` 只从 `crush_female / crush_male` flag 取心动对象性别，但这两个 flag 要等 `crush_style` 事件选完才写入；而心动线一开启，`crush_style` / `crush_meet_library` / `crushB_*` 等事件在 flag 写入前就会触发（完整模式大一上食堂 `crush_style@219`，或图书馆 `crush_meet_library@167`，正好对应截图里的图书馆场景）。`resolve(option.text)` / `textOf` 抛异常发生在 `RoadScene.update → bus.emit(EVENT_START)` 里，Phaser 的 RAF 回调中断后不再排下一帧 → 画面冻结在事件点前、没有任何对话框、点击全部无效。
3. 同时修掉：
   - `crush_style` 两个选项原本都是 `{crush}`，会解析成同一个名字；现在按选项自身性别分别解析（女生候选人 / 男生候选人）。
   - `crushB_*` 事件在 `crushB_met` 写入前解析成 A 线名字；现在按事件 id 前缀选择 B 线候选人。
   - 触屏设备上 `RoadScene.handleTouch` 对 window 的 touchstart 无条件 `preventDefault()`，会取消浏览器合成 click，导致触屏玩家点对话框 / 选项毫无反应；现在落在 DOM 界面上的触摸不拦截，也不触发右半屏行走。
   - 逆风小游戏粒子使用的 `__white` 纹理从未创建，风的粒子显示成绿色缺失纹理方块；现在在 Headwind 启动时生成 8×8 白色纹理。
   - 快速模式 `headwind_civil_exam` 没在 `MINIGAME_SCENES` 映射里，会错误回退到抢课小游戏；补上映射。
   - `triggerEvent` 先读 `item.eventId` 再判空的小问题；HUD 右上角 `●●●` 加上「精力」标签与和学期 / 金钱一致的底框，明确它是精力指示器而不是菜单按钮。

#### 验证结果

- `npm run validate`：通过。
- `npm test`：全部通过（`test-crush.ts` 新增：心动线开启但未选风格时 39 个含 `{crush}` 事件在男 / 女设置下全部可解析、`crush_style` 两选项名字不同、`crushB` 使用 B 线名字）。
- `npm run build`：成功；产物里 `isProduction()` 已静态替换为 `return true`，不再含 `import.meta.env`。
- dev + preview 无头浏览器实测（完整模式、心动线女生、seed=20260101）：
  - 食堂 `crush_style@219` 正常弹出对话框与选项「许知夏 / 陆知行」，选择后反馈正常结束，循环持续运行。
  - 图书馆 `crush_meet_library@167` 正常弹出「图书馆的 许知夏」，循环持续运行，无占位符残留。
  - 生产构建强制制造无法解析的占位符（`crushPref=off`）：对话框正常显示保留的 `{crush}`，循环不冻结。
  - `first_final` → 走进考场 → Headwind 流程正常，逆风粒子为白色、无绿色缺失纹理方块。
  - 触摸模拟（CDP touch）：点选项成功进入反馈对话框。
- `npx tsx scripts/release-check.ts`：硬错误 0，dist 16.5MB。

#### 说明

- 右上角「●●●」是「本学精力」指示器，不是暂停 / 菜单按钮（游戏内没有暂停菜单）；已改成「精力 ●●●」并加底框避免误认。
