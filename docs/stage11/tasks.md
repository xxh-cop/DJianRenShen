# 阶段 11 任务清单

> 规格：[spec.md](file:///b:/work/DJianRenShen/work/docs/stage11/spec.md)
> 状态：待评审 → 批准后按顺序执行。

## T1 视差常量与纯规则

- [ ] `src/config.ts`：`PARALLAX` 扩展为 `sky 0.05 / far 0.2 / mid 0.5 / near 0.8 / ground 1.0 / front 1.3`，移除 `distant`。
- [ ] 新增 `src/game/bgRecipes.ts`：24 场景 recipe、`recipeFor`、`SEASON_FILTER`、`isHeartbroken`、`PARTICLE_MAX = 48`；不引用 Phaser / DOM。
- [ ] 新增 `scripts/test-fx.ts` 并接入 `package.json` 的 `test` 链。

验收：`npm run test:fx` 通过；24 个场景全部有 recipe，6 个 P0 画笔互不相同。

## T2 背景图集与绘制

- [ ] 新增 `src/game/backgrounds.ts`：
  - `ensureSharedTextures(scene)`：`bg-shared` 图集，帧 `sky` / `far`。
  - `ensureSceneTextures(scene, sceneId)`：`bg-atlas-<id>` 图集，帧 `mid` / `near` / `ground` / `front`。
  - 实现画笔：`station / dorm / teaching / canteen / library / street / gate / playground / hometown / office / fair / auditorium / subway / store / arena / comic / rental / study / summer / landmark / generic`。
  - 同一场景重复调用直接复用缓存。
- [ ] P0 六场景画面要点按规格实现；其余场景至少有主建筑 + 近景道具 + 地面纹理。

验收：所有场景不再使用纯色块；图集帧可被 `TileSprite` 正常平铺。

## T3 Parallax 六层

- [ ] 新增 `src/game/Parallax.ts`：6 个 `TileSprite`、指定深度、`preload / show / update / destroy`。
- [ ] 场景色调：L0 季节浅色 tint；L1 场景色与白色混合 tint；L2～L5 原色。
- [ ] `preload(sceneId)` 在切场景前预生成下一场景图集。

验收：六个图层滚动速度依次为 0.05 / 0.2 / 0.5 / 0.8 / 1.0 / 1.3，无接缝。

## T4 Fx 四季、心碎与路人

- [ ] 新增 `src/game/Fx.ts`：
  - 粒子图集 `fx-particles`（leaf / snow / petal / rain），单个发射器复用，`maxParticles = 48`。
  - 四季：秋落叶、冬雪、春花瓣、夏偶发 4 秒雷雨。
  - 心碎：canvas 灰度滤镜、主角头顶雨、`speedMul = 0.68`、路人 emo 气泡；恢复时 1.6 秒渐变。
  - 路人情景区间 8～14 秒（心碎时 5～8 秒），3 个复用容器。
- [ ] `destroy()` 停止发射器、清计时器、还原 canvas filter。

验收：四季肉眼可辨；心碎触发与恢复完整；粒子不超过上限。

## T5 转场升级

- [ ] `src/game/Transition.ts`：
  - `scene`：路牌淡入 + 结束前淡出，900ms。
  - `semester`：日历翻页（旧页 scaleX→0，新页 0→1），1600ms。
  - `train`：像素火车从左驶到右 + 「寒假 / 暑假 · 回家」+ 学年副标题，2600ms，结束淡出。
  - 保持空格 / 点击跳过与 `isActive`。

验收：三种转场都可跳过；不再硬切。

## T6 RoadScene 接入

- [ ] 删除占位纹理与三层字段，接入 `Parallax` / `Fx`。
- [ ] 行走速度乘 `fx.speedMul`；接入季节、心碎、下一场景预加载。
- [ ] 选择后检测 `fx: heartbreak` / `heartbroken` / `recovered`，切换心碎状态。
- [ ] 火车转场文案改为「寒假 · 回家」「暑假 · 回家」。
- [ ] 事件标记改为像素路标，深度 6。
- [ ] `cleanup()` 销毁 `Fx` / `Parallax`。

验收：整局无报错；心碎在选择后立即生效，恢复事件后渐变恢复。

## T7 文档

- [ ] `docs/credits.md`：登记背景图集、粒子图集、路人剪影为原创程序化素材；注明未使用 itch.io / AI 图片。
- [ ] `docs/design.md`：补 6 层视差表、四季与心碎表现、图层深度。
- [ ] `docs/devlog.md`：新增阶段 11 条目，记录相机无 postFX 的决策与验证结果。

验收：三份文档与实现一致，不夸大素材来源。

## T8 全量验证与提交

- [ ] `npm run test`（7 组）。
- [ ] `npm run validate`（0 错误）。
- [ ] `npm run build`。
- [ ] 浏览器冒烟：标题 → 新游戏 → 行走；检查 6 个 P0 场景、四季、心碎、三种转场；控制台无报错。
- [ ] 性能：粒子 ≤ 48，4× CPU 降速目测无明显卡顿。
- [ ] 提交：`feat(art): 场景背景、四季与特效`。

## 风险与回退

- CSS filter 在部分老 Android WebView 上可能掉帧：回退方案是去掉 `filter`，改用全屏半透明色块 + 主角 tint（灰度效果会减弱）。
- 图集帧平铺出现 1px 接缝：所有横向图案按 640 宽度可整数重复绘制，必要时把 `tilePositionX` 取整（已计划）。
- 路人 / 气泡对象复用不当会泄漏：统一在 `Fx.destroy()` 中销毁。
