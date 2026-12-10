# 自动走查报告

**非真人数据 · 自动测试 · 2026-12-10T01:11:44.501Z**

## 结果总览

| 指标 | 数值 |
|------|------|
| 总用例 | 1 |
| 通过 | 0 |
| 错误 | 0 |
| 卡住超时 | 0 |
| 跳过 / 待实现 | 1 |

## 用例矩阵

| 种子 | 专业 | 性别 | 策略 | 状态 | 耗时(s) | 结局 | 错误数 | 备注 |
|------|------|------|------|------|---------|------|--------|------|
| 20261210 | computer | male | random | skipped | - | - | 0 | CDP 交互自动化尚未实现（需要注入脚本读取 Phaser scene state + 模拟按键） |

## C8-4 骨架：待实现项

CDP 交互自动化复杂度高（Phaser 场景状态需注入脚本 + 键盘模拟 + 岔路策略匹配）。
当前只启动浏览器 + 打开 preview URL + 收集 console error 骨架。

后续补齐：
- [ ] CDP 连接（chrome-remote-interface 或 Node --inspect）
- [ ] 注入脚本监听 Phaser.Scenes.Events.SHUTDOWN / BOOT
- [ ] 模拟 keydown D 前进、空格跳过对话、W 看路牌
- [ ] 岔路策略：juan→考研, lie→躺平, social→社交, random→随机
- [ ] 小游戏 auto-pass / auto-fail（用脚本直接调用 simulateMinigame）
- [ ] 10s 卡住检测（setTimeout + console 心跳）
- [ ] 读取最终结局 id（bus EVENT_END）
- [ ] 5 种子 × 策略矩阵全量跑完

## 技术基线

- CDP 基础设施：复用 scripts/capture-scenes.ts（Node http server + Chromium 内核）
- 预览地址：vite preview（HTTP serve dist/）
- 不走 Playwright / Cypress / Puppeteer