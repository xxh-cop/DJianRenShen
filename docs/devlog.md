# 开发日志

## 2026-11-29 阶段 01：环境搭建与上线

- 用 Vite（vanilla-ts）+ Phaser 3.90.0 搭好项目骨架，依赖版本精确锁定。
- 建立三层目录：core（纯逻辑）/ scenes（画面）/ ui（界面），三层统一经 bus 通信。
- 640×360 占位场景跑通，画面中央显示「D键人生」，`npm run build` 通过。
- GitHub 推送与 Vercel 部署暂缓（本机未配置账号凭据），待建仓后执行。

## 2026-11-29 阶段 02：像素画布与按住 D 前进

- 开启 Phaser 最近邻采样与坐标取整，画布按窗口尺寸整数倍放大并居中，手机竖屏显示「请横屏」。
- 新增 RoadScene：D / → 按住平滑加速、松开平滑减速，distance 随速度增长，角色固定并轻微颠动。
- 用三层 TileSprite 色块纹理实现天空、远景、地面视差滚动。
- 支持右半屏多点触控；A / ← 触发转身和「时间不能倒流」淡入淡出，并记录触发次数。
- `npm run build` 通过；浏览器启动正常且无控制台错误，设备手感与触控待人工实测。

## 2026-11-29 阶段 03：core 纯逻辑层（状态 / 随机数 / 条件 / 效果）

- 新建 `src/core/types.ts`：定义 `GameState`、`Condition`（all / any / not 可嵌套，支持 attr / money / rel / flag / counter / year / term / scene / major / trait / path / romance / chance）、`Effect` 与 `Change`。
- 新建 `src/core/rng.ts`：mulberry32 带种子随机数，提供 `next / int / pick / weighted`，同一颗种子序列完全一致。
- 新建 `src/core/state.ts`：`createState`（属性初始 30，叠加专业 / 性格 / 开局签修正）、`serializeState / deserializeState / cloneState`，属性截断在 0～100。
- 新建 `src/core/conditions.ts`：`check(cond, state, rng?)`。
- 新建 `src/core/effects.ts`：`apply(effect, state)` 修改状态并返回变化列表，attrs 按截断后实际值计算 delta，schedule 写入 pending。
- 新增 `scripts/test-core.ts`，用 tsx 在 Node 中直接运行（不经过 Phaser / 浏览器），覆盖随机数复现、条件组合、效果执行、属性截断、序列化往返。
- `npm run test:core` 全部通过，`npm run build` 通过；`src/core` 无任何 Phaser / DOM 引用。
