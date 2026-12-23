import { PARALLAX_FACTORS } from '../../core/sceneryTypes';
import type { LayoutInstance, SceneLayout, SceneryLayer } from '../../core/sceneryTypes';

export interface ChunkUpdateResult {
  /** 可见块范围是否变化；未变化时 byLayer 复用上一帧的数组。 */
  changed: boolean;
  /** 按渲染层分好组的可见实例，避免渲染层每帧 filter。 */
  byLayer: Record<SceneryLayer, LayoutInstance[]>;
  min: number;
  max: number;
}

function emptyBuckets(): Record<SceneryLayer, LayoutInstance[]> {
  return { sky: [], skyline: [], buildings: [], props: [], ground: [], foreground: [] };
}

/**
 * 块级索引与可见集合计算。
 * Phaser 层只消费这里给出的当前块，不自行决定随机布局。
 */
export class ChunkBuilder {
  private lastMin = Number.NaN;
  private lastMax = Number.NaN;
  private byLayer: Record<SceneryLayer, LayoutInstance[]> = emptyBuckets();

  constructor(readonly layout: SceneLayout) {}

  update(
    distance: number,
    width = 640,
    margin = 640,
    factors: Record<SceneryLayer, number> = PARALLAX_FACTORS,
  ): ChunkUpdateResult {
    // L1=0.15 时，屏幕左右都对应约 4267px 外的世界块；两侧都要扩展，
    // 只扩右侧会在左缘露出没有天际线的空带。名场面拉远时系数变小，范围更大。
    const min = Math.floor((distance - width / factors.skyline - margin) / this.layout.chunkSize);
    const right = Math.max(distance + width + margin, distance + width / factors.skyline + margin);
    const max = Math.floor(right / this.layout.chunkSize);
    if (min === this.lastMin && max === this.lastMax) {
      return { changed: false, byLayer: this.byLayer, min, max };
    }

    this.lastMin = min;
    this.lastMax = max;
    const byLayer = emptyBuckets();
    for (let chunk = min; chunk <= max; chunk++) {
      const group = this.layout.groups[chunk];
      if (!group) continue;
      for (let i = 0; i < group.length; i++) {
        const item = group[i];
        const bucket = byLayer[item.layer] ?? byLayer.props;
        bucket.push(item);
      }
    }
    this.byLayer = byLayer;
    return { changed: true, byLayer, min, max };
  }

  reset(): void {
    this.lastMin = Number.NaN;
    this.lastMax = Number.NaN;
    this.byLayer = emptyBuckets();
  }
}
