import Phaser from 'phaser';
import { GAME_WIDTH } from '../../config';
// 复用 core 的同一公式，避免布局预算和渲染坐标漂移。
import { PARALLAX_FACTORS } from '../../core/sceneryTypes';
import type { LayoutInstance, SceneryBand, SceneryLayer, SceneryTime } from '../../core/sceneryTypes';
import { atlasTextureKey, sceneryManifest } from './assets';

interface PooledSprite {
  sprite: Phaser.GameObjects.Image;
  /** T2：是否直接 scene.add（不进 container）。这些 sprite 的 depth 在场景全局坐标系里比较。 */
  directScene?: boolean;
  /** 回收时使用的池 key（与取用时保持一致，否则精灵永远无法复用）。 */
  poolKey: string;
  /** 精灵当前是否被本帧标记为需要（用于回收判定）。 */
  stamp: number;
  /** 上一次写入的时段 tint；时段变化时才重新 setTint。 */
  lastTint: number;
  /** 夜光层精灵（跟随主精灵，不单独存 map）。 */
  glow: Phaser.GameObjects.Image | null;
  glowPoolKey: string;
}

/** T2：这些 band 的 depth 要和 Player 在同一坐标系里比较，因此直接 scene.add。 */
const DIRECT_BANDS = new Set(['props_back', 'props_walk', 'props_front', 'curb_silhouette', 'canopy']);

/**
 * T6：层次化——props_front(312) > props_walk(310) > Player(307+y+1=308+y) > props_back(307)。
 * 表是常量，必须提到模块级：原来每帧每个精灵都重建一次对象，是主要的每帧分配来源。
 */
const BAND_DEPTH_BASE: Record<string, number> = {
  skyline: 200,
  buildings: 280,
  landmark: 280,
  canopy: 800,
  props_front: 312,
  props_walk: 310,
  props_back: 307,
  curb_silhouette: 313,
  foreground_old: 311,
};

