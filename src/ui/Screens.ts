import { bus, BUS } from '../bus';
import type { EndingDef } from '../core/endings';
import { RNG } from '../core/rng';
import { drawTrait } from '../core/setup';
import type { TraitDef } from '../core/setup';
import type { AttrKey, GameState, MajorKey, RoommateResult } from '../core/types';
import { majorDefs, traitDefs } from '../game/loadStory';

const NAMES = ['林小满', '陈知行', '苏一', '周予安', '许星河', '何佳', '程野', '叶知秋'];
const ATTR_LABEL: Record<AttrKey, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
};
const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];

function effectText(def: { attrs?: Partial<Record<AttrKey, number>>; money?: number }): string {
  const parts: string[] = [];
  for (const key of ATTR_KEYS) {
    const delta = def.attrs?.[key];
    if (typeof delta !== 'number' || delta === 0) continue;
    parts.push(`${ATTR_LABEL[key]} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`);
  }
  if (typeof def.money === 'number' && def.money !== 0) {
    parts.push(`金钱 ${def.money > 0 ? '+' : '−'}${Math.abs(def.money)}`);
  }
  return parts.join(' · ');
}

/** 标题 / 设置 / 结局三个 HTML 页面 */
export class Screens {
  private readonly titlePanel: HTMLDivElement;
  private readonly setupPanel: HTMLDivElement;
  private readonly endingPanel: HTMLDivElement;

  private majorId: MajorKey = 'computer';
  private gender: 'male' | 'female' = 'male';
  private nameInput!: HTMLInputElement;
  private trait: TraitDef = traitDefs[0];
  private seed = 0;

