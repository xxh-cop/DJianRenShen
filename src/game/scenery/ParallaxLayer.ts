import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
// 复用 core 的同一公式，避免布局预算和渲染坐标漂移。
import { PARALLAX_FACTORS } from '../../core/sceneryTypes';
import type { LayoutInstance, SceneryLayer, SceneryTime } from '../../core/sceneryTypes';
import { atlasTextureKey, sceneryManifest } from './assets';

interface PooledSprite {
  sprite: Phaser.GameObjects.Image;
  instanceId: string;
}

/** 一个视差层：只维护当前可见块的精灵，离开范围即回收。 */
export class ParallaxLayer {
  readonly layer: SceneryLayer;
  readonly container: Phaser.GameObjects.Container;
  private readonly pools = new Map<string, PooledSprite[]>();
  private readonly active = new Map<string, PooledSprite>();
  private readonly glow = new Map<string, Phaser.GameObjects.Image>();

  constructor(private readonly scene: Phaser.Scene, layer: SceneryLayer, depth: number) {
    this.layer = layer;
    this.container = scene.add.container(0, 0).setDepth(depth);
  }

  update(
    distance: number,
    instances: LayoutInstance[],
    time: SceneryTime,
    glowEnabled: boolean,
    factors: Record<SceneryLayer, number> = PARALLAX_FACTORS,
    yOffset = 0,
    elapsed = 0,
  ): void {
    if (this.layer === 'sky' || this.layer === 'ground') return;
    // 拉远时只有远景层整体下移，露出更多天空；道具 / 前景与地面保持对齐。
    const offsetY = this.layer === 'skyline' ? yOffset : 0;
    // L1 为 band 级 factor 预留；L2 逐步切到 item.factor。这里做安全 fallback：
    // item.factor 存在就用，否则回退到旧 PARALLAX_FACTORS[item.layer]。
    const visible = instances
      .map((item) => {
        const factor = item.factor ?? factors[item.layer];
        return { item, factor, x: Math.round(192 + (item.x - distance) * factor) };
      })
      .filter(({ x }) => x > -320 && x < GAME_WIDTH + 320);
    const needed = new Set(visible.map(({ item }) => item.id));

    for (const [id, pooled] of this.active) {
      if (needed.has(id)) continue;
      pooled.sprite.setVisible(false);
      this.poolFor(`main:${pooled.sprite.texture.key}`).push(pooled);
      this.active.delete(id);
    }

    for (const [id, sprite] of this.glow) {
      const sourceId = id.slice(0, -5);
      const source = this.active.get(sourceId);
      if (!source || !needed.has(sourceId) || time !== 'night' || !glowEnabled) {
        sprite.setVisible(false);
        this.poolFor(sprite.texture.key).push({ sprite, instanceId: id });
        this.glow.delete(id);
      }
    }

    for (const { item, x } of visible) {
      let pooled = this.active.get(item.id);
      if (!pooled) {
        const frame = sceneryManifest.frames[item.frame] ?? sceneryManifest.frames[item.asset];
        if (!frame) continue;
        const atlas = atlasTextureKey(frame.atlas);
        const pool = this.poolFor(`main:${atlas}`);
        pooled = pool.pop();
        if (!pooled) {
          const sprite = this.scene.add.image(0, 0, atlas, frame.frame);
          this.container.add(sprite);
          pooled = { sprite, instanceId: '' };
        }
        pooled.instanceId = item.id;
        pooled.sprite.setTexture(atlas, frame.frame);
        pooled.sprite.setVisible(true);
        this.active.set(item.id, pooled);
      }

      const sprite = pooled.sprite;
      sprite.x = x;
      sprite.y = item.y + offsetY;
      sprite.setOrigin(0.5, 1);
      sprite.setScale(item.scale);

      // depth：按 band 语义排序；同 band 内按 y 升序（远→近）。
      // 旧 layer 级硬编码作为 band 缺省时的 fallback。
      const band = (item.band ?? this.layer) as string;
      const BAND_DEPTH_BASE: Record<string, number> = {
        skyline: -80,
        buildings: 276,
        landmark: 270,
        props_back: 284,
        props_walk: 320,
        props_front: 340,
        canopy: 60,
        curb_silhouette: 345,
        foreground_old: 340,
      };
      const baseDepth = BAND_DEPTH_BASE[band] ?? (
        item.layer === 'foreground' ? 340
        : item.kind === 'landmark' ? 270
        : item.kind === 'skyline' ? -80
        : item.layer === 'buildings' ? 276
        : item.y
      );
      sprite.setDepth(baseDepth + item.y);

      // alpha：band 级规则。canopy / curb_silhouette 完全不透明；
      // 旧半透明灌木前景（foreground_old）和天际线保留 0.72 过渡值。
      const bandAlpha: Record<string, number> = {
        canopy: 1.0,
        props_front: 1.0,
        curb_silhouette: 1.0,
        foreground_old: 0.72,
        skyline: 0.72,
        props_back: 1.0,
        props_walk: 1.0,
        buildings: 1.0,
        landmark: 1.0,
      };
      const alpha = bandAlpha[band] ?? (this.layer === 'foreground' ? 0.72 : this.layer === 'skyline' ? 0.72 : 1);
      sprite.setAlpha(alpha);
      const tint = time === 'night' ? 0x65749c : time === 'dusk' ? 0xd8b2a0 : time === 'dawn' ? 0xbfd0df : 0xffffff;
      sprite.setTint(tint);

      // 会动的环境元素：同一 sprite 按时间切帧，不新增对象。
      const animation = sceneryManifest.animations?.[item.asset];
      if (animation && animation.frames.length > 1) {
        const index = Math.floor(elapsed * animation.fps) % animation.frames.length;
        const animated = sceneryManifest.frames[animation.frames[index]];
        if (animated && sprite.frame.name !== animated.frame) {
          sprite.setTexture(atlasTextureKey(animated.atlas), animated.frame);
        }
      }

      if (item.glowFrame && time === 'night' && glowEnabled) {
        const glowKey = sceneryManifest.glow[item.asset] ?? item.glowFrame;
        const glowFrame = sceneryManifest.frames[glowKey];
        const glowId = `${item.id}:glow`;
        if (glowFrame) {
          let glowSprite = this.glow.get(glowId);
          const atlas = atlasTextureKey(glowFrame.atlas);
          if (!glowSprite || glowSprite.texture.key !== atlas) {
            if (glowSprite) {
              glowSprite.setVisible(false);
              this.poolFor(`glow:${glowSprite.texture.key}`).push({ sprite: glowSprite, instanceId: glowId });
              this.glow.delete(glowId);
            }
            const pool = this.poolFor(`glow:${atlas}`);
            const reused = pool.pop();
            if (reused) {
              glowSprite = reused.sprite;
              glowSprite.setTexture(atlas, glowFrame.frame);
            } else {
              glowSprite = this.scene.add.image(0, 0, atlas, glowFrame.frame);
              this.container.add(glowSprite);
            }
            glowSprite.setOrigin(0.5, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.82);
            this.glow.set(glowId, glowSprite);
          }
          glowSprite.setPosition(sprite.x, sprite.y).setScale(item.scale).setVisible(true);
          glowSprite.setDepth(sprite.depth + 1);
        }
      }
    }
  }

