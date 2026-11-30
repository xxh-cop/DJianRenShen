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

