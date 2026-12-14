/**
 * C5 岔路口 Phaser 渲染组件（N56 四路版本）。
 *
 * 视觉：4 条分开的车道（上斜↑ / 平直→ / 下斜↓ / 更陡下斜⇣），各 1 块路牌。
 * 交互：roadscene 控停 → 此组件管高亮切换 (W/S) → 按 D 确认 → 室友沿未选路退场。
 *
 * 坐标基准：player x=192, y=330 (lane mid)。
 * 岔路口车道发散在 player 前方 ~320px（局部 distance 正好是 fork.at 时，player 距路口视觉中心 ≈ at*factor-192）
 */
import Phaser from 'phaser';
import { PLAYER_SCREEN_X } from '../../config';
import type { ForkBranch, ForkSign } from '../../core/types';

const BRANCH_HILITE = 0xffe066;
const BRANCH_LANE_COLOR = 0x6e4a2e;
const BRANCH_LANE_GRAY = 0xaaaaaa;

/** 某分支的车道 + 路牌 + 高亮 + 室友占位 */
interface BranchView {
  branch: ForkBranch;
  container: Phaser.GameObjects.Container;
  lane: Phaser.GameObjects.Image;     // 车道 sprite（向上/平直/向下倾斜）
  sign: Phaser.GameObjects.Image;      // 路牌面板
  label: Phaser.GameObjects.Text;      // 分支名文字
  hint: Phaser.GameObjects.Text;       // 锁定时的 hint 气泡（默认 hidden）
  highlight: Phaser.GameObjects.Image;  // 高亮光环（默认 alpha=0）
  isReady: boolean;                    // branchReady 缓存
  /** 选中分支时沿此路走出去的室友 NPC（占位，由 RoadScene 决定是否创建） */
  companion?: Phaser.GameObjects.Container;
}

