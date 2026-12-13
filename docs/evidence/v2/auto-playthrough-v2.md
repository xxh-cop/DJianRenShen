# T0 基线真实输入走查报告

**真实 CDP Input · 2026-12-13T07:07:57.609Z**

> 本报告记录修改前（T1～T17 未开始）的基线表现。所有输入通过 `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。不使用 `forceHoldForward`、直接 emit 结束事件、`road.state.minigameActive=false` 等捷径。

## 总览

| 指标 | 数值 |
|------|------|
| 总局数 | 9 |
| 走到结局 | 0 |
| 未走到 | 9 |
| 最快一局 | 202.17s |
| 最慢一局 | 360.743s |

## 每局明细

| 模式 | 种子 | 策略 | 通过 | 时长 | 结局 | 卡壳位置 | 不变量违反 |
|------|------|------|------|------|------|----------|-----------|
| quick | 20260101 | careful | ✗ | 203s | - | - | 3 |
| quick | 20240901 | careful | ✗ | 202s | - | - | 3 |
| quick | 20240315 | careful | ✗ | 204s | - | - | 3 |
| quick | 20260101 | random | ✗ | 205s | - | - | 3 |
| quick | 20240901 | random | ✗ | 203s | - | - | 3 |
| quick | 20240315 | random | ✗ | 203s | - | - | 3 |
| quick | 20260101 | holdD | ✗ | 361s | - | - | 0 |
| quick | 20240901 | holdD | ✗ | 361s | - | - | 0 |
| quick | 20240315 | holdD | ✗ | 361s | - | - | 0 |

## 不变量分布

- I12: 18 次

## 基线录屏

每局录屏保存在 `docs/evidence/v2/baseline/<mode>-<seed>-<strategy>/baseline.mp4`，总览：

- quick-20260101-careful/baseline.mp4（203s，未走到）
- quick-20240901-careful/baseline.mp4（202s，未走到）
- quick-20240315-careful/baseline.mp4（204s，未走到）
- quick-20260101-random/baseline.mp4（205s，未走到）
- quick-20240901-random/baseline.mp4（203s，未走到）
- quick-20240315-random/baseline.mp4（203s，未走到）
- quick-20260101-holdD/baseline.mp4（361s，未走到）
- quick-20240901-holdD/baseline.mp4（361s，未走到）
- quick-20240315-holdD/baseline.mp4（361s，未走到）

## 观察摘要

（无）
