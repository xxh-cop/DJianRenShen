import { audio } from '../game/Audio';
import { MODE_CONFIG } from '../core/mode';
import type { GameMode } from '../core/mode';

/**
 * 底部对话框：逐字显示。
 * 点击 / 空格：打字中则立即显示全文；显示完且是反馈模式时继续。
 */
export class Dialog {
  private readonly root: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly textEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly avatarEl: HTMLDivElement;
  private readonly portraitImg: HTMLImageElement;
  private readonly avatarText: HTMLSpanElement;

  private timer: number | null = null;
  private fullText = '';
  private shown = 0;
  private typing = false;
  private visible = false;
  /** true：文字显示完自动进入下一步（事件正文）；false：等玩家点击（反馈） */
  private autoAdvance = false;
  private onDone: (() => void) | null = null;
  private typeIntervalMs = MODE_CONFIG.full.typeIntervalMs;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'dialog hidden';

    this.avatarEl = document.createElement('div');
    this.avatarEl.className = 'dialog-avatar';
    this.portraitImg = document.createElement('img');
    this.portraitImg.className = 'dialog-portrait hidden';
    this.portraitImg.alt = '';
    this.portraitImg.draggable = false;
    this.avatarText = document.createElement('span');
    this.avatarText.className = 'dialog-avatar-text';
    this.avatarEl.append(this.portraitImg, this.avatarText);

    const body = document.createElement('div');
    body.className = 'dialog-body';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'dialog-title';

    this.textEl = document.createElement('div');
    this.textEl.className = 'dialog-text';

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'dialog-hint hidden';
    this.hintEl.textContent = '点击 / 空格 继续';

    body.append(this.titleEl, this.textEl, this.hintEl);
    this.root.append(this.avatarEl, body);
    parent.appendChild(this.root);

    this.root.addEventListener('click', () => this.advance());
    window.addEventListener('keydown', this.handleKey);
  }

  setGameMode(mode: GameMode): void {
    this.typeIntervalMs = MODE_CONFIG[mode].typeIntervalMs;
  }

  /** 显示事件正文，打完后自动进入下一步（通常是弹出选项） */
  showEvent(title: string, text: string, onDone: () => void): void {
    this.titleEl.textContent = title;
    this.titleEl.classList.remove('hidden');
    this.hintEl.classList.add('hidden');
    this.open(text, true, onDone);
  }

  /** 显示选择后的反馈，打完后等玩家点击再继续 */
  showFeedback(text: string, onDone: () => void): void {
    this.titleEl.classList.add('hidden');
    this.hintEl.classList.add('hidden');
    this.open(text, false, onDone);
  }

  hide(): void {
    this.stopTyping();
    this.visible = false;
    this.onDone = null;
    this.setSpeaker(null, '');
    this.root.classList.add('hidden');
    this.textEl.textContent = '';
  }

  /**
   * 设置说话人头像。name 为空时隐藏头像；
   * 室友与主角同性别，头像底色按玩家性别切换。
   */
  setSpeaker(name: string | null, gender: string, portraitUrl?: string | null): void {
    this.portraitImg.classList.add('hidden');
    this.portraitImg.removeAttribute('src');
    this.avatarText.textContent = '';
    if (name) {
      if (portraitUrl) {
        this.portraitImg.src = portraitUrl;
        this.portraitImg.classList.remove('hidden');
        this.avatarEl.classList.add('dialog-avatar--portrait');
      } else {
        this.avatarText.textContent = name.slice(-1);
        this.avatarEl.classList.remove('dialog-avatar--portrait');
      }
      this.avatarEl.classList.add('dialog-avatar--on');
      this.avatarEl.classList.toggle('dialog-avatar--female', gender === 'female');
    } else {
      this.avatarEl.classList.remove('dialog-avatar--on', 'dialog-avatar--female', 'dialog-avatar--portrait');
    }
  }

  private open(text: string, autoAdvance: boolean, onDone: () => void): void {
    this.visible = true;
    this.autoAdvance = autoAdvance;
    this.onDone = onDone;
    this.root.classList.remove('hidden');
    this.startTyping(text);
  }

  private startTyping(text: string): void {
    this.stopTyping();
    this.fullText = text;
    this.shown = 0;
    this.typing = true;
    this.textEl.textContent = '';

    if (this.fullText.length === 0) {
      this.finishTyping();
      return;
    }

    this.timer = window.setInterval(() => {
      this.shown += 1;
      if (this.shown % 2 === 0) audio.playSfx('type');
      this.textEl.textContent = this.fullText.slice(0, this.shown);
      if (this.shown >= this.fullText.length) {
        this.finishTyping();
      }
    }, this.typeIntervalMs);
  }

  private finishTyping(): void {
    this.stopTyping();
    this.typing = false;
    this.textEl.textContent = this.fullText;

    if (this.autoAdvance) {
      const done = this.onDone;
      this.onDone = null;
      done?.();
    } else {
      this.hintEl.classList.remove('hidden');
    }
  }

  private stopTyping(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private advance(): void {
    if (!this.visible) return;

    if (this.typing) {
      this.finishTyping();
      return;
    }
    audio.playSfx('page_flip');

    if (!this.autoAdvance && this.onDone) {
      const done = this.onDone;
      this.onDone = null;
      this.hintEl.classList.add('hidden');
      done();
    }
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    const isAdvanceKey = event.code === 'Space' || event.key === ' ' || event.code === 'KeyD' || event.key === 'd' || event.key === 'D';
    if (!isAdvanceKey) return;
    event.preventDefault();
    // 打字中第一次 D / 空格只显示全文，不直接跳过反馈。
    if (this.typing) this.finishTyping();
    else this.advance();
  };
}
