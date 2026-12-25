/**
 * 角色图集加载、动画 key 与头像 URL。
 * 图集由 scripts/generate-characters.ts 生成，整人单张贴图，运行时不再叠层。
 */
import type Phaser from 'phaser';
import manifestRaw from '../../../public/assets/characters/manifest.json';
import { assetUrl } from '../../core/assetUrl';

export interface CharacterManifest {
  version: number;
  frameWidth: number;
  frameHeight: number;
  framesPerLook: number;
  animations: Record<string, [number, number]>;
  npcs: { texture: string; rows: Record<string, number>; pages: string[] };
  characters: { texture: string; rows: Record<string, number>; pages: string[] };
  portraits: { size: number; entries: Record<string, { file: string; moods: readonly string[] }> };
  cat: {
    texture: string;
    frameWidth: number;
    frameHeight: number;
    animations: Record<string, [number, number]>;
  };
}

export const characterManifest = manifestRaw as unknown as CharacterManifest;

const BASE = assetUrl('characters/');
const loaded = new Set<string>();
const ANIM_RATE: Record<string, number> = {
  walk: 12, idle: 2, sit: 2, bike: 10, run: 14,
  cat_walk: 8, cat_sit: 2, cat_lie: 2, cat_rub: 5, cat_follow: 9,
};

function sheetKey(page: string): string {
  return `characters-${page.replace(/\.png$/, '')}`;
}

/** 预载全部角色页（总共几百 KB）与橘猫；头像按需由 HTML 加载。 */
export function preloadCharacters(scene: Phaser.Scene): void {
  for (const page of [...characterManifest.npcs.pages, ...characterManifest.characters.pages]) {
    const key = sheetKey(page);
    if (loaded.has(key) || scene.textures.exists(key)) continue;
    loaded.add(key);
    scene.load.spritesheet(key, `${BASE}${page}`, {
      frameWidth: characterManifest.frameWidth,
      frameHeight: characterManifest.frameHeight,
    });
  }
  const catKey = 'characters-cat';
  if (!loaded.has(catKey) && !scene.textures.exists(catKey)) {
    loaded.add(catKey);
    scene.load.spritesheet(catKey, `${BASE}cat.png`, {
      frameWidth: characterManifest.cat.frameWidth,
      frameHeight: characterManifest.cat.frameHeight,
    });
  }
}

/** 角色所在页与行号；找不到时回退到第一个路人外观。 */
export function characterLocation(lookId: string): { key: string; row: number } {
  const npcRow = characterManifest.npcs.rows[lookId];
  if (npcRow !== undefined) {
    const pageIndex = Math.floor(npcRow / 32);
    return { key: sheetKey(characterManifest.npcs.pages[pageIndex] ?? 'npcs_0.png'), row: npcRow % 32 };
  }
  const charRow = characterManifest.characters.rows[lookId];
  if (charRow !== undefined) {
    const pageIndex = Math.floor(charRow / 32);
    return { key: sheetKey(characterManifest.characters.pages[pageIndex] ?? 'characters_0.png'), row: charRow % 32 };
  }
  const fallbackRow = characterManifest.npcs.rows['npc_hoodie_0'] ?? 0;
  return { key: sheetKey(characterManifest.npcs.pages[0] ?? 'npcs_0.png'), row: fallbackRow % 32 };
}

export function characterFrame(lookId: string, animation: string, frameIndex = 0): number {
  const { row } = characterLocation(lookId);
  const range = characterManifest.animations[animation === 'run' ? 'walk' : animation]
    ?? characterManifest.animations.idle;
  return row * characterManifest.framesPerLook + range[0] + (frameIndex % Math.max(1, range[1] - range[0] + 1));
}

export function animationKey(lookId: string, animation: string): string {
  return `char:${lookId}:${animation}`;
}

/** 为某个外观创建 walk / idle / sit / bike / run 动画（全局只建一次）。 */
export function ensureCharacterAnimations(scene: Phaser.Scene, lookId: string): void {
  const { key } = characterLocation(lookId);
  if (!scene.textures.exists(key)) return;
  for (const animation of ['walk', 'idle', 'sit', 'bike', 'run']) {
    const animKey = animationKey(lookId, animation);
    if (scene.anims.exists(animKey)) continue;
    const range = characterManifest.animations[animation === 'run' ? 'walk' : animation]
      ?? characterManifest.animations.idle;
    const { key: textureKey } = characterLocation(lookId);
    const frames = Array.from(
      { length: range[1] - range[0] + 1 },
      (_, index) => ({ key: textureKey, frame: characterFrame(lookId, animation, index) }),
    );
    scene.anims.create({
      key: animKey,
      frames,
      frameRate: ANIM_RATE[animation] ?? 6,
      repeat: animation === 'sit' || animation === 'idle' ? -1 : -1,
    });
  }
}

export function catAnimationKey(animation: string): string {
  return `cat:${animation}`;
}

export function ensureCatAnimations(scene: Phaser.Scene): void {
  const key = 'characters-cat';
  if (!scene.textures.exists(key)) return;
  for (const [animation, range] of Object.entries(characterManifest.cat.animations)) {
    const animKey = catAnimationKey(animation);
    if (scene.anims.exists(animKey)) continue;
    const frames = Array.from({ length: range[1] - range[0] + 1 }, (_, index) => ({
      key,
      frame: range[0] + index,
    }));
    scene.anims.create({
      key: animKey,
      frames,
      frameRate: ANIM_RATE[`cat_${animation}`] ?? 5,
      repeat: animation === 'rub' ? 0 : -1,
    });
  }
}
