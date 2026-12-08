import type { Change } from '../core/types';
import type { Hud } from './Hud';

/** 计算元素相对某个祖先的偏移（#ui 坐标系，未缩放的像素） */
function offsetWithin(element: HTMLElement, ancestor: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = element;
  while (node && node !== ancestor) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

/** 属性变化飘字：从对应的属性条 / 金钱位置浮起 */
export class Toast {
  private readonly layer: HTMLDivElement;
  private readonly seenTitles = new Set<string>();

  constructor(parent: HTMLElement, private readonly hud: Hud) {
    this.layer = document.createElement('div');
    this.layer.className = 'toast-layer';
    parent.appendChild(this.layer);
  }

  /** 称号只在新获得时高光；初次同步已有称号不重播。 */
  titles(titles: string[]): void {
    for (const title of titles) {
      if (this.seenTitles.has(title)) continue;
      this.seenTitles.add(title);
      if (this.seenTitles.size === 1) continue;
      const node = document.createElement('div');
      node.className = 'title-toast';
      node.textContent = `获得称号 · ${title}`;
      this.layer.parentElement?.appendChild(node);
      window.setTimeout(() => node.remove(), 1900);
    }
  }

  show(changes: Change[]): void {
    let stagger = 0;

    for (const change of changes) {
      if (typeof change.delta !== 'number' || change.delta === 0) continue;
      const target = this.hud.targetFor(change.key);
      if (!target) continue;

      const pos = offsetWithin(target, this.layer.parentElement as HTMLElement);
      const toast = document.createElement('div');
      toast.className = `toast ${change.delta > 0 ? 'up' : 'down'}`;
      toast.textContent = `${change.delta > 0 ? '+' : '−'}${Math.abs(change.delta)}`;
      toast.style.left = `${pos.x + target.offsetWidth / 2 - 8}px`;
      toast.style.top = `${pos.y + target.offsetHeight + 2 + stagger * 14}px`;

      this.layer.appendChild(toast);
      stagger += 1;
      window.setTimeout(() => toast.remove(), 1000);
    }
  }
}
