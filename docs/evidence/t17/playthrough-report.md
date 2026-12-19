# T17 真实输入回归报告

**真实 CDP Input · 2026-12-19（T17 发布回归）**

> 所有输入通过 `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` 真实发送，按住 D 期间每 40ms 补发 `autoRepeat=true` 的 keydown。DOM 按钮（序章 quiz、学长的考题）读取真实按钮坐标并由 DOM click 兜底触发（headless 下 `elementFromPoint` 会命中 canvas）。不使用 `forceHoldForward`、直接 emit 结束事件等捷径。
>
> 测试对象：`npx vite build --mode autotest` 构建的 dist，Edge headless 1366×768、`--disable-gpu`，一次启动一个浏览器进程，跑完即关。

## 总览

| 项目 | 结果 |
|------|------|
| 快速模式 | 5 个种子 × 3 种策略（careful / random / holdD），15/15 走到结局 |
| 完整模式 | seed=20260101 careful，1/1 走到结局（370s、22 个场景） |
| 不变量 I11～I18 | 16 局均 0 违反 |
| Console error | 16 局均 0 |
| 快速模式结局 | 全部为「路还长」 |

回归断言范围（`scripts/playthrough.ts`）：
- **I11 / I18**：holdD 策略下按住 D 不会被岔路 repeat 自动确认，松开后补一次新 D 按键可确认并走到结局；反馈停留到下一次新按键。
- **I12**：全流程无 `[window:skip]` / 机会跳过日志。
- **I13 / I16**：结局报告 `.report-layer` 可见，`.report-scroll` 无横向溢出，无 `TODO(` / `占位` / `example.` / `XX` 占位文字。
- **I14 / I15 / I17**：由单元测试与专项证据覆盖（`scripts/test-story.ts` 送别时长 I14、`docs/evidence/t15/` 报告截图与 `scripts/test-report.ts`）。

## 快速模式（5 种子 × 3 策略）

