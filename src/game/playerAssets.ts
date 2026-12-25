import type Phaser from 'phaser';
import { assetUrl } from '../core/assetUrl';
import type { LayerName } from '../core/appearance';

export const PLAYER_FRAME_WIDTH = 32;
export const PLAYER_FRAME_HEIGHT = 48;
/** T1：侧视 6 帧走路 + 2 帧待机 = 8 帧（全部 PNG 宽 256px = 8×32px） */
export const WALK_FRAMES = 6;
export const IDLE_FRAMES = 2;
export const WALK_FPS = 12;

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
      scene.load.spritesheet(key, assetUrl(`player/${key}.png`), {
        frameWidth: PLAYER_FRAME_WIDTH,
        frameHeight: PLAYER_FRAME_HEIGHT,
      });
    }
  }
}

interface FallbackPalette {
  skin: string;
  cloth: string;
  hair: string;
}

/** 简单像素小人：仅在对应精灵图加载失败时兜底，避免 Phaser 显示成方块 */
function drawFallbackLayer(
  context: CanvasRenderingContext2D,
  layer: LayerName,
  variant: string,
): void {
  const palette: FallbackPalette = { skin: '#e8b98d', cloth: '#4d7bd1', hair: '#3a2b22' };
  if (layer === 'hair' && variant === 'bob') palette.hair = '#5a3a2a';
  if (layer === 'clothes' && variant === 'shirt') palette.cloth = '#d8dce8';
  if (layer === 'clothes' && variant === 'sport') palette.cloth = '#3f8f6b';

  for (let frame = 0; frame < WALK_FRAMES + IDLE_FRAMES; frame++) {
    const ox = frame * PLAYER_FRAME_WIDTH;
    const walking = frame < WALK_FRAMES;
    const swing = walking ? Math.round(Math.sin((frame / WALK_FRAMES) * Math.PI * 2) * 2) : 0;
    const bob = walking && frame % 3 === 2 ? 1 : 0;

    if (layer === 'body') {
      context.fillStyle = palette.skin;
      context.fillRect(ox + 11, 10 + bob, 10, 9); // 头
      context.fillRect(ox + 11, 19 + bob, 10, 14); // 躯干
      context.fillRect(ox + 11 + swing, 33, 4, 11); // 左腿
      context.fillRect(ox + 17 - swing, 33, 4, 11); // 右腿
    } else if (layer === 'clothes') {
      context.fillStyle = palette.cloth;
      context.fillRect(ox + 10, 19 + bob, 12, 14); // 上衣
      context.fillRect(ox + 10, 30 + bob, 12, 4); // 下摆
    } else if (layer === 'hair') {
      context.fillStyle = palette.hair;
      context.fillRect(ox + 10, 8 + bob, 12, 5);
      context.fillRect(ox + 9, 10 + bob, 3, variant === 'bob' ? 8 : 5);
      context.fillRect(ox + 20, 10 + bob, 3, 5);
    } else if (layer === 'face') {
      context.fillStyle = '#2a2420';
      const tired = variant === 'dark_circles';
      context.fillRect(ox + 13, 14 + bob, 2, 2);
      context.fillRect(ox + 18, 14 + bob, 2, 2);
      if (tired) {
        context.fillStyle = '#8c7a74';
        context.fillRect(ox + 12, 17 + bob, 3, 1);
        context.fillRect(ox + 18, 17 + bob, 3, 1);
      }
    }
  }
}

/** 任何一张主角贴图缺失时生成占位像素小人，避免画面里出现方块 */
export function ensurePlayerFallback(scene: Phaser.Scene): void {
  for (const [layer, variants] of Object.entries(PLAYER_LAYERS)) {
    for (const variant of variants) {
      const key = textureKey(layer as LayerName, variant);
      if (scene.textures.exists(key)) continue;
      const texture = scene.textures.createCanvas(
        key,
        PLAYER_FRAME_WIDTH * (WALK_FRAMES + IDLE_FRAMES),
        PLAYER_FRAME_HEIGHT,
      );
      if (!texture) continue;
      const context = texture.getContext();
      context.imageSmoothingEnabled = false;
      drawFallbackLayer(context, layer as LayerName, variant);
      texture.refresh();
      for (let frame = 0; frame < WALK_FRAMES + IDLE_FRAMES; frame++) {
        texture.add(frame, 0, frame * PLAYER_FRAME_WIDTH, 0, PLAYER_FRAME_WIDTH, PLAYER_FRAME_HEIGHT);
      }
      console.warn(`[player] 缺少贴图 ${key}，已使用占位像素小人`);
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
          frameRate: WALK_FPS,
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
