const TYPE_INTERVAL_MS = 24;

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

  private timer: number | null = null;
  private fullText = '';
  private shown = 0;
  private typing = false;
  private visible = false;
  /** true：文字显示完自动进入下一步（事件正文）；false：等玩家点击（反馈） */
  private autoAdvance = false;
  private onDone: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'dialog hidden';

    this.avatarEl = document.createElement('div');
    this.avatarEl.className = 'dialog-avatar';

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
  setSpeaker(name: string | null, gender: string): void {
    if (name) {
      this.avatarEl.textContent = name.slice(-1);
      this.avatarEl.classList.add('dialog-avatar--on');
      this.avatarEl.classList.toggle('dialog-avatar--female', gender === 'female');
    } else {
      this.avatarEl.textContent = '';
      this.avatarEl.classList.remove('dialog-avatar--on', 'dialog-avatar--female');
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
      this.textEl.textContent = this.fullText.slice(0, this.shown);
      if (this.shown >= this.fullText.length) {
        this.finishTyping();
      }
    }, TYPE_INTERVAL_MS);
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

    if (!this.autoAdvance && this.onDone) {
      const done = this.onDone;
      this.onDone = null;
      this.hintEl.classList.add('hidden');
      done();
    }
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    if (event.code !== 'Space' && event.key !== ' ') return;
    event.preventDefault();
    this.advance();
  };
}