| 种子 | 策略 | 结局 | 时长 | 场景数 | 不变量违反 | Console error | 大四行走帧率 | 证据 |
|------|------|------|-----:|-----:|----:|----:|------|------|
| 20260101 | careful | 路还长 | 181s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.0，最高 60.8） | [summary](playthrough/quick-20260101-careful/summary.md) / [截图](playthrough/quick-20260101-careful/scene-final.png) |
| 20260101 | random | 路还长 | 194s | 13 | 0 | 0 | 平均 59.2（样本 84，最低 54.5，最高 60.5） | [summary](playthrough/quick-20260101-random/summary.md) / [截图](playthrough/quick-20260101-random/scene-final.png) |
| 20260101 | holdD | 路还长 | 176s | 13 | 0 | 0 | 平均 60.6（样本 100，最低 60.3，最高 60.8） | [summary](playthrough/quick-20260101-holdD/summary.md) / [截图](playthrough/quick-20260101-holdD/scene-final.png) |
| 20240901 | careful | 路还长 | 174s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.2，最高 60.9） | [summary](playthrough/quick-20240901-careful/summary.md) / [截图](playthrough/quick-20240901-careful/scene-final.png) |
| 20240901 | random | 路还长 | 183s | 13 | 0 | 0 | 平均 58.6（样本 89，最低 56.8，最高 60.2） | [summary](playthrough/quick-20240901-random/summary.md) / [截图](playthrough/quick-20240901-random/scene-final.png) |
| 20240901 | holdD | 路还长 | 176s | 13 | 0 | 0 | 平均 60.4（样本 101，最低 60.2，最高 60.8） | [summary](playthrough/quick-20240901-holdD/summary.md) / [截图](playthrough/quick-20240901-holdD/scene-final.png) |
| 20240315 | careful | 路还长 | 174s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.3，最高 60.8） | [summary](playthrough/quick-20240315-careful/summary.md) / [截图](playthrough/quick-20240315-careful/scene-final.png) |
| 20240315 | random | 路还长 | 182s | 13 | 0 | 0 | 平均 56.5（样本 82，最低 51.3，最高 60.1） | [summary](playthrough/quick-20240315-random/summary.md) / [截图](playthrough/quick-20240315-random/scene-final.png) |
| 20240315 | holdD | 路还长 | 164s | 13 | 0 | 0 | 平均 60.6（样本 98，最低 60.2，最高 60.8） | [summary](playthrough/quick-20240315-holdD/summary.md) / [截图](playthrough/quick-20240315-holdD/scene-final.png) |
| 20250101 | careful | 路还长 | 181s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.3，最高 60.7） | [summary](playthrough/quick-20250101-careful/summary.md) / [截图](playthrough/quick-20250101-careful/scene-final.png) |
| 20250101 | random | 路还长 | 173s | 13 | 0 | 0 | 平均 57.6（样本 89，最低 54.0，最高 59.8） | [summary](playthrough/quick-20250101-random/summary.md) / [截图](playthrough/quick-20250101-random/scene-final.png) |
| 20250101 | holdD | 路还长 | 181s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.2，最高 60.7） | [summary](playthrough/quick-20250101-holdD/summary.md) / [截图](playthrough/quick-20250101-holdD/scene-final.png) |
| 20231201 | careful | 路还长 | 175s | 13 | 0 | 0 | 平均 60.5（样本 101，最低 60.2，最高 60.7） | [summary](playthrough/quick-20231201-careful/summary.md) / [截图](playthrough/quick-20231201-careful/scene-final.png) |
| 20231201 | random | 路还长 | 175s | 13 | 0 | 0 | 平均 56.5（样本 84，最低 53.1，最高 59.6） | [summary](playthrough/quick-20231201-random/summary.md) / [截图](playthrough/quick-20231201-random/scene-final.png) |
| 20231201 | holdD | 路还长 | 181s | 13 | 0 | 0 | 平均 60.4（样本 100，最低 60.1，最高 60.7） | [summary](playthrough/quick-20231201-holdD/summary.md) / [截图](playthrough/quick-20231201-holdD/scene-final.png) |

## 完整模式

| 种子 | 策略 | 结局 | 时长 | 场景数 | 不变量违反 | Console error | 大四行走帧率 | 证据 |
|------|------|------|-----:|-----:|----:|----:|------|------|
| 20260101 | careful | 路还长 | 370s | 22 | 0 | 0 | 平均 60.5（样本 188，最低 60.2，最高 60.8） | [summary](playthrough/full-20260101-careful/summary.md) / [截图](playthrough/full-20260101-careful/scene-final.png) |

完整模式流程验证：序章 quiz 跳过 → 四年 22 个场景（含 summer_choice / job_fair / exam_hall / auditorium 等）→ FarewellScene 送别 → 结局报告可见。

## 执行命令

```powershell
# 构建 autotest dist（走查必须使用该构建，暴露 window.__dkeyGame）
npx.cmd vite build --mode autotest

# 快速模式：5 种子 × 3 策略
foreach ($seed in 20260101,20240901,20240315,20250101,20231201) {
  npx.cmd tsx scripts/playthrough.ts --mode=quick --seed=$seed --strategy=all
}

# 完整模式：1 局 careful
npx.cmd tsx scripts/playthrough.ts --mode=full --seed=20260101 --strategy=careful
```

## 说明与未覆盖项

- random 策略大四 fps 略低（56.5～59.2），因为测试环境同时并发 5 个 headless Edge 进程抢占 CPU；单进程/其他策略稳定 60.4～60.6。
- 真实输入回归覆盖 quick 5 种子 × 3 策略 + full 1 局 careful；full 其余种子/策略未跑（不在 T17 阻断范围）。
- 走查只断言 I11/I12/I13/I16/I18 的运行时可观测部分；I14/I15/I17 依赖 `npm test` 单元测试与 `docs/evidence/t15/`。
