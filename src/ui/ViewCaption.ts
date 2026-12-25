import type { ViewCaptionPayload } from '../bus';

/** 风景提示：画面最下方居中一行，标题 + 右侧操作提示，不拦截点击。 */
export class ViewCaption {
  private readonly el: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly hintEl: HTMLSpanElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'view-caption hidden';
    this.el.style.cssText =
      'position: absolute; left: 50%; bottom: 3px; transform: translateX(-50%);' +
      ' display: flex; align-items: baseline; gap: 8px; padding: 2px 10px;' +
      ' background: rgba(8, 10, 20, 0.62); pointer-events: none; white-space: nowrap;';

    this.titleEl = document.createElement('span');
    this.titleEl.style.cssText = 'font-size: 13px; color: #fff6e0;';
    this.hintEl = document.createElement('span');
    this.hintEl.style.cssText = 'font-size: 11px; color: #ffd76a;';

    this.el.append(this.titleEl, this.hintEl);
    parent.appendChild(this.el);
  }

  show(payload: ViewCaptionPayload | null): void {
    if (!payload) {
      this.el.classList.add('hidden');
      return;
    }
    this.titleEl.textContent = payload.title;
    this.hintEl.textContent = payload.hint;
    this.el.classList.toggle('seen', payload.seen === true);
    this.el.classList.remove('hidden');
  }
}
