# 内容管线说明（C4/C5/C6）

## 快速开始

```bash
npm run validate      # 数据校验：结构、引用、数量、条件、Lint
npm run lint:text     # 字数、禁用词、重复句
npx tsx scripts/lint-events.ts    # 属性语义启发式（警告级，人工复核）
npm run build         # TypeScript 编译
npm test              # 固定种子回放 + 单元测试
```

**严格模式：** 目前所有 lint/启发式都是 warnings，不阻断 build/validate。内容团队需要自己跑完整命令链确认没有 error 级问题。

---

## 事件（events/*.json, chains/*.json）

### 关键字段

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | ✅ | 全局唯一，含字母数字下划线 |
| `type` | enum | ✅ | `fixed`（固定摆位）/`random`（随机池）/`chain`（剧情链）/`payoff`（伏笔兑现） |
| `category` | enum | ✅ | 学习/社交/生活/搞笑/防坑/求职 |
| `title` | LocalizedText | ✅ | 对话框标题 |
| `text` | LocalizedText | ✅ | 事件正文；可以是字符串或字符串数组（最多 2 段两拍正文） |
| `speaker` | string | ❌ | 说话人 id（室友直接写 juan/chen/lin） |
| `mood` | enum | ❌ | 说话人表情 calm/smile/awkward/sad |
| **`where`** | string[] | ❌ | **C6-1 新增**：只在这些场景出现；缺省所有场景 |
| `when` | Condition | ❌ | 出现条件（年/学期/专业等） |
| `require` | Condition | ❌ | 前置条件（属性/标记/关系等） |
| `trigger` | Condition | ❌ | 状态触发（如心态过低） |
| `chainFrom` | string | ❌ | 上一个事件 id，连锁剧情 |
| `weight` | number | ❌ | 随机权重，默认 1 |
| `once` | boolean | ❌ | 是否只出现一次 |
| `options[]` | EventOption | ✅ | 最多 4 个选项 |

### EventOption

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | ✅ | 事件内唯一 |
| `text` | string | ✅ | ≤12 字 |
| `effect` | Effect | ❌ | 效果 |
| `feedback` | LocalizedText | ❌ | 选择反馈，≤30 字 |
| `tags` | string[] | ❌ | 复盘/报告用 |

### Effect

```json
{
  "attrs": { "study": 2, "skill": -1 },
  "money": 50,
  "flag": ["branch_job"],
  "counter": { "talk": 1 },
  "schedule": { "event": "payoff_example", "year": 3, "term": "spring", "scene": "library" }
}
```

### where 示例（C6-1）

```json
{
  "id": "dorm_lights_out",
  "type": "random",
  "category": "生活",
  "title": "卧谈会",
  "text": ["熄灯后的夜谈", "从八卦聊到未来"],
  "where": ["dorm"],
  "options": [...]
}
```

`where` 写了之后，scheduler 只会在匹配场景把这个事件放进候选池。伏笔（pending）到期时也会检查 where。

### LocalizedText（三种写法）

```json
"text": "单段正文（60 字以内）"
"text": ["第一段（≤60 字）", "第二段（≤60 字）"]
"text": { "default": "默认版本", "cs": "计算机专业版" }
"text": { "default": ["第一段", "第二段"], "cs": ["CS 版本一", "CS 版本二"] }
```

---

## 机会路牌（C4）

文件：`src/data/windows.json`（或类似）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | string | 唯一 |
| `at` | number | 场景内距离坐标（local distance） |
| `scene` | string | 场景 id |
| `label` | LocalizedText | 路牌文字（≤6 字） |
| `require` | Condition | 走到时是否显示锁定提示 |
| `effect` | Effect | 走进去的效果 |
| `flag` | string | 处理后写入 state.flags |
| `hint` | string | 锁定时提示文案 |

---

## 岔路口（C5）

文件：`src/data/forks.json`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | string | 唯一 |
| `year` / `term` | number / enum | 出现的学年学期 |
| `scene` | string | 场景 id |
| `at` | number | 场景内距离坐标 |
| `branches[]` | ForkBranch | 各条分支 |
| `modes` | string[] | 支持的模式（full/quick） |

### ForkBranch

```json
{
  "id": "kaoyan",
  "label": "考研",
  "require": { "attr": { "study": { "gte": 60 } } },
  "effect": { "attrs": { "mood": 1, "skill": 1 } },
  "flag": "branch_kaoyan",
  "companion": "lin",
  "laneHint": "up"
}
```

- `laneHint`：`up`（上斜 -14°）/`mid`（平直 0°）/`down`（下斜 +14°）
- `companion`：室友 id（juan/chen/lin），岔路口分开时沿对应路退场

---

## lint 规则说明

### lint-text（基础）

- 字数上限：text≤60、option≤12、feedback≤30、title≤16
- 禁用词：从 `docs/banned-words.txt` 读取
- 占位符：允许 `{name}` / `{crush}` / resume 里的 `{major}`
- 重复句：≥12 字重复只警告

### lint-events（启发式）

四条规则，全是 warning 级别：

| 规则 | 说明 |
|------|------|
| a. 回避语义加 exp/skill | 反馈含"躲/逃/不去/算了"等却加 exp 或 skill |
| b. 单选项效果超量 | 效果 |attr| 绝对值之和 >10 |
| c. 同事件选项同质化 | 所有选项效果完全相同 |
| d. 文案-效果错配 | 文案里没有效果属性的语义关键词（study→课/考/书，skill→项目/技能等） |

报告输出到 `docs/writing-lint-report.md`，按文件分组。

### validate（严格校验）

- 所有 JSON 引用指向存在的 id（场景/事件/专业/性格等）
- 快速时间轴里 fixed/pool 事件的 `where` 必须与场景匹配
- 伏笔目标的 year/term/scene/slots 合法
- 条件里的枚举值（path/romance/idealType/gender 等）合法
- 各池数量（必经 18、校内 15-20、校外 10-15 等）

---

## 数据结构版本

当前 SAVE_VERSION = 8，以下字段在 v7 之后新增：

| 字段 | 层级 | 说明 |
|------|------|------|
| `state.windows` | GameState | C4 机会路牌结果 |
| `state.forks` | GameState | C5 岔路口选择 |
| `state.crushPref` | GameState | C6 心动线设置，缺省 `'off'` |
| `GameEvent.where` | Event | C6-1 场景锁定 |
| `LocalizedText` string[] | Event.text | C6-3 两拍正文 |
