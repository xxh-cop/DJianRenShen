/**
 * 机会路牌 / 摊位的 Phaser 渲染组件。
 * 自包含 Container：招牌立柱 + 顶部面板 + 状态驱动的 Tint / Alpha / 发光。
 *
 * 状态 → 视觉（T5 扩展 previewed）：
 *   upcoming    → 隐藏（还没到 at 位置）
 *   previewed   → 灰色预告牌 "下周截止"（情报预告提前一屏出现）
 *   open_ready  → 正常显示 + 发光环 + "↑ W" 提示气泡（主角头顶）
 *   open_blocked → 正常显示 + 上锁 + hint 气泡（靠近时）
 *   taken       → 淡出 + 向上滑 + 消失
 *   missed      → 变灰 + "已截止" 红标
 */
import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
import type { WindowSign, WindowStatus } from '../../core/types';

/** T5：机会状态机的 6 种状态（比旧 WindowStatus 多 previewed） */
export type OpportunityViewStatus = WindowStatus | 'previewed';

const POLE_COLOR = 0x6e4a2e;     // 立柱深棕
const SIGN_BG = 0xf5e6b8;        // 面板浅米黄
const SIGN_GRAY = 0x888888;      // missed 变灰
const SIGN_TAKEN_ALPHA = 0.3;    // taken 后淡出

