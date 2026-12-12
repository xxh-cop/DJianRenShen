# 需人工完成清单

> 生成时间：2026-12-12（F12 收尾）

## 🔴 P0 — 真人试玩（至少 3 人）

每人 1 局快速模式（约 4 分钟），记录：

| # | 检查项 | 记录模板 |
|---|---|---|
| 1 | 开局 30 秒内是否卡住 | "大一上宿舍段第 X 个事件" |
| 2 | 岔路口（约 100px / quick）分支按钮是否能点 | "卡 / 正常 / 按钮太小" |
| 3 | 路牌（quick 有 3 块）是否自然出现 | "太突兀 / 刚好 / 没注意到" |
| 4 | 站台（大四毕业前）主角是否跟画面走 | "正常 / 主角飘 / 画面不滚" |
| 5 | 报告三屏能否完整滚动 | "完整 / 截断 / 空白" |
| 6 | 结局文案是否有内容缺口 | "无 / XX 结局太简 / XX 字段空" |
| 7 | 整体节奏观感 | "太快 / 刚好 / 太慢" |
| 8 | 手机横屏测试 | UI 是否溢出 / 按钮是否可点 |

**录制建议**：每个人录 1 段 5 分钟屏幕视频，标注卡住时间点。

## 🟡 P1 — 手机实机测试

| 设备 | 检查项 |
|---|---|
| iPhone SE（小屏） | 360×640 竖屏旋转横屏后缩放是否正常 |
| iPhone 15 Pro（异形屏） | safe area 黑边 / 刘海遮挡 |
| Android 低端机（Redmi 9） | 3× scale 后帧率是否 ≥30fps |
| iPad（4×+ scale） | 整数倍放大像素是否锐利 |

## 🟠 P2 — 内容团队需填写和核实

| 文件 | 项 | 当前状态 | 说明 |
|---|---|---|---|
| `src/data/keyNodes.json` | 13 条 `verified: false` | 全 false | 内容团队核实后改 true；order 字段由内容团队定义时间顺序 |
| `src/data/endings.json` | 4 结局 subtitle | 有文案 | 审阅是否需要改动 |
| `src/data/about.json` | sources / team | 占位空数组 | 待填写 |
| `src/data/events/*.json` | 事件文案 | 有骨架 | 内容团队润色；option label 是否自然 |
| `src/data/events/major_*.json` | 专业专属事件 | 有骨架 | 计算机/经管/医学等各 32 条 |
| `src/data/chains/*.json` | 剧情链 | 63 条 | crush/roommate/other 链 |
| `src/data/sceneArt.json` | 场景描述文案 | 有 | 美术团队确认是否准确 |
| `src/data/resumes.json` | 4 份虚构简历 | 有 | 审阅是否真实可信 |
| `src/data/sources.json` | 9 条资料来源 | 有 | 核实链接有效性 |
| `src/data/windows.json` | 路牌文案 | 有 | 确认正确 |
| `src/data/forks.json` | 岔路口 hint | 有 | 审阅 |

## 🟢 P3 — Chrome 性能采样

在 Chrome DevTools Performance 面板中：

1. 打开快速模式（scale=1，或 1366×657 窗口）
2. 大四 autumn segment 行走时录制 10s
3. 记录：
   - 同屏对象数峰值（GameObjects 数量）
   - TileSprite 数量（clouds / ground / buildings）
   - NPC + Cat 数量
   - 粒子发射器数量
   - 帧时间 P95（目标 ≤16ms / 60fps）
4. 写入 `docs/art/performance-budget.md`

## ✅ 自动化已全部完成

- [x] npm run build
- [x] npm run validate（5 个非阻断间距警告）
- [x] npm test（26 套全绿）
- [x] npm run simulate -- --mode=both --runs=1000（平衡达标）
- [x] 过时注释清理
- [x] 过时单测修正
- [x] final-checklist.md 生成
