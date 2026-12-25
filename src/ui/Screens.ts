import { bus, BUS } from '../bus';
import { OPENING_QUIZ_ENABLED } from '../config';
import { buildQuizExport, clearQuizRuns } from '../core/quiz';
import { normalizeGameMode } from '../core/mode';
import type { GameMode } from '../core/mode';
import { RNG } from '../core/rng';
import { drawTrait } from '../core/setup';
import { createCountdown } from './Countdown';
import type { TraitDef } from '../core/setup';
import type { AttrKey, MajorKey } from '../core/types';
import { majorDefs, traitDefs } from '../game/loadStory';
import { audio } from '../game/Audio';
import aboutJson from '../data/about.json' with { type: 'json' };
import sourcesJson from '../data/sources.json' with { type: 'json' };

const NAMES = ['林小满', '陈知行', '苏一', '周予安', '许星河', '何佳', '程野', '叶知秋'];
const ATTR_KEYS: AttrKey[] = ['study', 'skill', 'exp', 'social', 'mood'];
const ATTR_LABEL: Record<AttrKey, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
};

// C6-4：属性语义表（供 lint-text 启发式使用）
export const ATTR_SEMANTICS: Record<AttrKey, string[]> = {
  study: ['课', '考', '书', '作业', '自习', '图书馆', '成绩', '挂科', '复习', '课程', '讲座', '笔记', '真题', '奖学金', '期末'],
  skill: ['项目', '技能', '练', '工具', '作品', '代码', '实验', '比赛', '证书', '动手', '实战', '开发'],
  exp: ['实习', '见', '见识', '社会', '实践', '外出', '尝试', '经历', '认识', '走遍', '出差', '调研', '参观'],
  social: ['聊', '朋友', '室友', '社团', '聚会', '认识', '人脉', '打招呼', '群', '合作', '团队', '一起', '伙伴', '圈子'],
  mood: ['累', '烦', '郁闷', '开心', '难过', '心态', 'emo', '躺平', '振奋', '焦虑', '孤独', '放松', '畅快', '治愈', '暖', '舒服', '安稳', '踏实', '平静', '沮丧', '失落', '失望', '疲惫', '累了', '消沉', '低落'],
};

function effectEntries(def: { attrs?: Partial<Record<AttrKey, number>> }): Array<{ text: string; positive: boolean }> {
  const entries: Array<{ text: string; positive: boolean }> = [];
  for (const key of ATTR_KEYS) {
    const delta = def.attrs?.[key];
    if (typeof delta !== 'number' || delta === 0) continue;
    entries.push({
      text: `${ATTR_LABEL[key]} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`,
      positive: delta > 0,
    });
  }
  return entries;
}

function effectText(def: { attrs?: Partial<Record<AttrKey, number>> }): string {
  return effectEntries(def).map((entry) => entry.text).join(' · ');
}

/** 标题 / 设置两个 HTML 页面；结局报告由 Report 负责 */
export class Screens {
  private readonly titlePanel: HTMLDivElement;
  private readonly setupPanel: HTMLDivElement;

  private majorId: MajorKey = 'computer';
  private gender: 'male' | 'female' = 'male';
  private crushPref: 'off' | 'female' | 'male' = 'off'; // C6-4
  private nameInput!: HTMLInputElement;
  private trait: TraitDef = traitDefs[0];
  private seed = 0;
  private gameMode: GameMode = 'quick';

