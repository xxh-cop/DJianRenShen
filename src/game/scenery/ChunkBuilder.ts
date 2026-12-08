import { PARALLAX_FACTORS } from '../../core/sceneryTypes';
import type { LayoutInstance, SceneLayout, SceneryLayer } from '../../core/sceneryTypes';

/**
 * 块级索引与可见集合计算。
 * Phaser 层只消费这里给出的当前块，不自行决定随机布局。
 */
export class ChunkBuilder {
  private lastMin = Number.NaN;
  private lastMax = Number.NaN;
  private visible: LayoutInstance[] = [];

  constructor(readonly layout: SceneLayout) {}

  update(
    distance: number,
    width = 640,
    margin = 640,
    factors: Record<SceneryLayer, number> = PARALLAX_FACTORS,
  ): { changed: boolean; instances: LayoutInstance[]; min: number; max: number } {
    // L1=0.15 时，屏幕左右都对应约 4267px 外的世界块；两侧都要扩展，
    // 只扩右侧会在左缘露出没有天际线的空带。名场面拉远时系数变小，范围更大。
    const min = Math.floor((distance - width / factors.skyline - margin) / this.layout.chunkSize);
    const right = Math.max(distance + width + margin, distance + width / factors.skyline + margin);
    const max = Math.floor(right / this.layout.chunkSize);
    const changed = min !== this.lastMin || max !== this.lastMax;
    if (!changed) return { changed: false, instances: this.visible, min, max };

    this.lastMin = min;
    this.lastMax = max;
    this.visible = [];
    for (let chunk = min; chunk <= max; chunk++) {
      const group = this.layout.groups[chunk];
      if (group) this.visible.push(...group);
    }
    return { changed: true, instances: this.visible, min, max };
  }

  reset(): void {
    this.lastMin = Number.NaN;
    this.lastMax = Number.NaN;
    this.visible = [];
  }
}