const BAND_ALPHA: Record<string, number> = {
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

const DEFAULT_DEPTH_BASE = 310;

/** 时段 tint 表（乘法调制）。 */
const TIME_TINT: Record<SceneryTime, number> = {
  night: 0x65749c,
  dusk: 0xd8b2a0,
  dawn: 0xbfd0df,
  day: 0xffffff,
};

/** 视差层的可见半宽：超出 ±320px 的实例不进渲染集合。 */
const VISIBLE_MARGIN = 320;

/** 一个视差层：只维护当前可见块的精灵，离开范围即回收。 */
export class ParallaxLayer {
  readonly layer: SceneryLayer;
  readonly container: Phaser.GameObjects.Container;
  private readonly pools = new Map<string, PooledSprite[]>();
  private readonly active = new Map<string, PooledSprite>();
  private stamp = 0;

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
    const stamp = ++this.stamp;
    const night = time === 'night';
    const glowActive = night && glowEnabled;
    const tint = TIME_TINT[time] ?? 0xffffff;
    const minX = -VISIBLE_MARGIN;
    const maxX = GAME_WIDTH + VISIBLE_MARGIN;

    for (let i = 0; i < instances.length; i++) {
      const item = instances[i];
      const band = (item.band ?? this.layer) as SceneryBand;
      const factor = bandFactors?.[band] ?? factors[item.layer] ?? item.factor ?? 1.0;
      const x = Math.round(192 + (item.x - distance) * factor);
      if (x <= minX || x >= maxX) continue;

      let pooled: PooledSprite | null | undefined = this.active.get(item.id);
      if (!pooled) {
        pooled = this.acquire(item, band);
        if (!pooled) continue;
      }
      pooled.stamp = stamp;

      const sprite = pooled.sprite;
      sprite.x = x;
      sprite.y = item.y + offsetY;
      if (pooled.lastTint !== tint) {
        pooled.lastTint = tint;
        sprite.setTint(tint);
      }

      // 会动的环境元素：同一 sprite 按时间切帧，不新增对象。
      const animation = sceneryManifest.animations?.[item.asset];
      if (animation && animation.frames.length > 1) {
        const index = Math.floor(elapsed * animation.fps) % animation.frames.length;
        const animated = sceneryManifest.frames[animation.frames[index]];
        if (animated && sprite.frame.name !== animated.frame) {
          sprite.setTexture(atlasTextureKey(animated.atlas), animated.frame);
        }
      }

      if (item.glowFrame && glowActive) {
        this.syncGlow(pooled, item, sprite);
      } else if (pooled.glow) {
        this.releaseGlow(pooled);
      }
    }

    // 回收本帧不再需要的精灵（Map 迭代中 delete 是安全的）。
    for (const [id, pooled] of this.active) {
      if (pooled.stamp === stamp) continue;
      this.release(pooled);
      this.active.delete(id);
    }
  }

  get activeCount(): number {
    let count = this.active.size;
    for (const pooled of this.active.values()) {
      if (pooled.glow) count += 1;
    }
    return count;
  }

  /**
   * 整层显隐。directScene 的精灵不在 container 里，只隐藏 container 会漏掉它们
   * （固定镜头站台下表现为站台上叠着场景道具）。
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
    for (const pooled of this.active.values()) {
      pooled.sprite.setVisible(visible);
      pooled.glow?.setVisible(visible);
    }
  }

  /**
   * 清空 active/glow — sprite 回收到 pool（同一场景内复用），不 destroy。
   * 调用时机：场景过渡前，但同一 Scenery 实例还会继续用（如天气变化）。
   */
  clear(): void {
    for (const [, pooled] of this.active) {
      this.release(pooled);
    }
    this.active.clear();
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
    for (const [, pooledList] of this.pools) {
      for (const pooled of pooledList) {
        if (pooled.sprite?.active) pooled.sprite.destroy();
        if (pooled.glow?.active) pooled.glow.destroy();
      }
    }
    // 3. active 里的 sprite 如果是 directScene，同样没进 container
    for (const [, pooled] of this.active) {
      if (pooled.sprite?.active) pooled.sprite.destroy();
      if (pooled.glow?.active) pooled.glow.destroy();
    }
    this.active.clear();
    this.pools.clear();
  }

  /** 取一个精灵并按实例完成一次性设置（纹理 / 深度 / 透明度 / 缩放 / tint）。 */
  private acquire(item: LayoutInstance, band: string): PooledSprite | null {
    const frame = sceneryManifest.frames[item.frame] ?? sceneryManifest.frames[item.asset];
    if (!frame) return null;
    const atlas = atlasTextureKey(frame.atlas);
    if (!this.scene.textures.exists(atlas)) return null;
    const directScene = DIRECT_BANDS.has(band);
    const poolKey = `main:${atlas}:${directScene ? 'direct' : 'container'}`;
    let pooled = this.poolFor(poolKey).pop();
    if (!pooled) {
      const sprite = this.scene.add.image(0, 0, atlas, frame.frame);
      if (!directScene) this.container.add(sprite);
      pooled = {
        sprite,
        directScene,
        poolKey,
        stamp: 0,
        lastTint: -1,
        glow: null,
        glowPoolKey: '',
      };
    }
    pooled.stamp = 0;
    pooled.lastTint = -1;
    const sprite = pooled.sprite;
    sprite.setTexture(atlas, frame.frame);
    sprite.setOrigin(0.5, 1);
    sprite.setScale(item.scale);
    // F6 深度 / alpha：统一从 item.band 取，实例生命周期内不变，只设置一次。
    sprite.setDepth((BAND_DEPTH_BASE[band] ?? DEFAULT_DEPTH_BASE) + item.y);
    sprite.setAlpha(BAND_ALPHA[band] ?? (this.layer === 'foreground' ? 0.72 : this.layer === 'skyline' ? 0.72 : 1));
    sprite.setVisible(true);
    this.active.set(item.id, pooled);
    return pooled;
  }

  /** 夜光层：与主精灵同位、同缩放，ADD 混合。 */
  private syncGlow(pooled: PooledSprite, item: LayoutInstance, source: Phaser.GameObjects.Image): void {
    const glowKey = sceneryManifest.glow[item.asset] ?? item.glowFrame;
    const glowFrame = sceneryManifest.frames[glowKey];
    if (!glowFrame) {
      if (pooled.glow) this.releaseGlow(pooled);
      return;
    }
    const atlas = atlasTextureKey(glowFrame.atlas);
    const direct = pooled.directScene === true;
    const glowPoolKey = `glow:${atlas}:${direct ? 'direct' : 'container'}`;
    let glow = pooled.glow;
    if (!glow || glow.texture.key !== atlas) {
      if (glow) this.releaseGlow(pooled);
      const reused = this.poolFor(glowPoolKey).pop();
      if (reused) {
        glow = reused.sprite;
        glow.setTexture(atlas, glowFrame.frame);
      } else {
        glow = this.scene.add.image(0, 0, atlas, glowFrame.frame);
        if (!direct) this.container.add(glow);
      }
      glow.setOrigin(0.5, 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.82);
      pooled.glow = glow;
      pooled.glowPoolKey = glowPoolKey;
    }
    glow.setPosition(source.x, source.y).setScale(item.scale).setVisible(true);
    glow.setDepth(source.depth + 1);
  }

  private releaseGlow(pooled: PooledSprite): void {
    const glow = pooled.glow;
    if (!glow) return;
    glow.setVisible(false);
    this.poolFor(pooled.glowPoolKey).push({
      sprite: glow,
      directScene: pooled.directScene,
      poolKey: pooled.glowPoolKey,
      stamp: 0,
      lastTint: -1,
      glow: null,
      glowPoolKey: '',
    });
    pooled.glow = null;
    pooled.glowPoolKey = '';
  }

  private release(pooled: PooledSprite): void {
    if (pooled.glow) this.releaseGlow(pooled);
    pooled.sprite.setVisible(false);
    this.poolFor(pooled.poolKey).push(pooled);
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
