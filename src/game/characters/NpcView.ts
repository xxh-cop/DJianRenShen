/**
 * 单个 NPC 的运行时视图：一张整人 Sprite + 头顶气泡。
 * 行为更新只改世界坐标 / 朝向 / 动画；离屏由 Spawner 回收。
 */
import Phaser from 'phaser';
import { GAME_WIDTH, PLAYER_SCREEN_X } from '../../config';
import { characterFrame, characterLocation, ensureCharacterAnimations, animationKey } from './characterAssets';
import type { NpcSpawn } from '../../core/characters';

const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';
const BUBBLE_HOLD_MS = 2400;
const UMBRELLA_TEXTURE = 'npc-umbrella-overlay';

/** 与离线素材同一像素坐标；伞是独立层，不替代原有背包 / 书本等配件。 */
function ensureUmbrellaTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(UMBRELLA_TEXTURE)) return;
  const graphics = scene.make.graphics(undefined, false);
  graphics.fillStyle(0x4d7bd1, 1);
  graphics.fillRect(3, 0, 26, 3);
  graphics.fillRect(6, 3, 20, 2);
  graphics.fillRect(9, 5, 14, 1);
  graphics.fillStyle(0x35589c, 1);
  graphics.fillRect(9, 5, 14, 1);
  graphics.fillStyle(0x2a2f3d, 1);
  graphics.fillRect(16, 5, 1, 22);
  graphics.fillRect(16, 26, 4, 1);
  graphics.generateTexture(UMBRELLA_TEXTURE, 32, 48);
  graphics.destroy();
}

/** 创建一个已播放待机动画的整人 Sprite；送别长廊等非 Spawner 场景也复用。 */
export function createCharacterSprite(scene: Phaser.Scene, lookId: string, scale = 1): Phaser.GameObjects.Sprite {
  const { key } = characterLocation(lookId);
  ensureCharacterAnimations(scene, lookId);
  const sprite = scene.add.sprite(0, 0, key, characterFrame(lookId, 'idle', 0))
    .setOrigin(0.5, 1)
    .setScale(scale)
    .setVisible(scene.textures.exists(key));
  if (scene.anims.exists(animationKey(lookId, 'idle'))) sprite.play(animationKey(lookId, 'idle'));
  return sprite;
}

/** F6：所有"站在行走带上"的对象按脚底 y 设置 depth，Phaser 自动排序。
 * 统一基准 310 + feetY；和 ParallaxLayer 的 props_walk/props_back/props_front 同一深度区间。
 * 主角额外 +1 保证同 y 时在 NPC 之上。 */
const DEPTH_WALK_BASE = 310;

export class NpcView {
  readonly container: Phaser.GameObjects.Container;
  readonly sprite: Phaser.GameObjects.Sprite;
  readonly bubble: Phaser.GameObjects.Text;
  private readonly umbrella: Phaser.GameObjects.Image;
  worldX: number;
  shown = false;
  private readonly scene: Phaser.Scene;
  private bubbleTimer: Phaser.Time.TimerEvent | null = null;
  private appearTimer: Phaser.Time.TimerEvent | null = null;
  private fading = false;
  private baseScale: number;

  constructor(scene: Phaser.Scene, spawn: NpcSpawn, feetY: number, tint?: number) {
    this.scene = scene;
    this.worldX = spawn.worldX;
    this.baseScale = spawn.scale;
    this.sprite = createCharacterSprite(scene, spawn.lookId, spawn.scale);
    if (tint !== undefined) this.sprite.setTint(tint);
    ensureUmbrellaTexture(scene);
    this.umbrella = scene.add.image(0, 0, UMBRELLA_TEXTURE)
      .setOrigin(0.5, 1)
      .setVisible(Boolean(spawn.look.umbrella));
    if (tint !== undefined) this.umbrella.setTint(tint);

    this.bubble = scene.add.text(0, -52, spawn.bubble ?? '', {
      fontFamily: FONT,
      fontSize: '11px',
      color: '#ffffff',
      backgroundColor: '#252533',
      stroke: '#000000',
      strokeThickness: 3,
      padding: { x: 6, y: 3 },
      wordWrap: { width: 190 },
      align: 'center',
    }).setOrigin(0.5, 1).setAlpha(0);

    // F6：按脚底 y 设置 depth，Phaser 自动按 depth 渲染（大的后画，靠近镜头）。
    // 主角和 NPC 都用同一公式，主角同 y 时再 +1 保证在 NPC 之上。
    this.container = scene.add
      .container(PLAYER_SCREEN_X, feetY, [this.sprite, this.umbrella, this.bubble])
      .setDepth(DEPTH_WALK_BASE + feetY);
    this.container.setData('lookId', spawn.lookId);
  }

