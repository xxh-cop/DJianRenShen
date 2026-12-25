import { ticketStubs } from '../core/ticket';
import type { AttrKey, GameState, Term } from '../core/types';
import { seenViews } from '../core/views';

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
  private readonly ticketEl: HTMLDivElement;
  private readonly ticketMarksEl: HTMLDivElement;
  private readonly ticketHintEl: HTMLDivElement;
  private readonly moneyEl: HTMLDivElement;
  private readonly energyEl: HTMLDivElement;
  /** 上一帧车票条码的集合，用于判断哪一道是新落下的 */
  private ticketKeys = new Set<string>();
  /** 上一帧已看过的风景，用于判断哪一枚是新盖上的 */
  private ticketViewKeys = new Set<string>();
  private ticketKey = '';
  private ticketHintShown = false;
  private ticketHintTimer: number | undefined;
  private readonly bars = new Map<AttrKey, { fill: HTMLDivElement; value: HTMLSpanElement; box: HTMLDivElement }>();
  /** 序章特殊 HUD：保留原学期文字以便条件解除后恢复 */
  private normalTermText = '大一 · 上';
  private introActive = false;

  constructor(parent: HTMLElement, onMenu: () => void = () => {}) {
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

    // 顶部小车票：学期和精力之间，每遇到一个机会多一道
    this.ticketEl = document.createElement('div');
    this.ticketEl.className = 'hud-ticket hidden';
    const ticketRow = document.createElement('div');
    ticketRow.className = 'hud-ticket-row';
    const ticketLabel = document.createElement('span');
    ticketLabel.className = 'hud-ticket-label';
    ticketLabel.textContent = '车票';
    this.ticketMarksEl = document.createElement('div');
    this.ticketMarksEl.className = 'hud-ticket-marks';
    ticketRow.append(ticketLabel, this.ticketMarksEl);
    this.ticketHintEl = document.createElement('div');
    this.ticketHintEl.className = 'hud-ticket-hint hidden';
    this.ticketHintEl.textContent = '停下来印一道，走过去留空';
    this.ticketEl.append(ticketRow, this.ticketHintEl);

    // T5：精力显示 ●●●
    this.energyEl = document.createElement('div');
    this.energyEl.className = 'hud-energy';
    this.energyEl.title = '本学期精力：走进机会会消耗（不是按钮）';
    this.energyEl.textContent = '精力 ●●●';

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'hud-menu';
    menuBtn.textContent = '菜单';
    menuBtn.addEventListener('click', () => onMenu());

    const right = document.createElement('div');
    right.className = 'hud-right';
    right.append(this.moneyEl, this.energyEl, menuBtn);

    top.append(this.termEl, this.ticketEl, right);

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

  setTerm(year: number, term: Term, place = ''): void {
    const yearText = YEAR_LABEL[year - 1] ?? `大${year}`;
    this.normalTermText = `${yearText} · ${TERM_LABEL[term] ?? ''}${place ? `　${place}` : ''}`;
    if (!this.introActive) this.termEl.textContent = this.normalTermText;
  }

  /** 序章（大一·江州站·非二周目·未看过序章）只显示毕业日期，隐藏属性条和精力。 */
  private applyIntroHud(state: GameState): void {
    const introActive = state.year === 1
      && state.sceneId === 'train_station'
      && !state.newGamePlus
      && !state.flags.includes('intro_seen');
    this.introActive = introActive;
    this.root.classList.toggle('hud-intro', introActive);
    this.termEl.textContent = introActive ? '2026 年 6 月 · 毕业那天' : this.normalTermText;
  }

  /** N41：快速模式不显示金钱栏（避免金钱类称号出现） */
  setQuickMode(isQuick: boolean): void {
    this.moneyEl.style.display = isQuick ? 'none' : '';
  }

  private readonly shownValues = new Map<AttrKey, number>();

  update(state: GameState): void {
    this.applyIntroHud(state);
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
    this.updateTicket(state);
  }

  /** 毕业车票：按 flags 顺序画条码，新的一道从上方落下；条码后面是看过的风景圆点 */
  private updateTicket(state: GameState): void {
    const stubs = ticketStubs(state);
    const views = seenViews(state);
    const stubKey = stubs.map((stub) => `${stub.id}:${stub.status}`).join('|');
    const viewKey = views.map((view) => view.kind).join(',');
    const key = `${stubKey}#${viewKey}`;
    if (key === this.ticketKey) return;

    const previousKeys = this.ticketKeys;
    const previousViews = this.ticketViewKeys;
    this.ticketKey = key;
    this.ticketKeys = new Set(stubs.map((stub) => `${stub.id}:${stub.status}`));
    this.ticketViewKeys = new Set(views.map((view) => view.kind));

    if (stubs.length === 0 && views.length === 0) {
      this.ticketMarksEl.innerHTML = '';
      this.ticketEl.classList.add('hidden');
      this.ticketHintShown = false;
      this.hideTicketHint();
      return;
    }

    this.ticketEl.classList.remove('hidden');
    this.ticketMarksEl.innerHTML = '';
    for (const stub of stubs) {
      const mark = document.createElement('span');
      mark.className = `hud-ticket-mark ${stub.status}`;
      mark.dataset.id = stub.id;
      if (!previousKeys.has(`${stub.id}:${stub.status}`)) mark.classList.add('drop');
      this.ticketMarksEl.appendChild(mark);
    }
    for (const view of views) {
      const dot = document.createElement('span');
      dot.className = 'hud-ticket-view';
      dot.style.background = view.color;
      if (!previousViews.has(view.kind)) dot.classList.add('drop');
      this.ticketMarksEl.appendChild(dot);
    }

    if (stubs.length > 3) this.hideTicketHint();
    if (previousKeys.size === 0 && stubs.length > 0 && !this.ticketHintShown && stubs.length <= 3) {
      this.ticketHintShown = true;
      this.showTicketHint();
    }
  }

  private showTicketHint(): void {
    this.hideTicketHint();
    this.ticketHintEl.classList.remove('hidden');
    this.ticketHintTimer = window.setTimeout(() => {
      this.ticketHintEl.classList.add('hidden');
      this.ticketHintTimer = undefined;
    }, 5000);
  }

  private hideTicketHint(): void {
    if (this.ticketHintTimer !== undefined) {
      window.clearTimeout(this.ticketHintTimer);
      this.ticketHintTimer = undefined;
    }
    this.ticketHintEl.classList.add('hidden');
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  /** 看风景时藏起属性条、金钱、精力和车票说明，只留学期、车票和菜单。 */
  setViewMode(on: boolean): void {
    this.root.classList.toggle('hud-view', on);
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** 供 Toast 定位飘字：返回属性条或金钱元素 */
  targetFor(changeKey: string): HTMLElement | null {
    if (changeKey === 'money') return this.moneyEl;
    const bar = this.bars.get(changeKey as AttrKey);
    return bar ? bar.box : null;
  }
}
