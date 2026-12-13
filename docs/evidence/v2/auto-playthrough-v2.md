# T0 基线真实输入走查报告

**真实 CDP Input · 2026-12-13T11:29:05.884Z**

> 本报告记录修改前（T1～T17 未开始）的基线表现。所有输入通过 `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。不使用 `forceHoldForward`、直接 emit 结束事件、`road.state.minigameActive=false` 等捷径。

## 总览

| 指标 | 数值 |
|------|------|
| 总局数 | 9 |
| 走到结局 | 0 |
| 未走到 | 9 |
| 最快一局 | 8.565s |
| 最慢一局 | 9.025s |

## 每局明细

| 模式 | 种子 | 策略 | 通过 | 时长 | 结局 | 卡壳位置 | 不变量违反 |
|------|------|------|------|------|------|----------|-----------|
| quick | 20260101 | careful | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20240901 | careful | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20240315 | careful | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20260101 | random | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20240901 | random | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20240315 | random | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 0 |
| quick | 20260101 | holdD | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 1 |
| quick | 20240901 | holdD | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 1 |
| quick | 20240315 | holdD | ✗ | 9s | - | stalled @dist=0 scene= waiting=false fork=false | 1 |

## 不变量分布

- I11: 3 次

## 基线录屏

每局录屏保存在 `docs/evidence/v2/baseline/<mode>-<seed>-<strategy>/baseline.mp4`，总览：

- quick-20260101-careful/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240901-careful/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240315-careful/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20260101-random/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240901-random/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240315-random/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20260101-holdD/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240901-holdD/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）
- quick-20240315-holdD/baseline.mp4（9s，stalled @dist=0 scene= waiting=false fork=false）

## 观察摘要

- **quick-20260101-careful**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240901-careful**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240315-careful**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20260101-random**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240901-random**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240315-random**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20260101-holdD**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240901-holdD**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
- **quick-20240315-holdD**: 卡壳：stalled @dist=0 scene= waiting=false fork=false
