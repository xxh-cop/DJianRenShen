# T0 基线真实输入走查报告

**真实 CDP Input · 2026-12-13**

> 本报告记录修改前（T1～T17 未开始）的基线表现。所有输入通过 `Input.dispatchKeyEvent` / DOM KeyboardEvent dispatch 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。不使用 `forceHoldForward`、直接 emit 结束事件、`road.state.minigameActive=false` 等捷径。录屏用 `Page.captureScreenshot` 每 200ms 截一帧（5fps），ffmpeg 合成 mp4。

## 总览

| 指标 | 数值 |
|------|------|
| 总局数 | 9 |
| 走到结局 | 0 |
| 未走到 | 9 |
| 最快一局 | 202s（careful × 3 / random × 3） |
| 最慢一局 | 361s（holdD × 3） |
| 唯一卡壳场景 | train_station（holdD × 3） |

## 每局明细

| 模式 | 种子 | 策略 | 通过 | 时长 | 场景数 | 卡壳位置 | I12 违反 |
|------|------|------|------|------|--------|----------|---------|
| quick | 20260101 | careful | ✗ | 203s | 12 | — | 3 |
| quick | 20260101 | random | ✗ | 205s | 12 | — | 3 |
| quick | 20260101 | holdD | ✗ | 361s | 1 | train_station | 0 |
| quick | 20240901 | careful | ✗ | 202s | 12 | — | 3 |
| quick | 20240901 | random | ✗ | 203s | 12 | — | 3 |
| quick | 20240901 | holdD | ✗ | 361s | 1 | train_station | 0 |
| quick | 20240315 | careful | ✗ | 204s | 12 | — | 3 |
| quick | 20240315 | random | ✗ | 203s | 12 | — | 3 |
| quick | 20240315 | holdD | ✗ | 361s | 1 | train_station | 0 |

## 核心发现

### 1. 0/9 走到结局（N37）
所有 9 局都走了约 18300 距离、12 个场景（train_station → auditorium），但 `dist=18316 ended=true endingId=null`——说明游戏结束判定能触发，但 endingId 没生成。这是快速模式结局生成的 bug（不是输入问题）。

### 2. holdD 策略全部卡壳在 train_station（N43 / N31）
3 局 holdD 全部卡在开场站台，361s 超时（runDuration 上限）。原因：**开场对话/序章需要玩家按键推进，但 Phaser 的键盘处理在 window 失焦或 blur 时会调用 resetAllKeys() 清空按键**。holdD 策略只按住一个 D，没有主动按空格推进序章，结果序章一直等待。这暴露了 holdD 策略的真实基线表现——不是驱动的问题，是游戏序章在纯 holdD 情况下无法推进。

### 3. 每局 3 次 [window:skip]（N30 / I12）
careful / random 策略每局都有：
```
[window:skip] quick_club_recruit at=300 与事件标记冲突 @219 (random)
[window:skip] quick_competition_signup at=300 与事件标记冲突 @248 (random)  
[window:skip] quick_intern_spring at=400 与事件标记冲突 @531 (fixed)
```
三个机会路牌因 `at=300/400` 落在事件标记区间内被跳过——确认 N30 的根因是"机会位置与事件标记冲突"。

### 4. 岔路口自动确认（N31 基线）
3 局中 seed=20240901 和 20240315 都出现 `major_building wait=true fork=true`（岔路触发），紧接着 `major_building wait=false fork=false`——说明岔路口瞬间被自动确认，没有等待玩家选择。holdD 策略因为卡在序章没走到岔路口，所以没触发。

### 5. Console error 0 条
全部 9 局 console.error/warning 均为 0。游戏没有明显运行时崩溃。

### 6. 随机种子对行为无影响
3 个种子的 careful / random 策略行为完全一致——同 12 场景、同距离、同 3 次 I12 违反。说明快速模式随机种子不影响核心事件/机会/岔路的触发。

## 不变量分布

| 编号 | 次数 | 说明 |
|------|------|------|
| I11 | 0 | 岔路口自动确认不阻断 |
| I12 | 18 | [window:skip] 机会跳过（3 种 × 6 局，holdD 卡壳没走到机会） |
| I13～I18 | 未记录 | 没走到报告 / 送别 |

## 基线录屏

每局录屏保存在 `docs/evidence/v2/baseline/<mode>-<seed>-<strategy>/baseline.mp4`（200ms/帧 = 5fps，约 700 帧 = 203s × 5fps）。

| 局 | 时长 | mp4 |
|---|---|---|
| quick-20260101-careful | 203s | 3.55 MB |
| quick-20260101-random | 205s | 3.54 MB |
| quick-20260101-holdD | 361s | 0.39 MB（卡壳，画面基本不动） |
| quick-20240901-careful | 202s | 3.52 MB |
| quick-20240901-random | 203s | 3.50 MB |
| quick-20240901-holdD | 361s | 0.40 MB（卡壳） |
| quick-20240315-careful | 204s | 3.60 MB |
| quick-20240315-random | 203s | 3.50 MB |
| quick-20240315-holdD | 361s | 0.00 MB（只有 3 帧，runDuration 超时才 ffmpeg 合成） |

## 证据目录结构

```
docs/evidence/v2/baseline/
├── quick-20260101-careful/   summary.md + baseline.mp4 + scene-final.png
├── quick-20260101-random/    summary.md + baseline.mp4 + scene-final.png
├── quick-20260101-holdD/     summary.md + baseline.mp4 + scene-final.png
├── quick-20240901-careful/   summary.md + baseline.mp4 + scene-final.png
├── quick-20240901-random/    summary.md + baseline.mp4 + scene-final.png
├── quick-20240901-holdD/     summary.md + baseline.mp4 + scene-final.png
├── quick-20240315-careful/   summary.md + baseline.mp4 + scene-final.png
├── quick-20240315-random/    summary.md + baseline.mp4 + scene-final.png
└── quick-20240315-holdD/     summary.md + baseline.mp4 + scene-final.png
```

## 运行时命令（T0 期间）

```powershell
# 类型检查
npx.cmd tsc --noEmit                        # exit 0

# 构建
npx.cmd vite build --mode autotest          # exit 0, 1.98s

# 单元测试
npm test                                    # exit 0, 65/65 通过

# 全量基线走查（9 局）
npx.cmd tsx scripts/playthrough.ts          # exit 1, 0/9 走到结局（符合预期，是基线）
```
