import type Phaser from 'phaser';
import { LAYERS } from '../core/appearance';
import type { Appearance, LayerName } from '../core/appearance';
import { animationKey, ensurePlayerAnimations, ensurePlayerFallback, textureKey } from './playerAssets';

type AnimState = 'walk' | 'idle';

const DEFAULT_VARIANTS: Record<LayerName, string> = {
  body: 'base',
  clothes: 'hoodie',
  hair: 'short',
  face: 'normal',
  fx: 'none',
};
const LUGGAGE_TEXTURE = 'stage-luggage';

function ensureLuggageTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(LUGGAGE_TEXTURE)) return;
  const texture = scene.textures.createCanvas(LUGGAGE_TEXTURE, 18, 24);
  const context = texture?.getContext();
  if (!texture || !context) return;
  context.imageSmoothingEnabled = false;
  context.fillStyle = '#2b2440';
  context.fillRect(3, 5, 12, 15);
  context.fillStyle = '#8a6248';
  context.fillRect(4, 6, 10, 12);
  context.fillStyle = '#d8c9ae';
  context.fillRect(8, 8, 2, 8);
  context.fillStyle = '#1a1a24';
  context.fillRect(5, 20, 3, 3);
  context.fillRect(11, 20, 3, 3);
  context.fillRect(7, 2, 5, 3);
  texture.refresh();
}

/**
 * 分层主角：5 个精灵叠在同一个 Container 里，同时播放同一帧动画。
 * 只负责显示，外观款式由 core 的 computeAppearance 决定。
 */
export class Player {
  readonly container: Phaser.GameObjects.Container;
  private readonly sprites = new Map<LayerName, Phaser.GameObjects.Sprite>();
  private readonly luggage: Phaser.GameObjects.Image;
  private animState: AnimState = 'idle';
  private signature = '';
  private gray = false;

  constructor(private readonly scene: Phaser.Scene, x: number, y: number) {
    ensurePlayerFallback(scene);
    ensurePlayerAnimations(scene);

    this.container = scene.add.container(x, y).setDepth(5);
    ensureLuggageTexture(scene);
    this.luggage = scene.add.image(-24, 0, LUGGAGE_TEXTURE)
      .setOrigin(0.5, 1)
      .setVisible(false);
    this.container.add(this.luggage);
    for (const layer of LAYERS) {
      const variant = DEFAULT_VARIANTS[layer];
      const sprite = scene.add
        .sprite(0, 0, textureKey(layer, variant))
        .setOrigin(0.5, 1);
      this.sprites.set(layer, sprite);
      this.container.add(sprite);
    }
    this.play('idle');
  }

  /** 应用外观；款式变化时闪一下提示玩家 */
  apply(appearance: Appearance): void {
    for (const layer of LAYERS) {
      const sprite = this.sprites.get(layer);
      if (!sprite) continue;
      const key = textureKey(layer, appearance.layers[layer]);
      if (sprite.texture.key !== key) {
        sprite.setTexture(key);
      }
    }

    this.setGray(appearance.gray);

    if (this.signature !== '' && this.signature !== appearance.signature) {
      this.flash();
    }
    this.signature = appearance.signature;
    this.play(this.animState);
  }

  play(state: AnimState): void {
    this.animState = state;
    for (const layer of LAYERS) {
      const sprite = this.sprites.get(layer);
      if (!sprite) continue;
      const variant = sprite.texture.key.split('-').slice(1).join('-');
      const key = animationKey(layer, variant, state);
      if (sprite.anims.currentAnim?.key !== key) {
        sprite.play(key, true);
      }
    }
  }

  setMoving(moving: boolean): void {
    this.play(moving ? 'walk' : 'idle');
  }

  /** 四年前报到时的随行行李；进入下一学年段后由 RoadScene 隐藏。 */
  setLuggageVisible(visible: boolean): void {
    this.luggage.setVisible(visible);
  }

  /** 转身：整层水平镜像 */
  setFacing(direction: 1 | -1): void {
    this.container.setScale(direction, 1);
  }

  private setGray(gray: boolean): void {
    if (this.gray === gray) return;
    this.gray = gray;
    for (const sprite of this.sprites.values()) {
      if (gray) sprite.setTint(0x9a9a9a);
      else sprite.clearTint();
    }
  }

  private flash(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.container.setAlpha(0.35);
    this.scene.tweens.add({
      targets: this.container,
      alpha: 1,
      duration: 120,
      ease: 'Quad.easeOut',
    });
  }
}
