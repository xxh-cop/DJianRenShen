# 开发日志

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