  constructor(parent: HTMLElement) {
    this.titlePanel = document.createElement('div');
    this.titlePanel.className = 'screen hidden';
    this.titlePanel.innerHTML = `
      <div class="screen-title">D键人生</div>
      <div class="screen-ticket" aria-hidden="true">
        <div class="screen-ticket-head">江州大学 / 2022.09 → 2026.06 / ？</div>
        <div class="screen-ticket-slots">
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
          <span class="screen-ticket-slot"></span>
        </div>
      </div>
      <div class="screen-title-sub">四年，按住 D 就会过去。你停下来的每一次，都印在毕业车票上。</div>
      <div class="screen-buttons">
        <button type="button" class="screen-btn primary title-start" data-action="quick">开始（约 7 分钟）</button>
        <div class="screen-pair">
          <button type="button" class="screen-btn" data-action="settings">声音与手感</button>
          <button type="button" class="screen-btn" data-action="about">关于作品</button>
        </div>
        <button type="button" class="screen-btn title-start hidden" data-action="continue-quick">继续上次</button>
        <button type="button" class="screen-btn title-dates" data-action="dates">先不玩，查我接下来要赶的报名</button>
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
      <div class="about-panel hidden" data-panel="about" role="dialog" aria-label="关于作品">
        <div class="setup-title">关于作品</div>
        <div class="about-section" data-about="targetAudience"></div>
        <div class="about-section" data-about="problem"></div>
        <div class="about-section" data-about="solution"></div>
        <div class="about-section" data-about="gameplay"></div>
        <div class="about-section" data-about="verification"></div>
        <div class="about-section" data-about="sourcesHint"></div>
        <div class="about-section" data-about="sourcesList"></div>
        <div class="about-section" data-about="credits"></div>
        <div class="about-section" data-about="creationProcessUrl"></div>
        <div class="about-section">
          <button type="button" class="screen-btn wide${OPENING_QUIZ_ENABLED ? '' : ' hidden'}" data-action="export-quiz-data">导出试玩数据（JSON）</button>
          <div class="about-hint${OPENING_QUIZ_ENABLED ? '' : ' hidden'}">匿名、不上传。包含你本机最近 50 局的前测 / 复测得分。</div>
          <button type="button" class="screen-btn${OPENING_QUIZ_ENABLED ? '' : ' hidden'}" data-action="clear-quiz-data">清空本机存档</button>
        </div>
        <button type="button" class="screen-btn primary wide" data-action="close-about">返回</button>
      </div>
      <div class="about-panel hidden" data-panel="dates" role="dialog" aria-label="接下来要赶的报名">
        <div class="setup-title">接下来要赶的报名</div>
        <div data-countdown-mount></div>
        <button type="button" class="screen-btn primary wide" data-action="close-dates">返回</button>
      </div>
    `;
    const datesMount = this.titlePanel.querySelector('[data-countdown-mount]') as HTMLElement;
    datesMount.appendChild(createCountdown('year1').el);
    this.titlePanel.addEventListener('click', (event) => {
      // C8-3：同 Setup 页 —— 用 closest 向上找 [data-action] 祖先，兼容子元素点击
      const target = event.target as HTMLElement;
      const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
      if (target.closest('button')) {
        document.querySelectorAll('.input-hint').forEach((el) => el.remove());
      }
      if (action === 'quick') {
        this.startQuick();
      }
      if (action === 'continue-quick') { void audio.unlock(); bus.emit(BUS.GAME_START, { mode: 'continue', gameMode: 'quick' }); }
      if (action === 'settings') {
        this.refreshSettings(true);
        this.titlePanel.querySelector('.screen-buttons')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-ticket')?.classList.add('hidden');
      }
      if (action === 'close-settings') {
        this.refreshSettings(false);
      }
      if (action === 'about') {
        this.fillAboutPanel();
        this.titlePanel.querySelector('.screen-buttons')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-ticket')?.classList.add('hidden');
        const panel = this.titlePanel.querySelector('[data-panel="about"]');
        panel?.classList.remove('hidden');
      }
      if (action === 'close-about') {
        const panel = this.titlePanel.querySelector('[data-panel="about"]');
        panel?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-buttons')?.classList.remove('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.remove('hidden');
        this.titlePanel.querySelector('.screen-ticket')?.classList.remove('hidden');
      }
      if (action === 'dates') {
        this.titlePanel.querySelector('.screen-buttons')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-ticket')?.classList.add('hidden');
        this.titlePanel.querySelector('[data-panel="dates"]')?.classList.remove('hidden');
      }
      if (action === 'close-dates') {
        this.titlePanel.querySelector('[data-panel="dates"]')?.classList.add('hidden');
        this.titlePanel.querySelector('.screen-buttons')?.classList.remove('hidden');
        this.titlePanel.querySelector('.screen-title-sub')?.classList.remove('hidden');
        this.titlePanel.querySelector('.screen-ticket')?.classList.remove('hidden');
      }
      if (action === 'export-quiz-data') {
        this.exportQuizData();
      }
      if (action === 'clear-quiz-data') {
        if (confirm('确定要清空本机所有试玩存档吗？此操作不可撤销。')) {
          clearQuizRuns();
          alert('已清空本机试玩存档。');
        }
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
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      if (event.code !== 'KeyD' && event.key !== 'd' && event.key !== 'D') return;
      if (this.titlePanel.classList.contains('hidden')) return;
      const settingsPanel = this.titlePanel.querySelector('[data-panel="settings"]');
      const aboutPanel = this.titlePanel.querySelector('[data-panel="about"]');
      const datesPanel = this.titlePanel.querySelector('[data-panel="dates"]');
      const settingsOpen = settingsPanel ? !settingsPanel.classList.contains('hidden') : false;
      const aboutOpen = aboutPanel ? !aboutPanel.classList.contains('hidden') : false;
      const datesOpen = datesPanel ? !datesPanel.classList.contains('hidden') : false;
      if (settingsOpen || aboutOpen || datesOpen) return;
      event.preventDefault();
      this.startQuick();
    });

    this.setupPanel = document.createElement('div');
    this.setupPanel.className = 'screen hidden';
    this.setupPanel.innerHTML = `
      <div class="setup-card">
        <div class="setup-title">开学前</div>
        <div class="setup-scroll">
          <div class="setup-people">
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
              <span class="setup-label">心动线</span>
              <div class="chip-group" data-group="crush">
                <button type="button" class="chip" data-crush="off">不开启</button>
                <button type="button" class="chip" data-crush="female">女生</button>
                <button type="button" class="chip" data-crush="male">男生</button>
              </div>
            </div>
            <div class="setup-row">
              <span class="setup-label">名字</span>
              <input class="name-input" maxlength="8" />
              <button type="button" class="chip small" data-action="rename">随机</button>
            </div>
          </div>
          <div class="setup-trait">
            <div class="trait-name"></div>
            <div class="trait-desc"></div>
            <div class="trait-effect"></div>
          </div>
        </div>
        <button type="button" class="screen-btn primary wide" data-action="confirm">走进大学</button>
      </div>
    `;
    this.nameInput = this.setupPanel.querySelector('.name-input') as HTMLInputElement;
    this.buildMajorChips();
    this.setupPanel.addEventListener('click', (event) => this.handleSetupClick(event));
    parent.append(this.titlePanel, this.setupPanel);
  }

  showTitle(hasQuickSave = false): void {
    this.hideAll();
    this.refreshSettings(false);
    this.titlePanel.querySelector('[data-panel="about"]')?.classList.add('hidden');
    this.titlePanel.querySelector('[data-panel="dates"]')?.classList.add('hidden');
    this.titlePanel.querySelector('[data-action="continue-quick"]')?.classList.toggle('hidden', !hasQuickSave);
    this.titlePanel.querySelector('.screen-ticket')?.classList.remove('hidden');
    this.titlePanel.classList.remove('hidden');

    // B11：标题页操作提示 —— 触屏/键盘差异化显示，3 秒后淡出
    this.showInputHint();
  }

  private startQuick(): void {
    void audio.unlock();
    bus.emit(BUS.GAME_START, { mode: 'new', gameMode: 'quick' });
    this.showFirstRunToast();
  }

  /** B11：显示一次性操作提示（键盘/触屏差异化），3 秒后淡出 */
  private showInputHint(): void {
    // 只显示一次（本 session 内）
    if ((window as any).__dkeyInputHintShown) return;
    (window as any).__dkeyInputHintShown = true;

    const isTouch = typeof window !== 'undefined'
      && window.matchMedia?.('(pointer: coarse)')?.matches;

    const hint = document.createElement('div');
    hint.className = 'input-hint';
    hint.textContent = isTouch
      ? '点击「开始」进入'
      : '按 D 开始 · 空格继续';

    document.getElementById('ui')?.appendChild(hint);
    window.setTimeout(() => hint.classList.add('input-hint-fade'), 2800);
    window.setTimeout(() => hint.remove(), 3300);
  }

  showSetup(gameMode: unknown = 'quick'): void {
    this.hideAll();
    this.gameMode = normalizeGameMode(gameMode);
    const modeLabel = this.setupPanel.querySelector('.setup-mode');
    if (modeLabel) modeLabel.textContent = this.gameMode === 'quick' ? '大学四年 · 约 7 分钟' : '完整模式 · 走完大学四年';
    this.seed = Date.now() >>> 0;
    this.trait = drawTrait(traitDefs, this.seed);
    this.nameInput.value = new RNG(this.seed ^ 0x1f2e3d4c).pick(NAMES);
    this.majorId = 'computer';
    this.gender = 'male';
    this.crushPref = 'off'; // C6-4 默认不开启心动线

    (this.setupPanel.querySelector('.trait-name') as HTMLElement).textContent = `开局签：${this.trait.name}`;
    (this.setupPanel.querySelector('.trait-desc') as HTMLElement).textContent = this.trait.desc;
    const traitEffect = this.setupPanel.querySelector('.trait-effect') as HTMLElement;
    traitEffect.replaceChildren();
    effectEntries(this.trait).forEach((entry, index) => {
      if (index > 0) traitEffect.appendChild(document.createTextNode(' · '));
      const span = document.createElement('span');
      span.textContent = entry.text;
      span.style.color = entry.positive ? '#8fd6a0' : '#f0a58a';
      traitEffect.appendChild(span);
    });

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
      this.titlePanel.querySelector('.screen-ticket')?.classList.remove('hidden');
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
    // C8-3：用 closest 找最近的带 data-action 的祖先 —— 防止按钮加子元素（如 icon <span>）
    // 导致 event.target 变成子元素、读不到 dataset
    const actionEl = target.closest<HTMLElement>('[data-action]');
    const action = actionEl?.dataset.action;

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
    // C6-4：心动线设置
    const crush = target.dataset.crush as 'off' | 'female' | 'male' | undefined;
    if (crush) {
      this.crushPref = crush;
      this.refreshChips();
      return;
    }
    if (action === 'rename') {
      this.nameInput.value = new RNG(Date.now() >>> 0).pick(NAMES);
      return;
    }
    // C8-3：Setup 页兜底 "🔊 启用声音" 按钮（绕开浏览器自动播放拦截）
    if (action === 'enable-audio' && actionEl) {
      void audio.unlock();
      this.showEnableAudioDone(actionEl);
      return;
    }
    if (action === 'confirm') {
      void audio.unlock();
      const name = this.nameInput.value.trim() || '无名同学';
      bus.emit(BUS.SETUP_CONFIRM, {
        majorId: this.majorId,
        traitId: this.trait.id,
        gender: this.gender,
        name,
        seed: this.seed,
        gameMode: this.gameMode,
        crushPref: this.crushPref, // C6-4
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
    // C6-4：心动线 chip 高亮
    this.setupPanel.querySelectorAll<HTMLButtonElement>('.chip[data-crush]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.crush === this.crushPref);
    });
  }

  /** C8-3：Setup 页点完"🔊 启用声音"给个视觉反馈（临时替换按钮文案 1.5s） */
  private showEnableAudioDone(btn: HTMLElement): void {
    const orig = btn.textContent;
    btn.textContent = '🔊 已启用 ✓';
    btn.classList.add('audio-enable-done');
    window.setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove('audio-enable-done');
    }, 1500);
  }

  /** T10：导出本机匿名试玩数据为 JSON 文件 */
  private exportQuizData(): void {
    const data = buildQuizExport();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    a.download = `dkey-quiz-runs-v${data.version}-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /** C8-1 + F0 止血：填充"关于作品"面板（从 about.json 读取；TODO/占位字段不显示） */
  private fillAboutPanel(): void {
    const panel = this.titlePanel.querySelector('[data-panel="about"]');
    if (!panel) return;
    const tpl = aboutJson as Record<string, unknown>;
    const sections: Array<[string, string, string]> = [
      ['targetAudience', '目标用户', (tpl.targetAudience as string) || '—'],
      ['problem', '场景与困难', (tpl.problem as string) || '—'],
      ['solution', '方案', (tpl.solution as string) || '—'],
      ['verification', '效果怎么验证', (tpl.verification as string) || '—'],
      ['sourcesHint', '资料来源', (tpl.sourcesHint as string) || '—'],
      ['creationProcessUrl', '创作过程', (tpl.creationProcessUrl as string) || '—'],
    ];
    for (const [key, label, text] of sections) {
      const el = panel.querySelector<HTMLElement>(`[data-about="${key}"]`);
      if (!el) continue;
      // F0：TODO / 占位 / example / XX 开头的字段整块隐藏
      const trimmed = text.trim();
      const looksLikePlaceholder =
        trimmed.startsWith('TODO') || trimmed.includes('占位') || /^[Xx]{2}/.test(trimmed);
      if (looksLikePlaceholder) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = '';
      el.innerHTML = `<b>${label}：</b> ${text}`;
    }
    // 资料来源：从 sources.json 读取官方入口（去重）
    const sourcesEl = panel.querySelector<HTMLElement>('[data-about="sourcesList"]');
    if (sourcesEl) {
      const list = ((sourcesJson as { sources?: Array<{ name: string; domain: string; url: string }> }).sources ?? []);
      const seen = new Set<string>();
      const items = list.filter((item) => {
        if (!item.url || seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
      });
      if (items.length === 0) {
        sourcesEl.style.display = 'none';
      } else {
        sourcesEl.style.display = '';
        sourcesEl.innerHTML = `<b>官方入口：</b><ul class="about-list">${items
          .map((item) => `<li><a href="${item.url}" target="_blank" rel="noopener noreferrer">${item.name}</a>（${item.domain}）</li>`)
          .join('')}</ul>`;
      }
    }
    // 素材来源：从 about.credits 读取
    const creditsEl = panel.querySelector<HTMLElement>('[data-about="credits"]');
    if (creditsEl) {
      const items = ((tpl.credits as string[]) || []).filter((s) => typeof s === 'string' && s.trim().length > 0);
      if (items.length === 0) {
        creditsEl.style.display = 'none';
      } else {
        creditsEl.style.display = '';
        creditsEl.innerHTML = `<b>素材来源：</b><ul class="about-list">${items.map((s) => `<li>${s}</li>`).join('')}</ul>`;
      }
    }
    // gameplay 是数组，单独渲染；空数组 / 全为占位时隐藏整块
    const gpEl = panel.querySelector<HTMLElement>('[data-about="gameplay"]');
    if (gpEl) {
      const items = ((tpl.gameplay as string[]) || []).filter((s) => {
        const t = s.trim();
        return t.length > 0 && !t.startsWith('TODO') && !t.includes('占位');
      });
      if (items.length === 0) {
        gpEl.style.display = 'none';
      } else {
        gpEl.style.display = '';
        gpEl.innerHTML = `<b>玩法说明：</b><ol>${items.map((s) => `<li>${s}</li>`).join('')}</ol>`;
      }
    }
  }

  /** C8-1：快速模式首次进入显示 3 秒操作提示（localStorage 跳过） */
  private showFirstRunToast(): void {
    try {
      if (localStorage.getItem('dkey-first-run-toast-done')) return;
    } catch {
      // SSR 或隐私模式下 localStorage 不可用，跳过提示
      return;
    }
    const isTouch = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    const toast = document.createElement('div');
    toast.className = 'first-run-toast';
    toast.innerHTML = isTouch
      ? '👆 按住<strong>右半屏</strong>走路 · 点击<strong>跳过对话</strong> · 遇到路牌<strong>点一下</strong>就看机会'
      : '⌨ 按住 <strong>D</strong> 前进 · 空格 <strong>加速文字</strong> · 遇到路牌按 <strong>W</strong> 查看机会';
    toast.title = '点击立即关闭';
    toast.style.cursor = 'pointer';
    document.body.appendChild(toast);
    const close = () => {
      toast.remove();
      try { localStorage.setItem('dkey-first-run-toast-done', '1'); } catch { /* ignore */ }
    };
    toast.addEventListener('click', close, { once: true });
    // 3 秒后自动关闭
    window.setTimeout(close, 3000);
  }
}
