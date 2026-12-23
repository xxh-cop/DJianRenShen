# T17 真实输入回归报告

**真实 CDP Input · 2026-12-19T12:53:53.366Z**

> 所有输入通过 `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。不使用 `forceHoldForward`、直接 emit 结束事件等捷径。

> 回归断言：I11/I18（holdD 走完）、I12（无 `[window:skip]` / 机会跳过日志）、I13（报告无横向溢出）、I16（报告无占位文字）；I14/I15/I17 由单元测试与专项走查证据覆盖。

## 总览

| 指标 | 数值 |
|------|------|
| 总局数 | 9 |
| 走到结局 | 9 |
| 未走到 | 0 |
| 最快一局 | 189.335s |
| 最慢一局 | 213.022s |
| 不变量违反 | 0 |
| Console error | 0 |

## 每局明细

| 模式 | 种子 | 策略 | 通过 | 时长 | 结局 | 卡壳位置 | 不变量违反 |
|------|------|------|------|------|------|----------|-----------|
| quick | 20260101 | careful | ✓ | 208s | 再战一年 | - | 0 |
| quick | 20240901 | careful | ✓ | 208s | 再战一年 | - | 0 |
| quick | 20240315 | careful | ✓ | 208s | 再战一年 | - | 0 |
| quick | 20260101 | random | ✓ | 209s | 再战一年 | - | 0 |
| quick | 20240901 | random | ✓ | 209s | 再战一年 | - | 0 |
| quick | 20240315 | random | ✓ | 189s | 再战一年 | - | 0 |
| quick | 20260101 | holdD | ✓ | 207s | 再战一年 | - | 0 |
| quick | 20240901 | holdD | ✓ | 213s | 再战一年 | - | 0 |
| quick | 20240315 | holdD | ✓ | 212s | 再战一年 | - | 0 |

## 不变量分布

（无）

## 每局证据

- `docs/evidence/t17/playthrough/quick-20260101-careful/summary.md`（208s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240901-careful/summary.md`（208s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240315-careful/summary.md`（208s，走到结局）
- `docs/evidence/t17/playthrough/quick-20260101-random/summary.md`（209s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240901-random/summary.md`（209s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240315-random/summary.md`（189s，走到结局）
- `docs/evidence/t17/playthrough/quick-20260101-holdD/summary.md`（207s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240901-holdD/summary.md`（213s，走到结局）
- `docs/evidence/t17/playthrough/quick-20240315-holdD/summary.md`（212s，走到结局）

## 大四场景行走帧率

| 模式 | 种子 | 策略 | 平均 fps | 最低 | 最高 | 样本数 |
|------|------|------|---------|------|------|-------|
| quick | 20260101 | careful | 60.6 | 60.3 | 60.9 | 121 |
| quick | 20240901 | careful | 60.5 | 60.2 | 60.8 | 122 |
| quick | 20240315 | careful | 60.5 | 60.3 | 60.8 | 119 |
| quick | 20260101 | random | 60.4 | 60.1 | 60.7 | 123 |
| quick | 20240901 | random | 60.6 | 60.2 | 60.9 | 123 |
| quick | 20240315 | random | 60.6 | 60.2 | 60.9 | 99 |
| quick | 20260101 | holdD | 60.5 | 60.3 | 60.8 | 123 |
| quick | 20240901 | holdD | 60.5 | 60.3 | 60.7 | 122 |
| quick | 20240315 | holdD | 60.5 | 60.3 | 60.7 | 121 |

## 观察摘要

- **quick-20260101-holdD**: holdD：岔路口未被 repeat 自动确认，松开后补一次新 D 按键确认第一分支
- **quick-20240901-holdD**: holdD：岔路口未被 repeat 自动确认，松开后补一次新 D 按键确认第一分支
- **quick-20240315-holdD**: holdD：岔路口未被 repeat 自动确认，松开后补一次新 D 按键确认第一分支
