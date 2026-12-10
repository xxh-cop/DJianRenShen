# C6 剧情数据层 — 接入文档

> 本文档面向**开发者 / 内容团队**，说明 C6 各子系统如何接入既有代码、哪些字段新增、哪些接口签名变化、以及常见坑。
> 内容团队不需要跑 `npm run build` —— 跑 `npm run validate` + `npm run lint:text` + `npx tsx scripts/lint-events.ts` 即可。

---

## 接入总览

```
                        ┌──────────────────────────────────┐
                        │     Setup UI (Screens.ts)        │
                        │  新增 chip group: 心动线         │
                        └─────────────┬────────────────────┘
                                      │ bus.emit SETUP_CONFIRM
                                      │ payload.crushPref
                                      ▼
┌─────────────────────────┐  createBaseState   ┌────────────────────────────────┐
│  旧存档 / 新开局         │ ─────────────────▶ │     state.crushPref: 'off'    │
│  deserializeState       │                     │  缺省 off（不开启心动线）      │
└─────────────────────────┘                     └─────────────┬────────────────┘
                                                                │
                                                                │ conditions.check / characters.ts
                                                                ▼
                 ┌─────────────────────────────────────────────────────────────┐
                 │                        事件系统                             │
                 │  GameEvent.where?: string[]  ──▶  scheduler.isEligible()   │
                 │  GameEvent.text: string[]    ──▶  Dialog.ts 分段打字       │
                 │  LocalizedText: string[] / Record<string, string[]>          │
                 └─────────────────────────────────────────────────────────────┘
                                      │
                     伏笔到期 pending  │
                     (pending.scene   │  findIndex 先检查 where 再 splice
                      + where)        ▼
                 ┌─────────────────────────────────────┐
                 │      文案 Lint 链                   │
                 │  lint-text.ts (基础)  ← validate    │
                 │  lint-events.ts (启发式) ← 手动跑    │
                 │  docs/writing-lint-report.md        │
                 └─────────────────────────────────────┘
```

---

## C6-1 事件 where 字段

### 类型签名

```typescript
// src/core/types.ts
export interface GameEvent {
  // ... 原有字段 ...
  /** C6-1：只在这些场景出现；缺省表示所有场景都可能 */
  where?: string[];
}
```

### 调度器接入点

