import type Phaser from 'phaser';
import type { LayerName } from '../core/appearance';

export const PLAYER_FRAME_WIDTH = 32;
export const PLAYER_FRAME_HEIGHT = 48;
export const WALK_FRAMES = 6;
export const IDLE_FRAMES = 2;

/** 每个图层可用的款式，必须与 public/assets/player 下的文件一致 */
export const PLAYER_LAYERS: Record<LayerName, string[]> = {
  body: ['base'],
  clothes: ['hoodie', 'shirt', 'sport'],
  hair: ['short', 'bob', 'messy', 'recede1', 'recede2'],
  face: ['normal', 'dark_circles'],
  fx: ['none', 'cloud', 'rain', 'laptop', 'headphones', 'laptop_headphones'],
};

export function textureKey(layer: LayerName, variant: string): string {
  return `${layer}-${variant}`;
}

export function animationKey(layer: LayerName, variant: string, state: 'walk' | 'idle'): string {
  return `${textureKey(layer, variant)}-${state}`;
}

/** 把主角所有图层精灵图加入加载队列 */
export function preloadPlayer(scene: Phaser.Scene): void {
  for (const [layer, variants] of Object.entries(PLAYER_LAYERS)) {
    for (const variant of variants) {
      const key = textureKey(layer as LayerName, variant);
      if (scene.textures.exists(key)) continue;
      scene.load.spritesheet(key, `/assets/player/${key}.png`, {
        frameWidth: PLAYER_FRAME_WIDTH,
        frameHeight: PLAYER_FRAME_HEIGHT,
      });
    }
  }
}

/** 为每个图层款式创建走路 / 待机动画，帧序完全一致 */
export function ensurePlayerAnimations(scene: Phaser.Scene): void {
  for (const [layer, variants] of Object.entries(PLAYER_LAYERS)) {
    for (const variant of variants) {
      const key = textureKey(layer as LayerName, variant);
      const walkKey = animationKey(layer as LayerName, variant, 'walk');
      const idleKey = animationKey(layer as LayerName, variant, 'idle');

      if (!scene.anims.exists(walkKey)) {
        scene.anims.create({
          key: walkKey,
          frames: scene.anims.generateFrameNumbers(key, { start: 0, end: WALK_FRAMES - 1 }),
          frameRate: 10,
          repeat: -1,
        });
      }
      if (!scene.anims.exists(idleKey)) {
        scene.anims.create({
          key: idleKey,
          frames: scene.anims.generateFrameNumbers(key, {
            start: WALK_FRAMES,
            end: WALK_FRAMES + IDLE_FRAMES - 1,
          }),
          frameRate: 2,
          repeat: -1,
        });
      }
    }
  }
}
