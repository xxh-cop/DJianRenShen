import { audio } from '../game/Audio';
import { MODE_CONFIG } from '../core/mode';
import type { GameMode } from '../core/mode';
import { InputGate } from '../core/inputGate';

/**
 * 底部对话框：逐字显示。
 * 点击 / 空格：打字中则立即显示全文；显示完且是反馈模式时继续。
 * C6-3：两拍正文（最多 2 段）——第一段打完后点击 / 空格进入第二段，第二段打完再进入事件选项。
 *
 * T3：所有 D / Space 确认必须是玩家主动的新按键——用 InputGate 闸门：
 *   - event.repeat=true 不算
 *   - 激活瞬间已按住的键必须先松开再按
 *   - 距激活 < 150ms 不算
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
  private paragraphs: string[] = [];       // C6-3：分段正文
  private paraIndex = 0;                    // 当前第几段
  private fullText = '';                    // 当前正在打的那一段
  private shown = 0;
  private typing = false;
  private visible = false;
  /** true：最后一段打完自动进入下一步（事件正文）；false：等玩家点击（反馈） */
  private autoAdvance = false;
  private onDone: (() => void) | null = null;
  private typeIntervalMs = MODE_CONFIG.quick.typeIntervalMs;

  // T3：InputGate 闸门 + 当前按下的键跟踪
  private readonly gate = new InputGate();
  private readonly heldCodes = new Set<string>();
  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.heldCodes.delete(e.code);
    this.gate.markReleased(e.code);
  };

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
    window.addEventListener('keyup', this.onKeyUp);
  }

  setGameMode(mode: GameMode): void {
    this.typeIntervalMs = MODE_CONFIG[mode].typeIntervalMs;
  }

  /** C6-3：两拍正文入口（字符串或数组都行）。第二段打完自动进入下一步。 */
  showEvent(title: string, text: string | string[], onDone: () => void): void {
    this.titleEl.textContent = title;
    this.titleEl.classList.remove('hidden');
    this.hintEl.classList.add('hidden');
    const paras = Array.isArray(text) ? text.filter(Boolean) : (text ? [text] : []);
    this.openParas(paras, true, onDone);
  }

  /** 显示选择后的反馈，打完后等玩家点击再继续（反馈本身只一段） */
  showFeedback(text: string, onDone: () => void): void {
    this.titleEl.classList.add('hidden');
    this.hintEl.classList.add('hidden');
    this.openParas([text], false, onDone);
  }

  hide(): void {
    this.stopTyping();
    this.visible = false;
    this.onDone = null;
    this.paragraphs = [];
    this.paraIndex = 0;
    this.setSpeaker(null, '');
    this.root.classList.add('hidden');
    this.textEl.textContent = '';
    // T3：关闭闸门
    this.gate.close();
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

  /** C6-3：分段打开 */
  private openParas(paras: string[], autoAdvance: boolean, onDone: () => void): void {
    this.visible = true;
    this.autoAdvance = autoAdvance;
    this.onDone = onDone;
    this.paragraphs = paras;
    this.paraIndex = 0;
    this.root.classList.remove('hidden');
    // T3：打开闸门——快照激活瞬间已按住的键（防止按住 D 走进事件后自动跳过）
    this.gate.open(performance.now(), this.heldCodes);
    this.startTypingCurrent();
  }

  private startTypingCurrent(): void {
    this.stopTyping();
    this.textEl.textContent = '';
    if (this.paraIndex >= this.paragraphs.length) { this.finishAll(); return; }
    this.fullText = this.paragraphs[this.paraIndex] ?? '';
    this.shown = 0;
    this.typing = true;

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

    // C6-3：还有下一段 —— 等玩家点击 / 空格 进入下一段
    if (this.paraIndex + 1 < this.paragraphs.length) {
      this.hintEl.classList.remove('hidden');
      return;
    }

    this.finishAll();
  }

  /** 最后一段结束：autoAdvance=true 自动进入事件；false 等玩家点击 */
  private finishAll(): void {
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

    // C6-3：有下一段 → 进入下一段
    if (this.paraIndex + 1 < this.paragraphs.length) {
      this.paraIndex += 1;
      this.hintEl.classList.add('hidden');
      this.startTypingCurrent();
      return;
    }

    // 最后一段完成
    if (!this.autoAdvance && this.onDone) {
      const done = this.onDone;
      this.onDone = null;
      this.hintEl.classList.add('hidden');
      done();
    }
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    // T3：跟踪当前按下的键（让 gate.open() 能快照）
    this.heldCodes.add(event.code);
    const isAdvanceKey = event.code === 'Space' || event.key === ' ' || event.code === 'KeyD' || event.key === 'd' || event.key === 'D';
    if (!isAdvanceKey) return;
    event.preventDefault();
    // T3 InputGate：repeat=true 不算；激活时已按住的键必须先松开；距激活 <150ms 不算
    if (!this.gate.consume('dialog-advance', performance.now(), event.code, !!event.repeat)) return;
    // 打字中第一次 D / 空格只显示全文，不直接跳过反馈。
    if (this.typing) this.finishTyping();
    else this.advance();
  };
}
