import type { AttrKey, GameState, Term } from '../core/types';

const ATTR_ORDER: { key: AttrKey; label: string }[] = [
  { key: 'study', label: '学业' },
  { key: 'skill', label: '能力' },
  { key: 'exp', label: '经历' },
  { key: 'social', label: '人脉' },
  { key: 'mood', label: '心态' },
];

const YEAR_LABEL = ['大一', '大二', '大三', '大四'];
const TERM_LABEL: Record<Term, string> = {
  autumn: '上',
  winter: '寒假',
  spring: '下',
  summer: '暑假',
};

/** 顶部 HUD：学期、金钱、五条属性条 */
export class Hud {
  private readonly root: HTMLDivElement;
  private readonly termEl: HTMLDivElement;
  private readonly moneyEl: HTMLDivElement;
  private readonly energyEl: HTMLDivElement;
  private readonly bars = new Map<AttrKey, { fill: HTMLDivElement; value: HTMLSpanElement; box: HTMLDivElement }>();

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'hud';
    this.root = root;

    const top = document.createElement('div');
    top.className = 'hud-top';

    this.termEl = document.createElement('div');
    this.termEl.className = 'hud-term';
    this.termEl.textContent = '大一 · 上';

    this.moneyEl = document.createElement('div');
    this.moneyEl.className = 'hud-money';
    this.moneyEl.textContent = '¥ 0';
    // N41：快速模式隐藏金钱栏（避免"月光族"等金钱类称号的土壤）
    this.moneyEl.style.display = '';

    // T5：精力显示 ●●●
    this.energyEl = document.createElement('div');
    this.energyEl.className = 'hud-energy';
    this.energyEl.title = '本学精力：走进机会会消耗（不是按钮）';
    this.energyEl.textContent = '精力 ●●●';

    top.append(this.termEl, this.moneyEl, this.energyEl);

    const bars = document.createElement('div');
    bars.className = 'hud-bars';

    for (const attr of ATTR_ORDER) {
      const box = document.createElement('div');
      box.className = 'hud-attr';
      box.dataset.key = attr.key;

      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = attr.label;

      const track = document.createElement('div');
      track.className = 'track';

      const fill = document.createElement('div');
      fill.className = 'fill';
      track.appendChild(fill);

      const value = document.createElement('span');
      value.className = 'value';
      value.textContent = '30';

      box.append(label, track, value);
      bars.appendChild(box);
      this.bars.set(attr.key, { fill, value, box });
    }

    root.append(top, bars);
    parent.appendChild(root);
  }

  setTerm(year: number, term: Term): void {
    const yearText = YEAR_LABEL[year - 1] ?? `大${year}`;
    this.termEl.textContent = `${yearText} · ${TERM_LABEL[term] ?? ''}`;
  }

  /** N41：快速模式不显示金钱栏（避免金钱类称号出现） */
  setQuickMode(isQuick: boolean): void {
    this.moneyEl.style.display = isQuick ? 'none' : '';
  }

  private readonly shownValues = new Map<AttrKey, number>();

  update(state: GameState): void {
    for (const [key, item] of this.bars) {
      const value = state.attrs[key];
      const previous = this.shownValues.get(key);
      item.fill.style.width = `${value}%`;
      if (previous !== undefined && previous !== value) {
        const direction = value > previous ? 'up' : 'down';
        item.value.classList.remove('bump-up', 'bump-down');
        // 强制重排以重新触发颜色动画。
        void item.value.offsetWidth;
        item.value.classList.add(`bump-${direction}`);
        window.setTimeout(() => item.value.classList.remove(`bump-${direction}`), 520);
        const started = performance.now();
        const from = previous;
        const tick = (now: number): void => {
          const p = Math.min(1, (now - started) / 360);
          const shown = Math.round(from + (value - from) * p);
          item.value.textContent = String(shown);
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      } else {
        item.value.textContent = String(value);
      }
      this.shownValues.set(key, value);
    }
    this.moneyEl.textContent = `¥ ${state.money}`;
    // T5：精力 ●●● / ●●○ / ●○○ / ○○○
    const e = state.energy ?? 3;
    const dots = '●'.repeat(e) + '○'.repeat(Math.max(0, 3 - e));
    this.energyEl.textContent = `精力 ${dots}`;
    this.energyEl.style.opacity = e <= 1 ? '0.6' : '1';
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  /** 供 Toast 定位飘字：返回属性条或金钱元素 */
  targetFor(changeKey: string): HTMLElement | null {
    if (changeKey === 'money') return this.moneyEl;
    const bar = this.bars.get(changeKey as AttrKey);
    return bar ? bar.box : null;
  }
}
