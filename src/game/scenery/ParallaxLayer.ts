import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
// 复用 core 的同一公式，避免布局预算和渲染坐标漂移。
import { PARALLAX_FACTORS } from '../../core/sceneryTypes';
import type { LayoutInstance, SceneryBand, SceneryLayer, SceneryTime } from '../../core/sceneryTypes';
import { atlasTextureKey, sceneryManifest } from './assets';

interface PooledSprite {
  sprite: Phaser.GameObjects.Image;
  instanceId: string;
  /** T2：是否直接 scene.add（不进 container）。这些 sprite 的 depth 在场景全局坐标系里比较。 */
  directScene?: boolean;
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
    /** F6：Band 级系数实时表。名场面拉远时跟着插值，地面 tile 和物件共用。 */
    bandFactors?: Record<SceneryBand, number>,
  ): void {
    if (this.layer === 'sky' || this.layer === 'ground') return;
    // 拉远时只有远景层整体下移，露出更多天空；道具 / 前景与地面保持对齐。
    const offsetY = this.layer === 'skyline' ? yOffset : 0;
    // F6：优先用实时 bandFactors 查 band 系数。band 不存在时回退 Layer 级。
    // 完全不信任固化的 item.factor——那样会导致名场面拉远时物件相对地面滑动。
    const visible = instances
      .map((item) => {
        const band = (item.band ?? this.layer) as SceneryBand;
        const factor = bandFactors?.[band] ?? factors[item.layer] ?? item.factor ?? 1.0;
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
        // T2：决定 sprite 是直接 scene.add（不进 container）还是进 container。
        // WALK_BANDS + canopy + curb_silhouette 直接 scene.add——这些的 depth
        // 要和 Player container depth 在同一个坐标系里比较。
        const band = (item.band ?? this.layer) as string;
        const DIRECT_BANDS = new Set(['props_back', 'props_walk', 'props_front', 'curb_silhouette', 'canopy']);
        const directScene = DIRECT_BANDS.has(band);
        const pool = this.poolFor(`main:${atlas}:${directScene ? 'direct' : 'container'}`);
        pooled = pool.pop();
        if (!pooled) {
          const sprite = this.scene.add.image(0, 0, atlas, frame.frame);
          if (!directScene) this.container.add(sprite);
          pooled = { sprite, instanceId: '', directScene };
        } else {
          pooled.directScene = directScene;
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

      // F6 深度 / alpha：统一从 item.band 取（渲染循环内重新声明，避免 map 闭包作用域）。
      // T6：props_front > props_walk > Player(307+y+1) > props_back，形成前/中/后层次。
      const band = (item.band ?? this.layer) as string;
      const BAND_FIXED_DEPTH_BASE: Record<string, number> = {
        skyline: 200,
        buildings: 280,
        landmark: 280,
        canopy: 800,
        // T6：层次化——props_front(312) > props_walk(310) > Player(307+y+1=308+y) > props_back(307)
        props_front: 312,
        props_walk: 310,
        props_back: 307,
        curb_silhouette: 313,   // 路边剪影应最前（> props_front）
        foreground_old: 311,    // 兼容旧资产（半透明过渡）
      };
      const baseDepth = BAND_FIXED_DEPTH_BASE[band] ?? 310;
      sprite.setDepth(baseDepth + item.y);

      // alpha：band 级规则。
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
          const sourceDirectScene = pooled.directScene === true; // T2：glow 跟 source 同是否 directScene
          if (!glowSprite || glowSprite.texture.key !== atlas) {
            if (glowSprite) {
              glowSprite.setVisible(false);
              this.poolFor(`glow:${atlas}:${sourceDirectScene ? 'direct' : 'container'}`).push({ sprite: glowSprite, instanceId: glowId });
              this.glow.delete(glowId);
            }
            const pool = this.poolFor(`glow:${atlas}:${sourceDirectScene ? 'direct' : 'container'}`);
            const reused = pool.pop();
            if (reused) {
              glowSprite = reused.sprite;
              glowSprite.setTexture(atlas, glowFrame.frame);
            } else {
              glowSprite = this.scene.add.image(0, 0, atlas, glowFrame.frame);
              if (!sourceDirectScene) this.container.add(glowSprite);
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

  /**
   * 清空 active/glow — sprite 回收到 pool（同一场景内复用），不 destroy。
   * 调用时机：场景过渡前，但同一 Scenery 实例还会继续用（如天气变化）。
   */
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

  /**
   * 彻底销毁：container + pool 里所有 sprite（包括 directScene 不进 container 的）。
   * 调用时机：Scenery.destroy()（切场景时，旧 Scenery 实例不再使用）。
   */
  destroy(): void {
    // 1. 销毁 container 里的子对象（间接 destroy 进了 container 的 pooled sprites）
    this.container.destroy(true);
    // 2. 销毁 pool 里残留的 sprites — 关键！directScene 的 sprite 是 scene.add.image
    //    创建的，没进 container，container.destroy(true) 不会带走它们。
    //    如果只 clear pools map，这些 sprite 会永远活着 → scene.children 泄漏。
    for (const [, pooledList] of this.pools) {
      for (const p of pooledList) {
        if (p.sprite && p.sprite.active) p.sprite.destroy();
      }
    }
    // 3. active/glow 里的 sprite 如果是 directScene，同样没进 container
    for (const [, pooled] of this.active) {
      if (pooled.sprite && pooled.sprite.active) pooled.sprite.destroy();
    }
    for (const [, sprite] of this.glow) {
      if (sprite && sprite.active) sprite.destroy();
    }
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