export class ForkRoad {
  private branches: BranchView[] = [];
  private highlighted = 0;  // 当前高亮分支 index
  private resolved = false; // 玩家已确认选路
  private resolving = false; // 正在播放室友退场动画

  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * 激活岔路口——根据 fork 定义构建 4 车道 + 4 路牌。
   * 调用时机：RoadScene 在 forkStatus=active 时。
   *
   * @param fork           岔路口定义
   * @param isReady        分支是否满足条件（锁/解锁）
   * @param careerTalkDone 是否已走过"生涯规划讲座"（显示 keyNode 预告行）
   */
  activate(
    fork: ForkSign,
    isReady: (b: ForkBranch) => boolean,
    careerTalkDone = false,
  ): void {
    this.branches = [];
    this.highlighted = 0;
    this.resolved = false;
    this.resolving = false;

    // 四条车道在 player 前方 ~+120px 处开始发散，延伸到 player 前方 +340px
    const laneStartX = PLAYER_SCREEN_X + 120;
    const laneEndX = PLAYER_SCREEN_X + 360;
    const SIGN_W = 128;

    fork.branches.forEach((branch) => {
      const container = this.scene.add.container(0, 0).setDepth(800);
      const isRd = isReady(branch);

      // 车道视觉：斜条（更粗一些，四车道更明显）
      const laneColor = isRd ? BRANCH_LANE_COLOR : BRANCH_LANE_GRAY;
      const laneRect = this.scene.add.image(0, 0, '__blank_pixel')
        .setOrigin(0, 0.5)
        .setDisplaySize(laneEndX - laneStartX, 16)
        .setTint(laneColor)
        .setAngle(laneAngle(branch.laneHint))
        .setAlpha(0.85);

      // 路牌面板：在车道起点上方，更大的容器以容纳多文字（N56 四路版本）
      const signH = careerTalkDone && branch.keyNode ? 50 : 38;
      const signBg = this.scene.add.image(0, 0, '__blank_pixel')
        .setOrigin(0.5, 0.5)
        .setDisplaySize(SIGN_W, signH)
        .setTint(isRd ? 0xf5e6b8 : 0xcccccc);

      // 分支名（加大字号）
      const labelText = stripTodo(branch.label);
      const label = this.scene.add.text(0, 0, labelText, {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: 'bold 13px',
        color: isRd ? '#2a1a0c' : '#666666',
      }).setOrigin(0.5, 0).setPosition(0, 4);

      // 说明文案
      const descText = branch.description ? stripTodo(branch.description) : '';
      const description = this.scene.add.text(0, 0, descText, {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: '9px',
        color: isRd ? '#6b5233' : '#888888',
        wordWrap: { width: SIGN_W - 12 },
      }).setOrigin(0.5, 0).setPosition(0, 20);

      // 生涯规划后显示的关键节点预告行
      const keyText = (careerTalkDone && branch.keyNode) ? `→ ${stripTodo(branch.keyNode)}` : '';
      const keyNode = this.scene.add.text(0, 0, keyText, {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#b34700',
      }).setOrigin(0.5, 0).setPosition(0, signH - 14).setAlpha(careerTalkDone ? 1 : 0);

      // 同行者名字（companion id → cast nickname 由 RoadScene 或 render 层查；这里先写 id 占位）
      const companionName = companionDisplayName(branch.companion);
      const companionText = this.scene.add.text(0, 0, companionName, {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: '9px',
        color: '#555555',
      }).setOrigin(0.5, 1).setPosition(0, signH + 2);

      // 锁定提示气泡
      const hintText = branch.hint ? stripTodo(branch.hint) : '';
      const hint = this.scene.add.text(0, 0, hintText, {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: '10px',
        color: '#993333',
        backgroundColor: '#fff5f5',
        padding: { x: 3, y: 1 },
      }).setOrigin(0.5, 1).setAlpha(0);

      // 高亮光环（选中分支时 alpha 渐显）
      const highlight = this.scene.add.image(0, 0, '__blank_pixel')
        .setOrigin(0.5, 0.5)
        .setDisplaySize(SIGN_W + 10, signH + 8)
        .setTint(BRANCH_HILITE)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(0);

      // 摆放位置：根据 laneHint 在车道起点上
      const laneY = laneYForHint(branch.laneHint);
      const laneStart = { x: laneStartX, y: laneY };
      laneRect.setPosition(laneStart.x, laneStart.y);
      signBg.setPosition(laneStart.x, laneStart.y - signH / 2 - 10);
      label.setPosition(laneStart.x, signBg.y - signH / 2 + 4);
      description.setPosition(laneStart.x, signBg.y - signH / 2 + 20);
      keyNode.setPosition(laneStart.x, signBg.y + signH / 2 - 14);
      highlight.setPosition(laneStart.x, signBg.y);
      companionText.setPosition(laneStart.x, signBg.y + signH / 2 + 2);
      hint.setPosition(laneStart.x, signBg.y - signH / 2 - 8);

      container.add([laneRect, highlight, signBg, label, description, keyNode, companionText, hint]);
      container.setVisible(true);

      this.branches.push({
        branch,
        container,
        lane: laneRect,
        sign: signBg,
        label,
        hint,
        highlight,
        isReady: isRd,
      });
    });

    // E5：触屏点击 → 高亮该分支 + 确认（每个 branch 在 push 后绑定，保证 idx 正确）
    this.branches.forEach((bv, idx) => {
      bv.container.setSize(SIGN_W + 20, bv.sign.displayHeight + 14).setInteractive({ useHandCursor: true });
      bv.container.on('pointerdown', () => {
        if (this.resolved || this.resolving) return;
        this.highlighted = idx;
        this.updateHighlightVisual();
        this.confirm();
      });
    });

    this.updateHighlightVisual();
  }

  /** W/↑ 切高亮（index 循环）；返回当前高亮分支 */
  cycleHighlight(direction: 1 | -1): ForkBranch {
    if (this.branches.length === 0 || this.resolved) return null as any;
    this.highlighted = (this.highlighted + direction + this.branches.length) % this.branches.length;
    this.updateHighlightVisual();
    return this.branches[this.highlighted].branch;
  }

  /** 当前高亮分支（可用来检查 ready / 读 laneHint 等） */
  get currentBranch(): ForkBranch | null {
    if (this.branches.length === 0) return null;
    return this.branches[this.highlighted].branch;
  }

  /** 当前高亮分支是否 ready —— 渲染层用来决定 confirm 按钮是否弹反馈 */
  get currentReady(): boolean {
    if (this.branches.length === 0) return false;
    return this.branches[this.highlighted].isReady;
  }

