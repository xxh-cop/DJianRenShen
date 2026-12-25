/** 场景资源加载与 manifest 查询。 */
import manifestJson from '../../../public/assets/scenery/manifest.json';
import { assetUrl } from '../../core/assetUrl';
import type { SceneryManifest } from '../../core/sceneryTypes';

export const sceneryManifest = manifestJson as SceneryManifest;

const pendingPages = new WeakMap<Phaser.Scene, Set<string>>();

export function atlasTextureKey(atlas: string): string {
  return `scenery-atlas-${atlas}`;
}

/** 追加当前学年所需图集；返回新加入加载队列的页数。同一页不会重复入队。 */
export function preloadScenery(scene: Phaser.Scene, year: number): number {
  let pending = pendingPages.get(scene);
  if (!pending) {
    pending = new Set<string>();
    pendingPages.set(scene, pending);
    scene.load.once('complete', () => pendingPages.delete(scene));
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => pendingPages.delete(scene));
  }
  let queued = 0;
  for (const page of sceneryManifest.pages) {
    if (page.group !== 'common' && page.group !== `year${year}`) continue;
    const key = atlasTextureKey(page.key);
    if (scene.textures.exists(key) || pending.has(key)) continue;
    scene.load.atlas(key, assetUrl(`scenery/${page.image}`), assetUrl(`scenery/${page.json}`));
    pending.add(key);
    queued += 1;
  }
  return queued;
}

/** 仍在加载队列中、尚未完成的图集页数。 */
export function pendingSceneryPages(scene: Phaser.Scene, year: number): number {
  const pending = pendingPages.get(scene);
  if (!pending) return 0;
  let count = 0;
  for (const page of sceneryManifest.pages) {
    if (page.group !== 'common' && page.group !== `year${year}`) continue;
    if (pending.has(atlasTextureKey(page.key))) count += 1;
  }
  return count;
}

export function preloadNextYear(scene: Phaser.Scene, currentYear: number): number {
  if (currentYear >= 4) return 0;
  return preloadScenery(scene, currentYear + 1);
}

export function memoryEstimateForYear(year: number): number {
  const groups = new Set(['common', `year${year}`]);
  return sceneryManifest.pages
    .filter((page) => groups.has(page.group))
    .reduce((sum, page) => sum + page.bytesEstimate, 0);
}