  /** 从对象池取出时重置位置、气泡、雨具与显隐。 */
  prepare(spawn: NpcSpawn): void {
    this.worldX = spawn.worldX;
    this.shown = false;
    this.cancelBubbles();
    this.sprite.y = 0;
    this.baseScale = spawn.scale;
    this.sprite.setScale(spawn.scale, spawn.scale);
    this.umbrella.setScale(spawn.scale, spawn.scale);
    this.umbrella.setVisible(Boolean(spawn.look.umbrella));
    this.container.setVisible(true);
  }

  setGray(gray: boolean): void {
    if (gray) {
      this.sprite.setTint(0x9a9a9a);
      this.umbrella?.setTint(0x9a9a9a);
    } else {
      this.sprite.clearTint();
      this.umbrella?.clearTint();
    }
  }

  play(animation: string, rate = 1): void {
    const lookId = String(this.container.getData('lookId'));
    const key = animationKey(lookId, animation);
    if (!this.scene.anims.exists(key)) return;
    // 回收时 anims.stop() 会保留 currentAnim；复用时即使 key 相同也必须重新播放。
    if (this.sprite.anims.currentAnim?.key !== key || !this.sprite.anims.isPlaying) {
      this.sprite.play(key, true);
    }
    this.sprite.anims.timeScale = rate;
  }

  setFacing(direction: 1 | -1): void {
    this.sprite.setScale(this.baseScale * direction, this.baseScale);
    this.umbrella.setScale(this.baseScale * direction, this.baseScale);
  }

  /** 按玩家距离刷新屏幕位置；返回是否仍在屏幕附近。 */
  updatePosition(distance: number, playerScreenX = PLAYER_SCREEN_X): boolean {
    const x = this.worldX - distance + playerScreenX;
    this.container.x = Math.round(x);
    const visible = x > -180 && x < GAME_WIDTH + 180;
    this.container.setVisible(visible);
    return x > -260 && x < GAME_WIDTH + 300;
  }

  /** 离屏回收后，旧 NPC 的延迟台词不能再显示在另一个实例上。 */
  cancelBubbles(): void {
    this.appearTimer?.remove(false);
    this.appearTimer = null;
    this.bubbleTimer?.remove(false);
    this.bubbleTimer = null;
    this.scene.tweens.killTweensOf(this.bubble);
    this.fading = false;
    this.bubble.setAlpha(0).setText('');
  }

  /** 固定 NPC 的专属台词延迟出现；回收 / 销毁时必须取消。 */
  scheduleBubble(line: string, delayMs: number): void {
    this.appearTimer?.remove(false);
    this.appearTimer = this.scene.time.delayedCall(delayMs, () => {
      this.appearTimer = null;
      if (this.container.active && this.container.visible) this.showBubble(line, 3000);
    });
  }

  showBubble(line: string, holdMs = BUBBLE_HOLD_MS): void {
    if (this.fading || !this.bubble.active) return;
    this.bubble.setText(line);
    this.bubbleTimer?.remove(false);
    this.scene.tweens.killTweensOf(this.bubble);
    this.bubble.setAlpha(1);
    this.fading = false;
    this.bubbleTimer = this.scene.time.delayedCall(holdMs, () => {
      if (!this.bubble.active) return;
      this.fading = true;
      this.scene.tweens.add({
        targets: this.bubble,
        alpha: 0,
        duration: 450,
        onComplete: () => { this.fading = false; },
      });
    });
  }

  destroy(): void {
    this.appearTimer?.remove(false);
    this.bubbleTimer?.remove(false);
    this.scene.tweens.killTweensOf(this.bubble);
    this.container.destroy(true);
  }
}