  constructor(parent: HTMLElement) {
    this.titlePanel = document.createElement('div');
    this.titlePanel.className = 'screen hidden';
    this.titlePanel.innerHTML = `
      <div class="screen-title-sub">按住 D，走完大学四年</div>
      <div class="screen-buttons">
        <button type="button" class="screen-btn primary" data-action="new">开始游戏</button>
        <button type="button" class="screen-btn hidden" data-action="continue">继续上次</button>
      </div>
    `;
    this.titlePanel.addEventListener('click', (event) => {
      const action = (event.target as HTMLElement).dataset.action;
      if (action === 'new') bus.emit(BUS.GAME_START, { mode: 'new' });
      if (action === 'continue') bus.emit(BUS.GAME_START, { mode: 'continue' });
    });

    this.setupPanel = document.createElement('div');
    this.setupPanel.className = 'screen hidden';
    this.setupPanel.innerHTML = `
      <div class="setup-card">
        <div class="setup-title">开学前</div>
        <div class="setup-row">
          <span class="setup-label">专业</span>
          <div class="chip-group" data-group="major"></div>
        </div>
        <div class="setup-row">
          <span class="setup-label">角色</span>
          <div class="chip-group" data-group="gender">
            <button type="button" class="chip" data-gender="male">男生</button>
            <button type="button" class="chip" data-gender="female">女生</button>
          </div>
        </div>
        <div class="setup-row">
          <span class="setup-label">名字</span>
          <input class="name-input" maxlength="8" />
          <button type="button" class="chip small" data-action="rename">随机</button>
        </div>
        <div class="setup-trait">
          <div class="trait-name"></div>
          <div class="trait-desc"></div>
          <div class="trait-effect"></div>
        </div>
        <button type="button" class="screen-btn primary wide" data-action="confirm">走进大学</button>
      </div>
    `;
    this.nameInput = this.setupPanel.querySelector('.name-input') as HTMLInputElement;
    this.buildMajorChips();
    this.setupPanel.addEventListener('click', (event) => this.handleSetupClick(event));
    parent.append(this.titlePanel, this.setupPanel);

    this.endingPanel = document.createElement('div');
    this.endingPanel.className = 'screen ending-screen hidden';
    this.endingPanel.innerHTML = `
      <div class="ending-card">
        <div class="ending-kicker">你的去向</div>
        <div class="ending-name"></div>
        <div class="ending-text"></div>
        <div class="ending-attrs"></div>
        <div class="ending-money"></div>
        <div class="ending-roommates"></div>
        <button type="button" class="screen-btn primary" data-action="restart">再走一次</button>
      </div>
    `;
    this.endingPanel.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).dataset.action === 'restart') {
        bus.emit(BUS.GAME_RESTART, {});
      }
    });
    parent.appendChild(this.endingPanel);
  }

  showTitle(hasSave: boolean): void {
    this.hideAll();
    const continueButton = this.titlePanel.querySelector('[data-action="continue"]');
    continueButton?.classList.toggle('hidden', !hasSave);
    this.titlePanel.classList.remove('hidden');
  }

  showSetup(): void {
    this.hideAll();
    this.seed = Date.now() >>> 0;
    this.trait = drawTrait(traitDefs, this.seed);
    this.nameInput.value = new RNG(this.seed ^ 0x1f2e3d4c).pick(NAMES);
    this.majorId = 'computer';
    this.gender = 'male';

    (this.setupPanel.querySelector('.trait-name') as HTMLElement).textContent = `开局签：${this.trait.name}`;
    (this.setupPanel.querySelector('.trait-desc') as HTMLElement).textContent = this.trait.desc;
    (this.setupPanel.querySelector('.trait-effect') as HTMLElement).textContent = effectText(this.trait);

    this.refreshChips();
    this.setupPanel.classList.remove('hidden');
  }

  showEnding(ending: EndingDef, state: GameState, roommates?: RoommateResult[]): void {
    this.hideAll();
    (this.endingPanel.querySelector('.ending-name') as HTMLElement).textContent = ending.name;
    (this.endingPanel.querySelector('.ending-text') as HTMLElement).textContent = ending.text;

    const attrs = this.endingPanel.querySelector('.ending-attrs') as HTMLElement;
    attrs.replaceChildren();
    for (const key of ATTR_KEYS) {
      const item = document.createElement('div');
      item.className = 'ending-attr';
      item.innerHTML = `<span class="ending-attr-label">${ATTR_LABEL[key]}</span><span class="ending-attr-value">${state.attrs[key]}</span>`;
      attrs.appendChild(item);
    }
    (this.endingPanel.querySelector('.ending-money') as HTMLElement).textContent = `金钱 ${state.money}`;

    const rmBox = this.endingPanel.querySelector('.ending-roommates') as HTMLElement;
    rmBox.replaceChildren();
    if (roommates && roommates.length > 0) {
      const kicker = document.createElement('div');
      kicker.className = 'ending-kicker';
      kicker.style.marginTop = '14px';
      kicker.textContent = '室友们后来怎样了';
      rmBox.appendChild(kicker);
      for (const rm of roommates) {
        const card = document.createElement('div');
        card.className = 'ending-roommate';
        card.innerHTML =
          `<div class="ending-roommate-name">${rm.name} · ${rm.outcome.name}</div>` +
          `<div class="ending-roommate-text">${rm.outcome.text}</div>`;
        rmBox.appendChild(card);
      }
    }
    this.endingPanel.classList.remove('hidden');
  }

  hideAll(): void {
    this.titlePanel.classList.add('hidden');
    this.setupPanel.classList.add('hidden');
    this.endingPanel.classList.add('hidden');
  }

  private buildMajorChips(): void {
    const group = this.setupPanel.querySelector('[data-group="major"]') as HTMLElement;
    for (const major of majorDefs) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.dataset.major = major.id;
      button.textContent = major.name;
      button.title = effectText(major);
      group.appendChild(button);
    }
  }

  private handleSetupClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const major = target.dataset.major as MajorKey | undefined;
    if (major) {
      this.majorId = major;
      this.refreshChips();
      return;
    }
    const gender = target.dataset.gender as 'male' | 'female' | undefined;
    if (gender) {
      this.gender = gender;
      this.refreshChips();
      return;
    }
    if (target.dataset.action === 'rename') {
      this.nameInput.value = new RNG(Date.now() >>> 0).pick(NAMES);
      return;
    }
    if (target.dataset.action === 'confirm') {
      const name = this.nameInput.value.trim() || '无名同学';
      bus.emit(BUS.SETUP_CONFIRM, {
        majorId: this.majorId,
        traitId: this.trait.id,
        gender: this.gender,
        name,
        seed: this.seed,
      });
    }
  }

  private refreshChips(): void {
    this.setupPanel.querySelectorAll<HTMLButtonElement>('.chip[data-major]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.major === this.majorId);
    });
    this.setupPanel.querySelectorAll<HTMLButtonElement>('.chip[data-gender]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.gender === this.gender);
    });
  }
}
