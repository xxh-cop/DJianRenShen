/**
 * 站台固定镜头轨道协调器。
 * 站台段世界不滚动，主角在画面内从左往右行走，走到画面 70% 处平滑归位。
 *
 * 职责：
 *  - 记录当前站台段的轨道起点 / 长度
 *  - 只存储纯数值，不持有任何 Phaser 对象
 */
export class StationTrackCoordinator {
  /** 当前站台段在全局 distance 中的起点。 */
  start = 0;
  /** 当前站台段的轨道长度（distance 意义上的）。 */
  length = 0;

  beginTrack(start: number, length: number): void {
    this.start = start;
    this.length = Math.max(1, length);
  }

  reset(): void {
    this.start = 0;
    this.length = 0;
  }

  /** 是否处于有效站台轨道中。 */
  active(): boolean {
    return this.length > 0;
  }
}
