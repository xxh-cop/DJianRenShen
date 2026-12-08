import { bus, BUS } from '../bus';
import { normalizeGameMode } from '../core/mode';
import type { GameMode } from '../core/mode';
import { RNG } from '../core/rng';
import { drawTrait } from '../core/setup';
import type { TraitDef } from '../core/setup';
import type { AttrKey, MajorKey } from '../core/types';
import { majorDefs, traitDefs } from '../game/loadStory';
import { audio } from '../game/Audio';

const NAMES = ['林小满', '陈知行', '苏一', '周予安', '许星河', '何佳', '程野', '叶知秋'];
const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];
const ATTR_LABEL: Record<AttrKey, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
};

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

/** 标题 / 设置两个 HTML 页面；结局报告由 Report 负责 */
export class Screens {
  private readonly titlePanel: HTMLDivElement;
  private readonly setupPanel: HTMLDivElement;

  private majorId: MajorKey = 'computer';
  private gender: 'male' | 'female' = 'male';
  private nameInput!: HTMLInputElement;
  private trait: TraitDef = traitDefs[0];
  private seed = 0;
  private gameMode: GameMode = 'full';

  constructor(parent: HTMLElement) {
    this.titlePanel = document.createElement('div');
    this.titlePanel.className = 'screen hidden';
    this.titlePanel.innerHTML = `
      <div class="screen-title-sub">按住 D，走完大学四年</div>
      <div class="screen-buttons">
        <button type="button" class="screen-btn primary" data-action="new">开始游戏</button>
        <button type="button" class="screen-btn" data-action="quick">快速模式（约 5 分钟）</button>
        <div class="screen-mode-hint">精选四年片段，保留核心选择、名场面与 HR 小游戏</div>
        <button type="button" class="screen-btn hidden" data-action="continue">继续完整模式</button>
        <button type="button" class="screen-btn hidden" data-action="continue-quick">继续快速模式</button>
        <button type="button" class="screen-btn" data-action="settings">声音与手感</button>
      </div>
      <div class="audio-panel hidden" data-panel="settings" role="dialog" aria-label="声音与手感设置">
        <div class="setup-title">声音与手感</div>
        <label class="audio-row"><span>总音量</span><input type="range" min="0" max="100" data-volume="master" /></label>
        <label class="audio-row"><span>音乐</span><input type="range" min="0" max="100" data-volume="music" /></label>
        <label class="audio-row"><span>环境音</span><input type="range" min="0" max="100" data-volume="ambience" /></label>
        <label class="audio-row"><span>音效</span><input type="range" min="0" max="100" data-volume="sfx" /></label>
        <label class="audio-check"><input type="checkbox" data-setting="muted" /> 静音</label>
        <label class="audio-check"><input type="checkbox" data-setting="vibration" /> 允许短震动（支持的设备）</label>
        <button type="button" class="screen-btn primary wide" data-action="close-settings">返回</button>
      </div>
    `;
    this.titlePanel.addEventListener('click', (event) => {
      const action = (event.target as HTMLElement).dataset.action;
      if (action === 'new') { void audio.unlock(); bus.emit(BUS.GAME_START, { mode: 'new', gameMode: 'full' }); }
      if (action === 'quick') { void audio.unlock(); bus.emit(BUS.GAME_START, { mode: 'new', gameMode: 'quick' }); }
      if (action === 'continue') { void audio.unlock(); bus.emit(BUS.GAME_START, { mode: 'continue', gameMode: 'full' }); }
      if (action === 'continue-quick') { void audio.unlock(); bus.emit(BUS.GAME_START, { mode: 'continue', gameMode: 'quick' }); }
      if (action === 'settings') {
        this.refreshSettings(true);
        this.titlePanel.querySelector('.screen-buttons')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.add('hidden');
      }
      if (action === 'close-settings') {
        this.refreshSettings(false);
        this.titlePanel.querySelector('.screen-buttons')?.classList.remove('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.remove('hidden');
      }
    });
    this.titlePanel.addEventListener('input', (event) => {
      const input = event.target as HTMLInputElement;
      const volume = input.dataset.volume as 'master' | 'music' | 'ambience' | 'sfx' | undefined;
      if (volume) {
        audio.setSettings({ [volume]: Number(input.value) / 100 });
        if (volume === 'sfx') audio.playSfx('choice_confirm');
      }
      const setting = input.dataset.setting as 'muted' | 'vibration' | undefined;
      if (setting) audio.setSettings({ [setting]: input.checked });
    });

    this.setupPanel = document.createElement('div');
    this.setupPanel.className = 'screen hidden';
    this.setupPanel.innerHTML = `
      <div class="setup-card">
        <div class="setup-title">开学前</div>
        <div class="setup-mode"></div>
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
  }

  showTitle(hasSave: boolean, hasQuickSave = false): void {
    this.hideAll();
    this.refreshSettings(false);
    this.titlePanel.querySelector('[data-action="continue"]')?.classList.toggle('hidden', !hasSave);
    this.titlePanel.querySelector('[data-action="continue-quick"]')?.classList.toggle('hidden', !hasQuickSave);
    this.titlePanel.classList.remove('hidden');
  }

  showSetup(gameMode: unknown = 'full'): void {
    this.hideAll();
    this.gameMode = normalizeGameMode(gameMode);
    const modeLabel = this.setupPanel.querySelector('.setup-mode');
    if (modeLabel) modeLabel.textContent = this.gameMode === 'quick' ? '快速模式 · 约 5 分钟' : '完整模式 · 走完大学四年';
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

  hideAll(): void {
    this.titlePanel.classList.add('hidden');
    this.setupPanel.classList.add('hidden');
  }

  private refreshSettings(show: boolean): void {
    const panel = this.titlePanel.querySelector('[data-panel="settings"]') as HTMLElement;
    panel.classList.toggle('hidden', !show);
    this.titlePanel.classList.toggle('settings-open', show);
    if (!show) {
      this.titlePanel.querySelector('.screen-buttons')?.classList.remove('hidden');
      this.titlePanel.querySelector('.screen-title-sub')?.classList.remove('hidden');
    }
    const settings = audio.getSettings();
    for (const input of this.titlePanel.querySelectorAll<HTMLInputElement>('[data-volume]')) {
      input.value = String(Math.round(settings[input.dataset.volume as 'master' | 'music' | 'ambience' | 'sfx'] * 100));
    }
    for (const input of this.titlePanel.querySelectorAll<HTMLInputElement>('[data-setting]')) {
      input.checked = settings[input.dataset.setting as 'muted' | 'vibration'];
    }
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
      void audio.unlock();
      const name = this.nameInput.value.trim() || '无名同学';
      bus.emit(BUS.SETUP_CONFIRM, {
        majorId: this.majorId,
        traitId: this.trait.id,
        gender: this.gender,
        name,
        seed: this.seed,
        gameMode: this.gameMode,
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