[scheduler.ts#L95-L106](file:///b:/work/DJianRenShen/work/src/core/scheduler.ts#L95-L106) —— `isEligible` 加一行 early return：

```typescript
const isEligible = (event: GameEvent, respectCategory: boolean): boolean => {
  if (!isPoolAllowed(event)) return false;
  if (!isRandomAllowed(event)) return false;
  if (used.has(event.id)) return false;
  if (event.once && state.seenEvents.includes(event.id)) return false;
  // ↓↓↓ 这一行是 C6-1 新增
  if (event.where && !event.where.includes(scene.scene)) return false;
  // ↑↑↑
  if (event.when && !scene.allowWhen && !check(event.when, state, rng)) return false;
  if (event.require && !check(event.require, state, rng)) return false;
  if (respectCategory && event.category === state.lastEventCategory) return false;
  return true;
};
```

### 伏笔接入点

[scheduler.ts#L114-L122](file:///b:/work/DJianRenShen/work/src/core/scheduler.ts#L114-L122) —— `findIndex` 里 where 检查在 splice 之前：

```typescript
const dueIndex = state.pending.findIndex((pending) => {
  if (pending.year !== state.year || pending.term !== state.term || pending.scene !== scene.scene) return false;
  const event = byId.get(pending.event);
  if (!event || !isPoolAllowed(event)) return false;
  // ↓↓↓ C6-1：where 不匹配直接返回 false，pending 保留（以后在正确场景触发）
  if (event.where && !event.where.includes(pending.scene)) return false;
  return true;
});
```

**重要语义差异**：fixed 事件不走 isEligible（scheduler 直接摆位），所以 where 不匹配的 fixed 事件**仍然会被调度**，但 validate 会报错提醒内容团队。这是有意的设计选择——fixed 事件由时间轴固定，内容团队写 where 时自己负责保证场景一致。

### Validate 接入

两个地方检查 where 引用：

| 文件 | 位置 | 说明 |
|------|------|------|
| `scripts/validate.ts` | 遍历 allEvents 时 | where 数组里每个值必须存在于 scenes.json |
| `src/core/quickValidation.ts` | 遍历快速时间轴的 fixed + pool | where 必须与当前 scene 匹配 |

### 测试覆盖

[test-where.ts](file:///b:/work/DJianRenShen/work/scripts/test-where.ts) —— 9 条断言覆盖：

| 场景 | 预期 |
|------|------|
| 无 where 事件 | 任何场景都能出 |
| where 匹配 | 正常出 |
| where 不匹配 | 不出 |
| where 多场景 | 数组里任何一个都能出 |
| fixed 事件 where 不匹配 | scheduler 仍摆位（validate 报错） |
| pending + where 不匹配 | pending **保留**在数组里，不被 splice |
| pending + where 匹配 | 被消费并调度 |

### 内容团队怎么用

```jsonc
// src/data/events/test.json
{
  "id": "dorm_lights_out",
  "type": "random",
  "category": "生活",
  "title": "卧谈会",
  "text": ["熄灯后的夜谈", "从八卦聊到未来"],
  "where": ["dorm"],          // ← C6-1
  "options": [
    { "id": "a", "text": "聊到深夜", "feedback": "室友们笑成一团" }
  ]
}
```

**什么时候该写 where？**
- 事件文案明显绑定某个场景（宿舍卧谈、图书馆占座、食堂偶遇）
- 不写 where = 所有场景的随机池都可能抽到，事件变得"泛用"

---

## C6-2 文案启发式

### 属性语义表

定义在 [Screens.ts#L21-L28](file:///b:/work/DJianRenShen/work/src/ui/Screens.ts#L21-L28)，供 lint-events.ts 导入使用：

```typescript
export const ATTR_SEMANTICS: Record<AttrKey, string[]> = {
  study: ['课', '考', '书', '作业', '自习', '图书馆', '成绩', '挂科', '复习', '课程'],
  skill: ['项目', '技能', '练', '工具', '作品', '代码', '实验', '比赛', '证书'],
  exp:   ['实习', '见', '见识', '社会', '实践', '外出', '尝试', '经历'],
  social:['聊', '朋友', '室友', '社团', '聚会', '认识', '人脉', '打招呼', '群'],
  mood:  ['累', '烦', '郁闷', '开心', '难过', '心态', 'emo', '躺平', '振奋', '焦虑'],
};
```

### 回避语义关键词

定义在 [lint-events.ts](file:///b:/work/DJianRenShen/work/scripts/lint-events.ts#L33)：

```typescript
const AVOID_KEYWORDS = ['躲', '装睡', '逃', '不去', '算了', '溜', '避开', '推掉', '请假', '旷课'];
```

### 四条规则

| # | 规则 | 条件 | 说明 |
|---|------|------|------|
| a | 回避语义+exp/skill | 反馈/选项文案含 AVOID_KEYWORDS，且 effect.attrs 里有 exp/skill 增加 | 矛盾提示 |
| b | 单选项效果超量 | effect.attrs 绝对值之和 > 10 | 效果太猛 |
| c | 同事件选项同质化 | 同事件所有 options 的 effect 签名完全相同 | 玩家选哪个都一样 |
| d | 文案-效果错配 | 效果里有的属性在文案里完全没出现对应语义关键词 | 可能对不上 |

### 运行

```bash
# 只跑启发式
npx tsx scripts/lint-events.ts

# 完整 lint（基础 + 启发式）→ 输出到 docs/writing-lint-report.md
npx tsx scripts/lint-events.ts | Out-File docs/writing-lint-report.md -Encoding utf8
```

### 当前报告

426 warnings（0 errors）。大量 mood 相关是误报——现有事件里 mood 经常用于通用状态变化（"+心态"），但 mood 语义关键词里偏负面情绪。人工复核后可能需要扩展 ATTR_SEMANTICS。

### 为什么 warnings 不进 validate 阻断？

产品决定：内容团队可能故意写"逃离实习+经验+1"（主角被迫旁观也算见识）——启发式只是提醒，不是规则。内容团队看到 warning 应该自己判断。

---

## C6-3 两拍正文

### 类型签名

```typescript
// src/core/types.ts
export type LocalizedText =
  | string                                   // 原样
  | string[]                                 // 两拍正文（最多 2 段）
  | Record<string, string | string[]>;       // 按专业版本
```

### resolveLocalized 扩展

[text.ts#L15-L30](file:///b:/work/DJianRenShen/work/src/core/text.ts#L15-L30) —— 新逻辑：

```typescript
export function resolveLocalized(text, state): string {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.join('\n\n');   // ← 数组 → 双换行拼接
  const picked = text[state.major] ?? text.default ?? ...;
  if (Array.isArray(picked)) return picked.join('\n\n'); // ← 嵌套数组也支持
  return picked;
}

// 新增
export function resolveLocalizedParts(text, state): string[] {
  const raw = resolveLocalized(text, state);
  return raw.split(/\n\n|\n/).map(s => s.trim()).filter(Boolean);
}
```

### Dialog.ts 分段接入

[Dialog.ts](file:///b:/work/DJianRenShen/work/src/ui/Dialog.ts) 重写了核心流程：

```
旧流程：showEvent(text, onDone) → startTyping → finishTyping → autoAdvance → onDone()

新流程：showEvent(text | text[], onDone) → openParas(paras)
  paras[0] → startTyping → finishTyping → [还有下一段?] → 等玩家点击
                                       │               │
                                       ▼ 点击/空格      ▼ 无下一段
                                  paraIndex++          finishAll → autoAdvance → onDone()
                                  startTypingCurrent
```

关键方法：

| 方法 | 职责 |
|------|------|
| `showEvent(title, text: string \| string[], onDone)` | 入口，接受字符串或数组 |
| `openParas(paras[], autoAdvance, onDone)` | 统一分段入口 |
| `startTypingCurrent()` | 开始当前段落打字 |
| `finishTyping()` | 当前段落打完 → 有下一段则显示 hint，否则 finishAll |
| `finishAll()` | autoAdvance=true 自动 onDone；false 等点击 |
| `advance()` | 点击/空格 → 打字中立即打完；打完 → 切换下一段或 onDone |

**保持向后兼容**：单段正文（字符串或数组只有一个元素）表现和原来完全一致——autoAdvance 打完自动进选项，不需要额外点击。

### Validate 接入

```typescript
// scripts/validate.ts
const body = textLength(event.text);
if (body.max > 60) errors.push(...);          // 单段仍限制 ≤60 字
const arrCount = Array.isArray(event.text) ? event.text.length : 0;
if (arrCount > 2) errors.push(...);          // 最多 2 段
```

textLength 函数已扩展处理 Record<string, string[]> 形式。

### UI textOf 扩展

[ui/index.ts#L94-L100](file:///b:/work/DJianRenShen/work/src/ui/index.ts#L94-L100) —— NarrativeFrame / Report 等也消费 LocalizedText：

```typescript
const textOf = (value: LocalizedText): string => {
  if (typeof value === 'string') return resolve(value);
  if (Array.isArray(value)) return resolve(value.join('\n\n'));
  if (state) return resolve(resolveLocalized(value, state));
  const pick = (value as Record<string, string | string[]>).default ?? Object.values(value)[0];
  return resolve(Array.isArray(pick) ? pick.join('\n\n') : (pick ?? ''));
};
```

### 内容团队写法示例

```jsonc
// 单段（兼容旧写法）
"text": "熄灯后的卧谈会"

// 两拍（推荐用于情境强的事件）
"text": ["熄灯了，舍友还在聊天", "从八卦聊到未来的打算"]

// 按专业版本 + 两拍
"text": {
  "default": ["熄灯了", "聊到未来"],
  "cs": ["熄灯了", "聊到代码"]
}
```

每段 ≤60 字（和原来单段一样限制），合计 ≤120 字。第二段打完自动进入选项（autoAdvance=true），玩家不需要额外多一次点击。

---

## C6-4 心动线设定

### 数据流

```
Setup UI (chip group: off/female/male)
  └─ Screens.ts → bus.emit SETUP_CONFIRM { crushPref }
       └─ main.ts → switchScene('RoadScene', { setup: payload })
            └─ RoadScene.init → createSetupState → state.crushPref = payload.crushPref ?? 'off'
                 └─ state 写存档 → deserializeState 读档后 crushPref === undefined → 代码兜底 ?? 'off'
```

### 字段位置

| 层 | 位置 | 说明 |
|----|------|------|
| bus | `SetupConfirmPayload.crushPref?` | 可选；缺省 'off' |
| state | `GameState.crushPref?: 'female' \| 'male' \| 'off'` | 可选；createBaseState 默认 'off' |
| state.ts | `createBaseState` 初始化 | `crushPref: 'off' as const` |
| save.ts | 无需 bump | 旧存档缺字段时读取处 `?? 'off'` 兜底 |

### UI 接入

[Screens.ts#L125-L132](file:///b:/work/DJianRenShen/work/src/ui/Screens.ts#L125-L132) —— 新增 chip group：

```html
<div class="setup-row">
  <span class="setup-label">心动线</span>
  <div class="chip-group" data-group="crush">
    <button type="button" class="chip" data-crush="off">不开启</button>
    <button type="button" class="chip" data-crush="female">女生</button>
    <button type="button" class="chip" data-crush="male">男生</button>
  </div>
</div>
```

点击处理：`handleSetupClick` 里 `target.dataset.crush` → `this.crushPref = crush` → `refreshChips` 高亮。

### RoadScene 接入

```typescript
// src/scenes/RoadScene.ts
} else if (this.bootData.setup) {
  // ... createSetupState ...
  this.state.crushPref = setup.crushPref ?? 'off';
}
```

### 读取位置（后续接入）

`state.crushPref` 读取点可能出现：

| 位置 | 逻辑 |
|------|------|
| `src/core/characters.ts` crush 候选人选择 | `crushPref === 'female'` → 走 crushB/crushC；`'male'` → crushA；`'off'` → 全部跳过 |
| `src/data/chains/crush.json` crush_talk | 占位 TODO，不再问"小美/小帅" |
| `FarewellScene` 心动线送别 | 读取 crushPref 决定显示 |

旧存档兼容：`deserializeState` 不补 crushPref，读取时统一 `state.crushPref ?? 'off'` 兜底。已有 crush flag（crushA_rejected 等）的存档保持原行为——crushPref='off' 时 `flag 已存在` 优先触发已有结局。

---

## C6-5 首尾呼应 echo

数据结构预留（opening.json / farewell.json），共享 echo 字段：

```jsonc
// src/data/chains/opening.json — 序章某句
{
  "id": "intro_train_station",
  "echo": "四年后，又回到这个站台"
}

// src/data/farewell.json — 送别站台结尾
{
  "single": "一个人也挺好",
  "echo": "四年后，又回到这个站台"   // ← 同一句话在开场和结尾出现
}
```

`FarewellScene` 在所有送别人物说完后、结局报告前显示 echo 文案。文案先用 TODO(content) 占位。

**实现状态**：字段已定义（RawFarewellData.echo 等），FarewellScene 接入逻辑待内容团队提供后写。

---

## SAVE_VERSION

当前 v8（C3 Windows + C5 Forks 同时引入）。C6 不升版本——所有新字段（state.crushPref、GameEvent.where、LocalizedText 数组）读取时都有 `??` 兜底。旧存档不需要迁移。

| 字段 | 层级 | 兜底方式 |
|------|------|---------|
| `state.crushPref` | GameState | `state.crushPref ?? 'off'` |
| `state.windows` | GameState（C3） | `state.windows ?? []` |
| `state.forks` | GameState（C5） | `state.forks ?? []` |
| `event.where` | GameEvent | undefined → scheduler 跳过 where 检查 |

---

## 验证矩阵

| 命令 | 说明 |
|------|------|
| `npm run build` | TypeScript 编译 0 errors |
| `npm test` | 固定种子回放 + 单元测试 |
| `npm run validate` | 数据校验（含 where 引用、两拍段数、where 场景匹配） |
| `npm run lint:text` | 字数/禁用词/重复句 |
| `npx tsx scripts/lint-events.ts` | 属性语义启发式（warnings） |
| `npx tsx scripts/test-where.ts` | where 纯逻辑（9/9） |
| `npx tsx scripts/test-forks.ts` | C5 fork 逻辑（31/31） |
| `npx tsx scripts/test-windows.ts` | C3 路牌逻辑（34/34） |

---

## 常见坑

| 坑 | 根因 | 修复 |
|----|------|------|
| **where 写了不存在的场景 id** | 拼错场景名 | validate 会报错，直接修正 |
| **固定事件 where 不匹配但没报错** | scheduler 不查 fixed 事件的 where | validate.ts + quickValidation.ts 会在 fixed/pool 校验时报错 |
| **伏笔 where 不匹配 → pending 丢失** | scheduler 先 splice 再 isEligible | C6-1 改了 findIndex 顺序：where 检查在 splice 之前，pending 保留 |
| **两拍正文第三段被 validate 报错** | arrCount > 2 | 最多 2 段，内容团队自己拆文案 |
| **crushPref undefined 导致运行时崩** | 旧存档没有这个字段 | 读取处统一 `?? 'off'` 兜底，createBaseState 也初始化 |
| **resolveLocalized 支持 string[] 后旧数据 Record<string, string> 被当 object 走新分支** | 逻辑不兼容 | 新实现里 `typeof text === 'string'` 先判断，Array.isArray 再判断，旧行为不变 |
| **where 只写 library 但事件会出现在 teaching** | where 要覆盖所有场景 | 查 timeline.json 里该事件会在哪些场景出现 |

---

## 后续可做（非阻塞）

| 项 | 说明 |
|----|------|
| echo 字段实际数据 | FarewellScene 读 echo 显示 |
| crush 事件跳过逻辑 | `state.crushPref === 'off'` 时 crush 事件改占位 TODO |
| ATTR_SEMANTICS 扩展 mood 关键词 | 解决 426 warnings 里 mood 误报 |
| quickValidation where 报告 | 当前只报错名，可输出"事件在哪写的 where + 哪个场景不匹配" |
| 触屏岔路口点击 | ForkRoad.setInteractive + pointerdown |
| simulate.ts 按 crushPref 跳过心动线 | 让机器人输出不同 crushPref 配置的结局分布 |
