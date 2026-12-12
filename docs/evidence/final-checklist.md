# 最终交付清单（B01～B61）

> 生成时间：2026-12-12 | 对应阶段：F0～F11 全部完成，F12 收尾
> 验证方式：`npm run build && npm run validate && npm test && npm run simulate -- --mode=both --runs=1000`

## 核心构建与校验 ✅

| 编号 | 项 | 状态 | 验证 |
|---|---|---|---|
| B01 | Build（Vite + TypeScript） | ✅ | `npm run build` exit 0 |
| B02 | Validate（20+ 类数据完整性） | ✅ | `npm run validate` exit 0（仅 5 个不阻断的 R2 间距） |
| B03 | 单测（26 套 × 百级断言） | ✅ | `npm test` exit 0 |
| B04 | Simulate both 1000 局 | ✅ | full 6000 局 + quick 6000 局，结果见 `docs/balance/simulation*.json` |

## 时间轴与场景 ✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B10 | 完整模式 timeline（48 scenes / 16 学期） | ✅ | `src/data/timeline.json` |
| B11 | 快速模式 timeline（24 scenes / 16 学期） | ✅ | `src/data/timeline_quick.json` |
| B12 | 必经事件（19 个，含 first_internship_job 等 F10 拆分项） | ✅ | `src/data/events/required.json` |
| B13 | 岔路口（quick @=100 + full @=180） | ✅ | `src/data/forks.json` |
| B14 | 路牌（quick 3 块，全可达） | ✅ | `src/data/windows.json` |
| B15 | 场景美术（24 scenes × 242 图集帧） | ✅ | `src/data/sceneArt.json` |
| B16 | 地面三带映射（GROUND_COMPANION） | ✅ | `src/core/scenery.ts` |
| B17 | NPC 车道 Y（back:312 / mid:330 / front:346） | ✅ | `src/core/characters.ts` |

## 站台固定镜头（F5）✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B20 | stationPlayerX(playerDistance) 替代 stationProgress | ✅ | `src/core/stageShot.ts` |
| B21 | STATION_PLAYER_RANGE = 256（固定） | ✅ | `src/core/stageShot.ts` |
| B22 | createPlayerReturn 动态 duration（walkSpeed 匹配） | ✅ | `src/core/stageShot.ts` |
| B23 | updatePlayerReturn easing（smoothstep） | ✅ | `src/core/stageShot.ts` |
| B24 | stationTrackRange 合并连续站台段 | ✅ | `src/core/stageShot.ts` |
| B25 | stationMarkerScreenX 世界不滚动坐标 | ✅ | `src/core/stageShot.ts` |

## 视差与深度（F6）✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B30 | 主角/猫/NPC depth = 310 + feetY | ✅ | `src/game/Player.ts`, `src/game/characters/NpcView.ts`, `src/game/characters/Cat.ts` |
| B31 | ParallaxLayer 实时 bandFactors | ✅ | `src/game/scenery/ParallaxLayer.ts` |
| B32 | Scenery bandFactors 三带 tilePositionX | ✅ | `src/game/scenery/Scenery.ts` |
| B33 | BAND_PARALLAX 系数表 | ✅ | `src/core/sceneryTypes.ts` |

## 路牌与岔路（F7）✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B35 | 岔路口 4 分支 + companion | ✅ | `src/data/forks.json` |
| B36 | RoadScene B36 钩子（速度放缓 + bike_bell + 操作说明） | ✅ | `src/scenes/RoadScene.ts` |
| B37 | ForkRoad fontSize 独立字段 + depth 800 | ✅ | `src/game/scenery/ForkRoad.ts` |
| B38 | WindowSign 渲染器 | ✅ | `src/game/scenery/WindowSign.ts` |

## 报告与结局（F8）✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B40 | 4 结局（ideal_offer / steady_start / slow_start / fallback） | ✅ | `src/data/endings.json` |
| B41 | 结局 title + subtitle | ✅ | `src/data/endings.json` |
| B42 | 关键节点（13 条，全 verified=false + order） | ✅ | `src/data/keyNodes.json` |
| B43 | 资料来源（9 条，无 example 域名） | ✅ | `src/data/sources.json` |
| B44 | Report 渲染（title/subtitle/sources/keyNodes） | ✅ | `src/ui/Report.ts` |
| B45 | buildKeyNodesList 过滤 verified + sort by order | ✅ | `src/core/report.ts` |

## 剧情数据（F10）✅

| 编号 | 项 | 状态 | 关键文件 |
|---|---|---|---|
| B46 | 必经事件 18→19（拆 first_internship → job+prep） | ✅ | `src/data/events/required.json` |
| B47 | autumn_recruit → summer_internship_fair（真实时间） | ✅ | timeline 同步 |
| B48 | crush 线过滤依据：line === 'crush' | ✅ | `src/core/scheduler.ts` |
| B49 | resumes entry_internship 文案修正 | ✅ | `src/data/resumes.json` |

## 结局平衡（F11）✅

| 编号 | 项 | 状态 | 验证数据 |
|---|---|---|---|
| B50 | 快速模式 effectMultiplier = 1.6（full = 1） | ✅ | `src/core/mode.ts` |
| B51 | effects 乘 multiplier（仅 attrs/rel/counter/money） | ✅ | `src/core/effects.ts` |
| B52 | quickCondition（阈值 ×0.8 + 去 flag 硬门槛） | ✅ | `src/data/endings.json` |
| B53 | resolveEnding(mode) 支持 quick 优先 quickCondition | ✅ | `src/core/endings.ts` |
| B54 | simulateRun 正确传 gameMode | ✅ | `src/core/simulation.ts` |
| B55 | **快速模式平衡目标** | ✅ | 见下 |

### B55 快速模式平衡数据（1000 局 × 6 bot）

| Bot | 主要结局 | 好结局率 | 目标 | 达标 |
|---|---|---|---|---|
| 卷王型 | steady_start | 88.1% | ≥50% | ✅ |
| 社交型 | steady_start | 71.7% | ≥50% | ✅ |
| 随机型 | steady_start(43%) / fallback(31%) | 68.5% | fallback ≤40% | ✅ |
| 躺平型 | **fallback** | 40.5% | 较差结局为主 | ✅ |
| 恋爱型 | steady_start | 85.5% | — | ✅ |
| 单身型 | steady_start | 88.0% | — | ✅ |

**完整模式 1000 局**：与修改前完全一致（事件 39.6 / 好结局 0% / 随机型 fallback 53.9%）✅

## 工程收尾（F12）✅

| 编号 | 项 | 状态 | 说明 |
|---|---|---|---|
| B60 | 过时注释清理 | ✅ | config.ts / display.ts / sceneryTypes.ts / Scenery.ts（"整数倍" / "P2 逐步淘汰" → 实际阶段名） |
| B61 | 过时单测修正 | ✅ | test-timeline.ts / test-duration.ts / test-display.ts / test-report.ts（4 个文件，全因旧期望值/旧 API） |

## 遗留（不阻断交付）

- **R2 间距警告（5 处）**：timeline 数据层间距不足（131～155px < 160px），非阻断
- **文案重复句（2 条）**：npm run lint:text 警告，非阻断
- **performance-budget.md**：需 Chrome DevTools 人工采样 → `docs/art/performance-budget.md` TODO
- **人工试玩**：见下方清单
