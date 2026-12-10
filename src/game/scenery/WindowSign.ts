/**
 * 机会路牌的 Phaser 渲染组件。
 * 是一个自包含的 Container：招牌立柱 + 顶部面板 + 状态驱动的 Tint / Alpha / 发光。
 *
 * 状态 → 视觉：
 *   upcoming    → 隐藏（还没到 at 位置）
 *   open_ready  → 正常显示 + 发光环 + "↑ W" 提示气泡（主角头顶）
 *   open_blocked → 正常显示 + hint 气泡（靠近时）
 *   taken       → 淡出 + 向上滑 + 消失
 *   missed      → 变灰 + "已截止" 红标
 *
 * 路牌立在后带（y=284），panel 顶部抬到 y≈240，不挡主角（y=330）。
 */
import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
import type { WindowSign, WindowStatus } from '../../core/types';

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

  /** 当前世界坐标（local distance in scene） */
  public worldX = 0;
  public status: WindowStatus = 'upcoming';
  /** 进入 open_ready/open_blocked 时是否已播过摇晃动画 */
  private shaken = false;

  constructor(
    private readonly scene: Phaser.Scene,
    public readonly sign: WindowSign,
  ) {
    this.container = scene.add.container(0, 0).setDepth(5);
    this.pole = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 1).setDisplaySize(6, 60).setTint(POLE_COLOR);
    this.panel = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(72, 24).setTint(SIGN_BG);
    this.glow = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(88, 40).setTint(0xfff4c0).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    this.badge = scene.add.image(0, 0, '__blank_pixel').setOrigin(0.5, 0.5).setDisplaySize(56, 14).setTint(0xffffff).setAlpha(0);

    // 面板文字（路牌上的短名）
    const label = scene.add.text(0, -1, sign.name.replace(/^TODO\(|\)$/g, ''), {
      fontFamily: '10px "Microsoft YaHei", "PingFang SC", sans-serif',
      color: '#2a1a0c',
      fontStyle: 'bold',
    }).setOrigin(0.5, 0.5).setDepth(1);

    this.prompt = scene.add.text(0, 0, '↑ W', {
      fontFamily: 'bold 11px "Microsoft YaHei", sans-serif',
      color: '#ffe066',
      backgroundColor: '#5a3826',
      padding: { x: 4, y: 2 },
    }).setOrigin(0.5, 1).setDepth(10).setAlpha(0);

    // panel 上的"已截止"覆盖层（missed 时显示）
    const expired = scene.add.text(0, -1, '已截止', {
      fontFamily: 'bold 9px sans-serif',
      color: '#ff3b3b',
    }).setOrigin(0.5, 0.5).setDepth(2).setAlpha(0);

    // 组装：panel 在最底 (0,0)，panel 往上提 12px（立柱顶端 + 面板），glow 在 panel 后面一圈
    this.container.add([this.glow, this.pole, this.panel, label, expired]);
    // pole at x=0, y=0 (anchor bottom); panel at x=0, y=-24 (刚好叠 pole 顶)
    this.pole.setPosition(0, 6);
    this.panel.setPosition(0, -24);
    label.setPosition(0, -24);
    expired.setPosition(0, -24);
    this.glow.setPosition(0, -24);
    this.badge.setPosition(0, -24);

    // 缓存 expired / label 引用，方便状态切换
    (this as any)._expired = expired;
    (this as any)._label = label;

    this.container.setVisible(false);
  }

  /** 每帧更新 —— 状态驱动视觉 + 世界→屏幕坐标 */
  update(distance: number, playerScreenX: number, isPlayerReady: boolean): void {
    const screenX = Math.round(playerScreenX + (this.worldX - distance) * 1.0); // 路牌走 props_walk band（factor=1.0）
    this.container.x = screenX;
    this.container.y = 284;  // 后带位置，立柱底端

    // 视口裁剪
    this.container.setVisible(screenX > -120 && screenX < GAME_WIDTH + 120);

    this.applyStatusVisual(isPlayerReady);
  }

  private applyStatusVisual(isPlayerReady: boolean): void {
    const label = (this as any)._label as Phaser.GameObjects.Text;
    const expired = (this as any)._expired as Phaser.GameObjects.Text;

    switch (this.status) {
      case 'upcoming':
        this.container.setVisible(false);
        this.prompt.setAlpha(0);
        break;

      case 'open_ready':
        this.container.setAlpha(1);
        this.panel.setTint(SIGN_BG);
        this.glow.setAlpha(0.45 + Math.sin(this.scene.time.now / 200) * 0.15); // 呼吸发光
        this.prompt.setAlpha(isPlayerReady ? 1 : 0);
        expired.setAlpha(0);
        this.shakeOnce();
        break;

      case 'open_blocked':
        this.container.setAlpha(1);
        this.panel.setTint(0xe0d8c8);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
        expired.setAlpha(0);
        this.shakeOnce();
        break;

      case 'taken':
        this.container.setAlpha(SIGN_TAKEN_ALPHA);
        this.glow.setAlpha(0);
        this.prompt.setAlpha(0);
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
        label.setAlpha(0.4);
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
  }
}