export class WindowSignView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Image;
  private readonly pole: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly badge: Phaser.GameObjects.Image;
  /** "↑ W" 提示气泡，主角头顶跟随 */
  private readonly prompt: Phaser.GameObjects.Text;
  /** 牌子上方小字：现实里的月份（取 month 字段，没有就不显示） */
  private readonly monthHint: Phaser.GameObjects.Text | null;

  /** 当前世界坐标（local distance in scene） */
  public worldX = 0;
  /** 点击牌面 / 气泡时的回调（快速模式用于抓机会） */
  public onTap: (() => void) | null = null;
  /** T5：扩展为 6 种状态（含 previewed） */
  public status: OpportunityViewStatus = 'upcoming';
  /** 机会的前置条件未满足原因（T5 open_blocked 时显示） */
  public lockedText = '';
  /** 进入 open_ready/open_blocked 时是否已播过摇晃动画 */
  private shaken = false;
  /** 上一次已套用的状态 / 提示可见性；状态没变就不重复 setText / setColor（那会重绘文字纹理）。 */
  private appliedStatus: OpportunityViewStatus | null = null;
  private appliedReady: boolean | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    public readonly sign: WindowSign,
  ) {
    this.container = scene.add.container(0, 0).setDepth(700);
    this.pole = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 1).setDisplaySize(6, 44).setTint(POLE_COLOR);
    this.panel = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(72, 24).setTint(SIGN_BG);
    this.glow = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(88, 40).setTint(0xfff4c0).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    this.badge = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(56, 14).setTint(0xffffff).setAlpha(0);

    // 面板文字（路牌上的短名）
    const label = scene.add.text(0, -1, signLabel(sign), {
      fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
      fontSize: '11px',
      color: '#2a1a0c',
      fontStyle: 'bold',
    }).setOrigin(0.5, 0.5).setDepth(1);

    const panelWidth = Math.max(72, Math.ceil(label.width) + 16);
    this.panel.setDisplaySize(panelWidth, 24);
    this.glow.setDisplaySize(panelWidth + 12, 34);

    const cost = (sign as unknown as { cost?: number }).cost ?? 0;
    const isTouch = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    const promptBase = isTouch ? '点牌子走进去' : '按 W 走进去';
    const promptText = cost > 0 ? `${promptBase} · 精力 −${cost}` : promptBase;
    this.prompt = scene.add.text(0, 0, promptText, {
      fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
      fontSize: '12px',
      color: '#ffe066',
      backgroundColor: '#5a3826',
      padding: { x: 4, y: 2 },
      fontStyle: 'bold',
    }).setOrigin(0.5, 1).setDepth(900).setAlpha(0);

    this.panel.setInteractive({ useHandCursor: true });
    this.prompt.setInteractive({ useHandCursor: true });
    this.panel.on('pointerdown', () => this.onTap?.());
    this.prompt.on('pointerdown', () => this.onTap?.());

    // panel 上的"已截止"覆盖层（missed 时显示）
    const expired = scene.add.text(0, -1, '已截止', {
      fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
      fontSize: '10px',
      color: '#ff3b3b',
    }).setOrigin(0.5, 0.5).setDepth(2).setAlpha(0);

    // 牌子上方小字：现实里的月份（取 month 字段，没有就不显示）
    const month = (sign as { month?: string }).month;
    this.monthHint = month
      ? scene.add.text(0, -44, `现实里 ${month}`, {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontSize: '11px',
          color: '#ffd76a',
          fontStyle: 'bold',
          backgroundColor: '#2a1a0c',
          stroke: '#2a1a0c',
          strokeThickness: 2,
        }).setOrigin(0.5, 0.5).setDepth(1).setAlpha(0)
      : null;

    // 组装：panel 在最底 (0,0)，panel 往上提 12px（立柱顶端 + 面板），glow 在 panel 后面一圈
    const children = [this.glow, this.pole, this.panel, label, expired];
    if (this.monthHint) children.push(this.monthHint);
    this.container.add(children);
    // pole at x=0, y=0 (anchor bottom); panel at x=0, y=-24 (刚好叠 pole 顶)
    this.pole.setPosition(0, 32);
    this.panel.setPosition(0, -24);
    label.setPosition(0, -24);
    expired.setPosition(0, -24);
    this.glow.setPosition(0, -24);
    this.badge.setPosition(0, -24);
    this.monthHint?.setPosition(0, -44);

    // 缓存 expired / label 引用，方便状态切换
    (this as any)._expired = expired;
    (this as any)._label = label;

    this.container.setVisible(false);
  }

  /** 每帧更新 —— 状态驱动视觉 + 世界→屏幕坐标 */
  update(distance: number, playerScreenX: number, isPlayerReady: boolean): void {
    const screenX = Math.round(playerScreenX + (this.worldX - distance) * 1.0); // 路牌走 props_walk band（factor=1.0）
    this.container.x = screenX;
    const onScreen = screenX > -120 && screenX < GAME_WIDTH + 120;

    if (this.status === 'taken') {
      // taken 之后位置 / 透明度交给淡出补间，不能再每帧覆盖（否则补间失效，牌子永远不消失）。
      this.container.setVisible(onScreen);
    } else {
      this.container.y = 284;  // 后带位置，立柱底端
      this.prompt.setPosition(screenX, this.monthHint ? 229 : 242); // 气泡始终停在牌子正上方
      // 视口裁剪
      this.container.setVisible(onScreen && this.status !== 'upcoming');
    }

    if (this.status !== this.appliedStatus || isPlayerReady !== this.appliedReady) {
      this.appliedStatus = this.status;
      this.appliedReady = isPlayerReady;
      this.applyStatusVisual(isPlayerReady);
    }
    // open_ready 的呼吸发光是唯一需要每帧刷新的视觉。
    if (this.status === 'open_ready') {
      this.glow.setAlpha(0.45 + Math.sin(this.scene.time.now / 200) * 0.15);
    }
  }

  private applyStatusVisual(isPlayerReady: boolean): void {
    const label = (this as any)._label as Phaser.GameObjects.Text;
    const expired = (this as any)._expired as Phaser.GameObjects.Text;

    switch (this.status) {
      case 'upcoming':
        this.container.setVisible(false);
        this.prompt.setAlpha(0);
        this.monthHint?.setAlpha(0);
        break;

      case 'previewed':
        // T5：情报预告牌——灰色半透明，显示"下周截止"
        this.container.setAlpha(0.55);
        this.panel.setTint(0xdddddd);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
        expired.setAlpha(0);
        this.monthHint?.setAlpha(0);
        label.setText(`${signLabel(this.sign)} · 预告`);
        label.setColor('#888888');
        break;

      case 'open_ready':
        this.container.setAlpha(1);
        this.panel.setTint(SIGN_BG);
        this.glow.setAlpha(0.45 + Math.sin(this.scene.time.now / 200) * 0.15); // 呼吸发光
        this.prompt.setAlpha(isPlayerReady ? 1 : 0);
        expired.setAlpha(0);
        this.monthHint?.setAlpha(1);
        label.setText(signLabel(this.sign));
        label.setColor('#2a1a0c');
        this.shakeOnce();
        break;

      case 'open_blocked':
        this.container.setAlpha(1);
        this.panel.setTint(0xe0d8c8);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
        expired.setAlpha(0);
        this.monthHint?.setAlpha(0);
        label.setText(`🔒 ${signLabel(this.sign)}`);
        label.setColor('#993333');
        this.shakeOnce();
        break;

      case 'taken':
        this.container.setAlpha(SIGN_TAKEN_ALPHA);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
        this.monthHint?.setAlpha(0);
        // 淡出 + 上移
        if (this.container.y > 220) {
          this.scene.tweens.add({
            targets: this.container,
            y: '-=30',
            alpha: 0,
            duration: 400,
            ease: 'Quad.easeIn',
          });
        }
        break;

      case 'missed':
        this.container.setAlpha(1);
        this.panel.setTint(SIGN_GRAY);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
        expired.setAlpha(1);
        label.setAlpha(0);
        this.monthHint?.setAlpha(0);
        break;
    }
  }

  private shakeOnce(): void {
    if (this.shaken) return;
    this.shaken = true;
    this.scene.tweens.add({
      targets: this.container,
      x: '+=4',
      duration: 40,
      yoyo: true,
      repeat: 2,
      ease: 'Quad.easeOut',
    });
  }

  destroy(): void {
    this.container.destroy();
    this.prompt.destroy();
    this.monthHint?.destroy();
  }
}

/** 路牌短名：剥掉 TODO(content) 占位壳，返回 player 可见的名字 */
function signLabel(sign: WindowSign | { name: string }): string {
  let s = sign.name ?? '';
  s = s.trim().replace(/^TODO\(|\)$/g, '');
  return s || '机会';
}
