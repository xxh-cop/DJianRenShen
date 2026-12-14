import { audio } from '../game/Audio';
import { InputGate } from '../core/inputGate';

export interface ChoiceItem {
  id: string;
  text: string;
  /** 二周目时在选项右上角显示「似曾相识」角标 */
  dejaVu?: boolean;
}

export interface ChoiceOptions {
  /** 限时（秒）；超过后自动选择 timeoutOptionId */
  timeLimit?: number;
  timeoutOptionId?: string;
}

/**
 * 最多 4 个选项，支持鼠标、触摸和数字键 1～4；可选限时自动选择
 *
 * T3：Enter/Space 确认必须是玩家主动的新按键——用 InputGate 闸门。
 */
export class Choices {
  private readonly root: HTMLDivElement;
  private readonly items: ChoiceItem[] = [];
  private onPick: ((optionId: string) => void) | null = null;
  private visible = false;
  private timerId: number | null = null;
  // T3：限时计时改为"有效时间"——页面 hidden 时暂停
  private remainingMs = 0;
  private lastTickMs = 0;
  private selected = 0;

  // T3：InputGate 闸门 + 键跟踪
  private readonly gate = new InputGate();
  private readonly heldCodes = new Set<string>();
  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.heldCodes.delete(e.code);
    this.gate.markReleased(e.code);
  };

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'choices hidden';
    parent.appendChild(this.root);
    // T3：监听全局 keyup 维护 heldCodes
    window.addEventListener('keyup', this.onKeyUp);
  }

  show(items: ChoiceItem[], onPick: (optionId: string) => void, options: ChoiceOptions = {}): void {
    this.hide();
    this.items.push(...items.slice(0, 4));
    this.onPick = onPick;
    this.root.replaceChildren();

    this.items.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice';

      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = String(index + 1);

      const label = document.createElement('span');
      label.textContent = item.text;

      button.append(key, label);

      if (item.dejaVu) {
        const badge = document.createElement('span');
        badge.className = 'dejavu-badge';
        badge.textContent = '似曾相识';
        button.appendChild(badge);
      }

      button.addEventListener('mouseenter', () => {
        this.selected = index;
        this.refreshSelection();
        audio.playSfx('choice_hover');
      });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        audio.playSfx('choice_confirm');
        this.pick(item.id);
      });
      this.root.appendChild(button);
    });

    if (options.timeLimit && options.timeLimit > 0) {
      this.startTimer(options.timeLimit, options.timeoutOptionId);
    }

    this.selected = 0;
    this.refreshSelection();
    this.root.classList.remove('hidden');
    this.visible = true;
    window.addEventListener('keydown', this.handleKey);
    // T3：打开闸门（防止按住 Space/Enter 走进选项后自动确认）
    this.gate.open(performance.now(), this.heldCodes);
  }

  hide(): void {
    this.stopTimer();
    this.visible = false;
    this.onPick = null;
    this.items.length = 0;
    this.root.classList.add('hidden');
    this.root.replaceChildren();
    window.removeEventListener('keydown', this.handleKey);
    // T3：关闭闸门
    this.gate.close();
  }

  private startTimer(timeLimit: number, timeoutOptionId?: string): void {
    const timer = document.createElement('div');
    timer.className = 'choice-timer';
    timer.textContent = `剩 ${Math.ceil(timeLimit)} 秒`;
    this.root.prepend(timer);
    // T3："有效时间"计时——页面 hidden 时不消耗 remainingMs
    // 旧写法：deadline = Date.now() + timeLimit*1000，后台 wall clock 继续走
    this.remainingMs = timeLimit * 1000;
    this.lastTickMs = performance.now();

    this.timerId = window.setInterval(() => {
      const now = performance.now();
      // 页面可见才消耗时间；hidden 时只更新锚点，避免回来时一次性吃掉后台 delta
      if (document.visibilityState === 'visible') {
        this.remainingMs -= now - this.lastTickMs;
      }
      this.lastTickMs = now;

      if (this.remainingMs <= 0) {
        this.remainingMs = 0;
        this.stopTimer();
        const target =
          this.items.find((item) => item.id === timeoutOptionId) ?? this.items[this.items.length - 1];
        if (target) {
          timer.textContent = '时间到';
          this.pick(target.id);
        }
        return;
      }
      timer.textContent = `剩 ${Math.ceil(this.remainingMs / 1000)} 秒`;
    }, 100);
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private pick(optionId: string): void {
    const done = this.onPick;
    this.hide();
    done?.(optionId);
  }

  private refreshSelection(): void {
    this.root.querySelectorAll<HTMLButtonElement>('.choice').forEach((button, index) => {
      button.classList.toggle('selected', index === this.selected);
    });
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    // T3：跟踪当前按下的键（让 gate.open() 能快照）
    this.heldCodes.add(event.code);
    const numberIndex = ['1', '2', '3', '4'].indexOf(event.key);
    if (numberIndex >= 0 && numberIndex < this.items.length) {
      event.preventDefault();
      event.stopPropagation();
      audio.playSfx('choice_confirm');
      this.pick(this.items[numberIndex].id);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.selected = (this.selected + delta + this.items.length) % this.items.length;
      this.refreshSelection();
      audio.playSfx('choice_hover');
      return;
    }
    // T3：Enter/Space 确认必须是玩家主动的新按键（InputGate 闸门）
    if (event.key === 'Enter' || event.key === ' ') {
      if (!this.gate.consume('choice-confirm', performance.now(), event.code, !!event.repeat)) return;
      event.preventDefault();
      event.stopPropagation();
      const item = this.items[this.selected];
      if (item) {
        audio.playSfx('choice_confirm');
        this.pick(item.id);
      }
    }
  };
}
