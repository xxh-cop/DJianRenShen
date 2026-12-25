import { bus, BUS } from '../bus';
import { audio } from '../game/Audio';

/** 游戏内菜单：暂停与音量，不推进剧情。 */
export class GameMenu {
  private readonly layer: HTMLDivElement;
  private readonly sliders: Record<'master' | 'music' | 'ambience' | 'sfx', HTMLInputElement>;
  private readonly mutedEl: HTMLInputElement;
  private openState = false;

  constructor(parent: HTMLElement, private readonly canOpen: () => boolean) {
    this.layer = document.createElement('div');
    this.layer.className = 'game-menu-layer hidden';

    const panel = document.createElement('div');
    panel.className = 'audio-panel game-menu-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '停一下');

    const title = document.createElement('div');
    title.className = 'setup-title';
    title.textContent = '停一下';

    const rows: Array<{ key: 'master' | 'music' | 'ambience' | 'sfx'; label: string }> = [
      { key: 'master', label: '总音量' },
      { key: 'music', label: '音乐' },
      { key: 'ambience', label: '环境音' },
      { key: 'sfx', label: '音效' },
    ];
    const sliders = {} as Record<'master' | 'music' | 'ambience' | 'sfx', HTMLInputElement>;
    const controls: HTMLElement[] = [];
    for (const row of rows) {
      const label = document.createElement('label');
      label.className = 'audio-row';
      const span = document.createElement('span');
      span.textContent = row.label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.addEventListener('input', () => {
        audio.setSettings({ [row.key]: Number(input.value) / 100 });
      });
      label.append(span, input);
      sliders[row.key] = input;
      controls.push(label);
    }
    this.sliders = sliders;

    const muteLabel = document.createElement('label');
    muteLabel.className = 'audio-check';
    this.mutedEl = document.createElement('input');
    this.mutedEl.type = 'checkbox';
    this.mutedEl.addEventListener('change', () => {
      audio.setSettings({ muted: this.mutedEl.checked });
    });
    muteLabel.append(this.mutedEl, document.createTextNode(' 静音'));
    controls.push(muteLabel);

    const actions = document.createElement('div');
    actions.className = 'game-menu-actions';

    const continueBtn = document.createElement('button');
    continueBtn.type = 'button';
    continueBtn.className = 'screen-btn primary';
    continueBtn.textContent = '接着走';
    continueBtn.addEventListener('click', () => this.close(true));

    const leaveTicketBtn = document.createElement('button');
    leaveTicketBtn.type = 'button';
    leaveTicketBtn.className = 'screen-btn';
    leaveTicketBtn.textContent = '提前下车，看车票';
    leaveTicketBtn.addEventListener('click', () => {
      this.close(false);
      bus.emit(BUS.GAME_LEAVE, { to: 'ticket' });
    });

    const leaveTitleBtn = document.createElement('button');
    leaveTitleBtn.type = 'button';
    leaveTitleBtn.className = 'screen-btn';
    leaveTitleBtn.textContent = '回到标题';
    leaveTitleBtn.addEventListener('click', () => {
      this.close(false);
      bus.emit(BUS.GAME_LEAVE, { to: 'title' });
    });

    actions.append(continueBtn, leaveTicketBtn, leaveTitleBtn);
    panel.append(title, ...controls, actions);
    this.layer.appendChild(panel);
    parent.appendChild(this.layer);

    window.addEventListener('keydown', this.handleKeyDown, true);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (event.repeat) return;
      if (this.openState) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.close(true);
      } else if (this.canOpen()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.open();
      }
      return;
    }
    if (this.openState) event.stopImmediatePropagation();
  };

  open(): void {
    if (this.openState || !this.canOpen()) return;
    this.openState = true;
    this.syncControls();
    this.layer.classList.remove('hidden');
    bus.emit(BUS.GAME_PAUSE, { paused: true });
  }

  private close(resume: boolean): void {
    if (!this.openState) return;
    this.openState = false;
    this.layer.classList.add('hidden');
    if (resume) bus.emit(BUS.GAME_PAUSE, { paused: false });
  }

  private syncControls(): void {
    const settings = audio.getSettings();
    this.sliders.master.value = String(Math.round(settings.master * 100));
    this.sliders.music.value = String(Math.round(settings.music * 100));
    this.sliders.ambience.value = String(Math.round(settings.ambience * 100));
    this.sliders.sfx.value = String(Math.round(settings.sfx * 100));
    this.mutedEl.checked = settings.muted;
  }
}