  get activeCount(): number {
    return this.active.size + this.glow.size;
  }

  clear(): void {
    for (const [id, pooled] of this.active) {
      pooled.sprite.setVisible(false);
      this.poolFor(`main:${pooled.sprite.texture.key}`).push(pooled);
      this.active.delete(id);
    }
    for (const [id, sprite] of this.glow) {
      sprite.setVisible(false);
      this.poolFor(`glow:${sprite.texture.key}`).push({ sprite, instanceId: id });
      this.glow.delete(id);
    }
  }

  destroy(): void {
    this.container.destroy(true);
    this.active.clear();
    this.glow.clear();
    this.pools.clear();
  }

  private poolFor(key: string): PooledSprite[] {
    let pool = this.pools.get(key);
    if (!pool) {
      pool = [];
      this.pools.set(key, pool);
    }
    return pool;
  }
}

/** 地面使用可平铺的 TileSprite；由 Scenery 单独管理。 */
export function createGroundTile(scene: Phaser.Scene, frameKey: string): Phaser.GameObjects.TileSprite | null {
  const frame = sceneryManifest.frames[frameKey];
  if (!frame) return null;
  const tile = scene.add.tileSprite(-16, 270, GAME_WIDTH + 32, 90, atlasTextureKey(frame.atlas), frame.frame);
  tile.setOrigin(0, 0).setDepth(-10);
  return tile;
}

/** 地面三带 tile：接收 band 的 y / height，帧 key 可选。滚动系数 1.0，深度 -10。 */
export function createGroundBandTile(
  scene: Phaser.Scene,
  frameKey: string | undefined,
  y: number,
  height: number,
  depth = -10,
): Phaser.GameObjects.TileSprite | null {
  if (!frameKey) return null;
  const frame = sceneryManifest.frames[frameKey];
  if (!frame) return null;
  const tile = scene.add.tileSprite(-16, y, GAME_WIDTH + 32, height, atlasTextureKey(frame.atlas), frame.frame);
  tile.setOrigin(0, 0).setDepth(depth);
  return tile;
}