  /**
   * 玩家按 D 确认选路：
   *  - 非 ready 分支 → 弹 hint 气泡闪红 + 短震屏，不 resolve
   *  - ready 分支 → 室友沿未选路退场 + 淡出分叉车道 + 返回选中 branch
   * RoadScene 收到返回值后调 chooseBranch() 写 state 并恢复前进。
   */
  confirm(): ForkBranch | null {
    if (this.branches.length === 0 || this.resolved) return null;
    const bv = this.branches[this.highlighted];
    if (!bv.isReady) {
      // hint 气泡闪一下 + 轻微 screen shake
      this.scene.tweens.add({ targets: bv.hint, alpha: { from: 1, to: 0 }, duration: 900 });
      bv.hint.setAlpha(1);
      this.scene.cameras.main.shake(120, 0.004);
      return null;
    }
    this.resolved = true;
    this.resolving = true;

    // 其他分支淡出 + 选中分支高亮保留 → RoadScene 后续恢复前进
    this.branches.forEach((b, i) => {
      if (i === this.highlighted) {
        // 选中分支：高亮放大后淡出（室友走进去）
        this.scene.tweens.add({
          targets: [b.container],
          alpha: { from: 1, to: 0 },
          duration: 1200,
          delay: 400,
          ease: 'Quad.easeIn',
        });
      } else {
        // 未选中分支：车道淡出，模拟室友沿此路走远
        const other = b;
        this.scene.tweens.add({
          targets: [other.lane],
          alpha: { from: 0.85, to: 0 },
          duration: 900,
          ease: 'Quad.easeIn',
        });
        this.scene.tweens.add({
          targets: [other.sign, other.label, other.highlight, other.hint],
          alpha: { from: 1, to: 0 },
          duration: 700,
          ease: 'Quad.easeIn',
        });
      }
    });

    // 1.2s 后标记 resolving=false，RoadScene 可以恢复前进
    this.scene.time.delayedCall(1300, () => { this.resolving = false; });
    return bv.branch;
  }

  /** RoadScene 恢复前进后清理 */
  cleanup(): void {
    this.branches.forEach((b) => b.container.destroy());
    this.branches = [];
  }

  /** 是否正在播放 resolve 动画（RoadScene 期间不再响应其他输入） */
  get busy(): boolean { return this.resolving; }
  get active(): boolean { return this.branches.length > 0 && !this.resolved; }

  private updateHighlightVisual(): void {
    this.branches.forEach((b, i) => {
      if (i === this.highlighted) {
        this.scene.tweens.add({
          targets: b.highlight,
          alpha: { from: b.highlight.alpha, to: 0.5 },
          duration: 120,
        });
      } else {
        b.highlight.setAlpha(0);
      }
      // 锁定分支始终显示 hint
      if (!b.isReady && b.branch.hint) b.hint.setAlpha(1);
      else b.hint.setAlpha(0);
    });
  }
}

/** laneHint → 车道倾斜角度（°）—— 正值向上斜；'deep' 更陡下斜（N56 四路岔路口） */
function laneAngle(hint: 'up' | 'mid' | 'down' | 'deep'): number {
  switch (hint) {
    case 'up': return -16;
    case 'deep': return 22;
    case 'down': return 14;
    default: return 0;
  }
}

/** laneHint → 车道 y 起点（player y=330 为 mid；N56 四车道均匀分布互不遮挡） */
function laneYForHint(hint: 'up' | 'mid' | 'down' | 'deep'): number {
  switch (hint) {
    case 'up': return 286;
    case 'deep': return 384;
    case 'down': return 346;
    default: return 316;
  }
}

/** companion id → 路牌上显示的名字（ForkRoad 不依赖 cast.json，这里硬编码映射） */
function companionDisplayName(id: string | undefined): string {
  if (!id) return '';
  const map: Record<string, string> = {
    juan: '阿卷同行',
    chen: '老陈同行',
    lin: '小林同行',
    senior: '学长同行',
    crush: '心动同行',
  };
  return map[id] ?? `${id} 同行`;
}

/** 剥掉 TODO(content) 占位壳 */
function stripTodo(raw: string | undefined): string {
  if (!raw) return '';
  let s = raw.trim();
  if (s.startsWith('TODO(') && s.endsWith(')')) s = s.slice(5, -1).trim();
  return s;
}
