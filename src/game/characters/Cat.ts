/**
 * 橘猫表现：走 / 坐 / 趴 / 蹭腿 / 跟随五组动画。
 * 只读取既有 feedCat / cat_friend，不改剧情、关系值或结局。
 * 与 NPC 一样使用场景局部世界坐标：跟随结束后留在原地，玩家继续走就会把它落在身后。
 */
import Phaser from 'phaser';
import { PLAYER_SCREEN_X } from '../../config';
import { catAnimationKey, ensureCatAnimations } from './characterAssets';

export type CatMode = 'walk' | 'sit' | 'lie' | 'rub' | 'follow';

const FOLLOW_SECONDS = 12;
const FOLLOW_DISTANCE = 44;
const CATCH_UP_SPEED = 285;
const RUB_DISTANCE = 30;

export class Cat {
  readonly sprite: Phaser.GameObjects.Sprite;
  /** 场景局部世界 x；由 RoadScene 在切场景时归零重建。 */
  worldX: number;
  private mode: CatMode | null = null;
  private followFor = FOLLOW_SECONDS;
  private facing: 1 | -1 = 1;
  private readonly following: boolean;

  constructor(scene: Phaser.Scene, worldX: number, feetY: number, following = true) {
    ensureCatAnimations(scene);
    this.worldX = worldX;
    this.following = following;
    // F6：橘猫 depth 和 NPC / Player 同公式——310 + feetY。
    this.sprite = scene.add.sprite(following ? PLAYER_SCREEN_X + 190 : 0, feetY, 'characters-cat', 4)
      .setOrigin(0.5, 1)
      // F6：橘猫 depth 和 Player 同层（Player=307+y+1，这里=309+y，差 1 保证猫略前）
      .setDepth(309 + feetY);
    this.setMode(following ? 'follow' : 'sit');
  }

  setMode(mode: CatMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    const key = catAnimationKey(mode);
    if (this.sceneAnimsExists(key)
      && (this.sprite.anims.currentAnim?.key !== key || !this.sprite.anims.isPlaying)) {
      this.sprite.play(key, true);
    }
  }

  private sceneAnimsExists(key: string): boolean {
    return this.sprite.scene.anims.exists(key);
  }

  /**
   * @param dt 秒
   * @param playerMoving 玩家是否按住前进
   * @param playerWorldX 玩家在当前场景的局部 x
   * @param playerScreenX 玩家当前屏幕 x（站台固定镜头下随 distance 推进）
   */
  update(
    dt: number,
    playerMoving: boolean,
    playerWorldX: number,
    playerScreenX = PLAYER_SCREEN_X,
  ): boolean {
    const offset = this.worldX - playerWorldX;
    if (this.following && this.followFor > 0) {
      this.followFor = Math.max(0, this.followFor - dt);
      const targetX = playerWorldX + (playerMoving ? FOLLOW_DISTANCE : RUB_DISTANCE);
      const gap = targetX - this.worldX;
      if (gap > 3) {
        // 猫以自己的速度追向目标点；玩家过快时会暂时落后，不会瞬跳或滑步。
        this.worldX += Math.min(gap, CATCH_UP_SPEED * dt);
        this.facing = 1;
        this.setMode(playerMoving ? 'follow' : 'walk');
      } else if (!playerMoving) {
        this.facing = -1;
        this.setMode('rub');
      } else {
        this.setMode('follow');
      }
      if (this.followFor === 0) {
        this.facing = 1;
        this.setMode('sit');
      }
    } else {
      // 停止跟随后只做原地动作，不再瞬移回主角身边。
      this.setMode(offset < -20 ? 'sit' : 'lie');
    }

    const screenX = Math.round(this.worldX - playerWorldX + playerScreenX);
    this.sprite.x = screenX;
    this.sprite.setFlipX(this.facing === -1);
    this.sprite.setVisible(screenX > -80 && screenX < 720);
    return screenX > -100;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
