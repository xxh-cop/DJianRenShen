# 美术与界面规范

## 1. 画面与精灵规格

- 内部分辨率：640×360，像素模式（最近邻、坐标取整），按窗口整数倍放大。
- 主角精灵：32×48 像素，脚底对齐。
- 每个图层是一张精灵图，横向排列 8 帧：**走路 6 帧（0～5）+ 待机 2 帧（6～7）**。
- 所有图层（身体 / 衣服 / 头发 / 脸部 / 特效）的尺寸、帧数、帧顺序必须完全一致，否则叠放会错位。
- 动画：走路 10 fps，待机 2 fps；各图层同步播放同一帧。

## 2. 图层与款式

| 图层 | 款式 | 说明 |
| --- | --- | --- |
| body | base | 皮肤、裤子、鞋子、影子 |
| clothes | hoodie / shirt / sport | 卫衣（默认）、衬衫（大四）、运动服（经历 ≥ 60） |
| hair | short / bob / messy / recede1 / recede2 | 男短发 / 女波波头 / 凌乱 / 发际线一级、二级 |
| face | normal / dark_circles | 普通、黑眼圈（心态 < 30） |
| fx | none / cloud / rain / laptop / headphones / laptop_headphones | 乌云、下雨、电脑包、耳机及叠加 |

外观规则写在 `src/data/appearance.json`，由 `src/core/appearance.ts` 的纯函数计算，Phaser 的 `Player` 只负责显示。

## 3. 调色板（D-24）

参考 Lospec 上的 Endesga 32 的明度关系，收敛到 24 色。主角实际使用其中 20 色：

| 用途 | 色值 |
| --- | --- |
| 皮肤 | #f2c4a0 |
| 皮肤阴影 | #d99e78 |
| 头发主色 | #2b2440 |
| 头发高光 | #4a3d63 |
| 卫衣 | #4d7bd1 |
| 卫衣阴影 | #35589c |
| 衬衫 | #e6e9f2 |
| 衬衫阴影 | #b9c2d8 |
| 运动服 | #58b86f |
| 运动服阴影 | #3d8a52 |
| 白色（鞋 / 抽绳） | #f7f9ff |
| 裤子 | #2f3550 |
| 鞋面 | #e8e8f0 |
| 鞋底 | #b9bcc9 |
| 眼睛 | #1a1a24 |
| 嘴 | #b3615d |
| 电脑包 | #2a2f3d |
| 屏幕光 | #6fd3e8 |
| 乌云 | #8a8fa8 |
| 雨点 | #7fb6e8 |
| 耳机 | #e05a76 |
| 包带阴影 | #4b5166 |

背景与 UI 暂用同一色系：天空 #7ba3c9、远景 #2f5a4e、地面 #2b2b33。

## 4. 中文像素字体

- 选用：**缝合像素字体（Fusion Pixel Font）12px 等宽简体中文**。
- 授权：SIL Open Font License 1.1（OFL-1.1），可免费用于商业与非商业项目。
- 来源：https://github.com/TakWolf/fusion-pixel-font
- 当前状态：尚未把字体文件加入仓库（体积较大，等正式美术阶段再裁剪子集）；界面暂用系统字体 `Microsoft YaHei / PingFang SC / Noto Sans SC`。
- 接入方式：下载 `fusion-pixel-12px-monospaced-zh_hans.woff2` 放到 `public/assets/fonts/`，在 `ui.css` 用 `@font-face` 引入并设为 `#ui` 的首选字体。

## 5. UI 边框规范（九宫格）

- 对话框 / 选项 / 结局卡片统一使用「双层描边」：
  - 外层 2px 浅色描边（#e8e8f0）；
  - 内层 2px 深色描边（#1b1b24），用 `box-shadow: inset` 实现；
  - 圆角为 0，保持像素感。
- 后续换成九宫格贴图时：切图 4px 角 + 1px 可拉伸边，用 `border-image: url(...) 4 fill / 4px repeat` 替换现有 CSS。
- 按钮最小高度 44px（`#ui` 坐标系），保证手机上手指可点。
- 强调色统一为 #ffd76a，危险 / 负向为 #ff7b7b，正向为 #7cf29a。

## 6. 素材生成方式与过程记录

- 主角分层图由 `scripts/generate-art.ts` 程序化绘制并导出 PNG（`npm run art`），未在绘图软件中放大，保持 1:1 原始像素。
- 绘制过程记录在 `docs/art/`：
  - `01-body.png` → `05-fx.png`：逐层叠加（6 倍放大）；
  - `06-walk-strip.png`：走路 6 帧序列；
  - `07-variants.png`：四种外观组合（默认 / 黑眼圈+乌云 / 电脑包+耳机 / 发际线+衬衫）。
- 说明：本项目使用脚本绘制而非 LibreSprite / Piskel 手绘，过程图对应脚本的每一步输出，不伪造软件截图。
