# D键人生

按住 D，走完大学四年。每走过一次报名，毕业车票上就空一道；游戏结束时，空着的日子会变成你手机日历里的提醒。

## 运行方法

```powershell
npm install
npm run dev        # 本地开发预览
npm run build      # 生产构建（输出 dist/）
npm run preview    # 预览构建产物
```

质量校验：

```powershell
npm run validate                 # 数据 / 可达性 / flag 校验
npm test                         # 全量单元测试
npm run lint:text                # 文案 lint
npm run release-check -- --strict
```

## 玩法

- **按住 D 走路**，经过路牌（机会摊位 / 公告栏 / 门口）会自动停下，按 W 查看并走进机会。
- **机会有窗口期**：不按 W 就会走过去，路牌变灰显示「已截止」。每学期 3 点精力，走进机会消耗 1～2 点；精力用完仍可硬上，但心态 −10。心理中心消耗 0 点。没报名就没有后面的考场：四级、考研、国考、秋招都是这样。
- **大二下岔路口**：选择深造、就业、考公、自由四条路之一；不同路线在后面学期出现不同机会与关键节点。
- **五个小游戏**：抢课、期末逆风、考研 / 国考考场逆风（考前一晚选的两件事会改变难度）、HR 的 6 秒（筛选简历）、秋招面试（深呼吸只有 3 次，太紧张会说不出最好的回答）。
- **人物线**：室友阿卷、老陈、小林，学长程远，心动对象 A/B，以及第一晚便利贴上的心愿；每个人有两种结局，取决于你在路上的互动。
- **结局报告**：毕业车票（点开看现实里的报名时间和官网，选年级导出 .ics 提醒）、你的去向、四个人的四条路、你的简历、建议卡、毕业倒计时、分享图。
- **时长**：一局约 7 分钟，只有这一个版本。旧版长流程已经下线，`src/data/timeline.json` 只留给自动化测试用，不会打包进游戏。

## 资料来源

- 关键节点、考题与机会时间来自公开可查的官方入口：中国研究生招生信息网（yz.chsi.com.cn）、全国推免服务系统（tm.chsi.com.cn）、国家大学生就业服务平台（24365.ncss.cn）、国家公务员局（www.scs.gov.cn）、全国大学英语四六级考试网站（cet.neea.edu.cn）等，详见 `src/data/sources.json` 与游戏内「关于作品」。
- 未核实的节点默认 `verified=false`，不进入 .ics 导出，并在报告里注明「已核实部分」；具体时间以当年官方公告为准。

## 素材来源

- 画面与角色：项目脚本生成（`scripts/generate-art.ts`、`scripts/generate-characters.ts`、`scripts/generate-buildings.ts`）。
- 音乐与环境音：项目脚本合成（`scripts/generate-audio.ts`），按 `public/assets/audio/manifest.json` 裁剪重编码。
- 字体：Fusion Pixel Font，SIL Open Font License 1.1（`public/assets/fonts/LICENSE-OFL.txt`）。
- 完整登记见 `docs/credits.md`。

## AI 使用说明

- 使用 TraeCode 内的 AI 助手协助代码、校验与部分文案初稿；未使用 AI 生成图片、语音或视频。
- 所有数值、来源标注与措辞由项目作者审核后提交；详细记录见 `docs/ai-usage.md` 与 `docs/devlog.md`。
- 创作过程与改版对比见 `docs/devlog.md`、`docs/evidence/`。

## 目录

- `src/core/`：纯逻辑（状态、条件、调度、机会、结局、报告、考题、送别）
- `src/data/`：事件、时间轴、机会、结局、题库、来源与人物数据
- `src/scenes/`、`src/ui/`、`src/game/`：Phaser 场景、DOM 报告与标题 / 设置界面
- `scripts/`：校验、测试、模拟、素材生成与发布检查
- `docs/`：设定集（`story-v2.md`）、开发日志、素材登记、提交材料（`docs/submission/`）
