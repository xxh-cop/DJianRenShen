import type { GameEvent, LocalizedText } from '../core/types';
import { Choices } from './Choices';
import type { ChoiceItem, ChoiceOptions } from './Choices';

/**
 * 叙事界面：群聊 / 来电 / 待办 / 校园墙。
 * 只负责呈现与收集选项，不修改 GameState；选择仍由 bus 交回 RoadScene。
 * 视觉是通用的「校园消息 / 公告」样式，不仿冒任何真实 App。
 */
type ChecklistItem = NonNullable<GameEvent['checklist']>['items'][number];

export class NarrativeFrame {
  private readonly root: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly skipButton: HTMLButtonElement;
  private readonly choices: Choices;
  private timer: number | null = null;
  private event: GameEvent | null = null;
  private onPick: ((optionId: string, skipFeedback?: boolean, picks?: string[]) => void) | null = null;
  private messages: Array<{ from: string; text: string }> = [];
  private shown = 0;
  private contextEl: HTMLParagraphElement | null = null;
  private callRevealed = false;
  private pendingCallOption = '';
  private choiceItems: ChoiceItem[] = [];
  private choiceOptions: ChoiceOptions = {};
  private messagesReady = false;
  private checklistItems: ChecklistItem[] = [];
  private pickMode = false;
  private pickLimit = 0;
  private selectedPicks: string[] = [];
  private pickConfirm: HTMLButtonElement | null = null;
  private pickKeyHandler: ((event: KeyboardEvent) => void) | null = null;
  private resolveText: (text: LocalizedText) => string;

  constructor(parent: HTMLElement, resolveText: (text: LocalizedText) => string) {
    this.resolveText = resolveText;
    this.root = document.createElement('div');
    this.root.className = 'narrative-frame hidden';
    this.panel = document.createElement('div');
    this.panel.className = 'narrative-panel';
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'narrative-title';
    this.body = document.createElement('div');
    this.body.className = 'narrative-body';
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'narrative-hint';
    this.hintEl.textContent = '点击显示全部消息';
    this.skipButton = document.createElement('button');
    this.skipButton.type = 'button';
    this.skipButton.className = 'narrative-skip hidden';
    this.skipButton.textContent = '跳过序章';
    this.skipButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.finishIntro(true);
    });
    this.panel.append(this.titleEl, this.body, this.hintEl, this.skipButton);
    this.root.append(this.panel);
    parent.appendChild(this.root);
    this.choices = new Choices(this.root);
    this.root.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('.choices, .narrative-skip')) return;
      if (this.event?.skippable && this.messagesReady) this.finishIntro();
      else this.revealAll();
    });
    window.addEventListener('keydown', this.handleIntroKey);
  }

  show(
    event: GameEvent,
    items: ChoiceItem[],
    onPick: (optionId: string, skipFeedback?: boolean, picks?: string[]) => void,
    options: ChoiceOptions = {},
    checklistItems?: ChecklistItem[],
  ): void {
    this.hide();
    this.event = event;
    this.onPick = onPick;
    this.callRevealed = false;
    this.pendingCallOption = '';
    this.checklistItems = checklistItems ?? event.checklist?.items ?? [];
    this.pickLimit = event.checklist?.pick ?? 0;
    this.pickMode = event.frame === 'checklist' && this.pickLimit > 0;
    this.selectedPicks = [];
    this.root.classList.remove('hidden');
    this.root.dataset.options = String(this.pickMode ? 0 : items.length);
    this.panel.dataset.frame = event.frame ?? 'groupchat';
    this.panel.classList.toggle('is-pick', this.pickMode);
    this.skipButton.classList.toggle('hidden', !event.skippable);
    this.hintEl.classList.toggle('hidden', event.frame !== 'groupchat');
    this.messagesReady = event.frame !== 'groupchat';
    if (event.frame !== 'wall') this.renderContext(event);

    if (event.frame === 'call') this.renderCall(event);
    else if (event.frame === 'checklist') this.renderChecklist(event);
    else if (event.frame === 'wall') this.renderWall(event);
    else this.renderGroupchat(event);

    this.choiceItems = items;
    this.choiceOptions = options;
    if (this.pickMode) {
      this.choices.hide();
      this.installPickKeys();
    } else if (event.frame !== 'groupchat' || this.messagesReady) this.showChoices();
    else this.choices.hide();
  }

  private showChoices(): void {
    this.choices.show(this.choiceItems, (id) => this.handleChoice(id), this.choiceOptions);
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  hide(): void {
    this.clearTimer();
    this.removePickKeys();
    this.root.classList.add('hidden');
    this.body.className = 'narrative-body';
    this.body.replaceChildren();
    this.titleEl.textContent = '';
    this.event = null;
    this.onPick = null;
    this.messages = [];
    this.shown = 0;
    this.contextEl = null;
    this.callRevealed = false;
    this.pendingCallOption = '';
    this.choiceItems = [];
    this.choiceOptions = {};
    this.messagesReady = false;
    this.checklistItems = [];
    this.pickMode = false;
    this.pickLimit = 0;
    this.selectedPicks = [];
    this.pickConfirm = null;
    this.panel.classList.remove('is-pick');
    this.skipButton.classList.add('hidden');
    this.choices.hide();
  }

  private renderContext(event: GameEvent): void {
    this.contextEl = document.createElement('p');
    this.contextEl.className = 'narrative-context';
    this.contextEl.textContent = this.resolveText(event.text);
    this.body.appendChild(this.contextEl);
  }

  private renderGroupchat(event: GameEvent): void {
    this.titleEl.textContent = '5 号楼 512 · 宿舍群';
    this.messages = event.chat ?? [];
    this.body.classList.add('narrative-body--chat');
    this.shown = 0;
    const showNext = () => {
      if (!this.event || this.shown >= this.messages.length) {
        this.clearTimer();
        this.hintEl.classList.add('hidden');
        this.messagesReady = true;
        this.body.scrollTop = this.body.scrollHeight;
        this.showChoices();
        return;
      }
      const message = this.messages[this.shown];
      const row = document.createElement('div');
      row.className = 'chat-line';
      const from = document.createElement('span');
      from.className = 'chat-from';
      from.textContent = this.senderName(message.from);
      const bubble = document.createElement('span');
      bubble.className = 'chat-bubble';
      bubble.textContent = this.resolveText(message.text);
      if (message.from === 'system' || message.from === 'narrator') {
        row.classList.add('chat-line--system');
        if (message.from === 'narrator') row.classList.add('chat-line--narrator');
      }
      row.append(from, bubble);
      this.body.appendChild(row);
      this.shown += 1;
      this.body.scrollTop = this.body.scrollHeight;
      this.timer = window.setTimeout(showNext, 520);
    };
    showNext();
  }

  private renderCall(event: GameEvent): void {
    const call = event.call;
    this.titleEl.textContent = '来电 · ' + (call?.caller ?? '家里');
    this.body.classList.add('narrative-body--call');
    const status = document.createElement('div');
    status.className = 'call-status';
    status.textContent = this.callRevealed ? (call?.summary ?? '通话中') : '来电中，尚未接听';
    if (this.callRevealed) {
      const lines = document.createElement('div');
      lines.className = 'call-lines';
      for (const text of call?.lines ?? [event.text]) {
        const line = document.createElement('p');
        line.textContent = this.resolveText(text);
        lines.appendChild(line);
      }
      this.body.append(status, lines);
    }
  }

  private handleChoice(optionId: string, skipFeedback = false): void {
    const connects = this.event?.frame === 'call' && ['answer', 'future', 'communicate'].includes(optionId);
    if (connects && !this.callRevealed) {
      this.callRevealed = true;
      this.pendingCallOption = optionId;
      this.renderCall(this.event!);
      this.body.scrollTop = this.body.scrollHeight;
      this.choices.show([{ id: '__continue', text: '继续' }], (id) => this.handleChoice(id));
      return;
    }
    const finalId = optionId === '__continue' ? this.pendingCallOption : optionId;
    const callback = this.onPick;
    this.hide();
    callback?.(finalId, skipFeedback);
  }

  private renderChecklist(event: GameEvent): void {
    const checklist = event.checklist;
    this.titleEl.textContent = checklist?.title ?? '最近要做的事';
    this.body.classList.add('narrative-body--checklist');
    if (this.pickMode) {
      this.renderPickChecklist();
      return;
    }
    const list = document.createElement('div');
    list.className = 'todo-list';
    for (const item of this.checklistItems) {
      const row = document.createElement('div');
      row.className = 'todo-item' + (item.done ? ' is-done' : '');
      const box = document.createElement('span');
      box.className = 'todo-box';
      box.textContent = item.done ? '✓' : '';
      const text = document.createElement('span');
      text.textContent = this.resolveText(item.text);
      row.append(box, text);
      list.appendChild(row);
    }
    const remaining = document.createElement('div');
    remaining.className = 'todo-remaining';
    remaining.textContent = checklist?.remaining ?? '还有几件没做完。';
    list.appendChild(remaining);
    this.body.appendChild(list);
  }

  private renderPickChecklist(): void {
    this.body.classList.add('narrative-body--pick');
    const list = document.createElement('div');
    list.className = 'todo-pick-list';
    for (const item of this.checklistItems) {
      if (item.done) {
        const row = document.createElement('div');
        row.className = 'todo-done-row';
        const text = document.createElement('span');
        text.className = 'todo-pick-text';
        text.textContent = this.resolveText(item.text);
        row.appendChild(text);
        if (item.note) {
          const note = document.createElement('span');
          note.className = 'todo-pick-note';
          note.textContent = this.resolveText(item.note);
          row.appendChild(note);
        }
        list.appendChild(row);
        continue;
      }
      if (!item.id) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'todo-pick-item';
      button.dataset.pickId = item.id;
      const box = document.createElement('span');
      box.className = 'todo-pick-box';
      const text = document.createElement('span');
      text.className = 'todo-pick-text';
      text.textContent = this.resolveText(item.text);
      button.append(box, text);
      if (item.note) {
        const note = document.createElement('span');
        note.className = 'todo-pick-note';
        note.textContent = this.resolveText(item.note);
        button.appendChild(note);
      }
      button.addEventListener('click', () => this.togglePick(item.id!));
      list.appendChild(button);
    }
    this.body.appendChild(list);

    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'todo-confirm';
    confirm.addEventListener('click', () => {
      if (this.selectedPicks.length >= this.pickLimit) this.confirmPick();
    });
    this.pickConfirm = confirm;
    this.body.appendChild(confirm);
    this.updatePickUi();
  }

  private togglePick(id: string): void {
    if (!this.pickMode) return;
    const index = this.selectedPicks.indexOf(id);
    if (index >= 0) {
      this.selectedPicks.splice(index, 1);
    } else {
      if (this.selectedPicks.length >= this.pickLimit) this.selectedPicks.shift();
      this.selectedPicks.push(id);
    }
    this.updatePickUi();
  }

  private updatePickUi(): void {
    const remaining = this.pickLimit - this.selectedPicks.length;
    this.body.querySelectorAll<HTMLButtonElement>('.todo-pick-item').forEach((button) => {
      const id = button.dataset.pickId ?? '';
      const selected = this.selectedPicks.includes(id);
      button.classList.toggle('is-selected', selected);
      const box = button.querySelector('.todo-pick-box');
      if (box) box.textContent = selected ? '✓' : '';
    });
    if (this.pickConfirm) {
      this.pickConfirm.disabled = remaining > 0;
      this.pickConfirm.textContent = remaining > 0
        ? `还能选 ${remaining} 件`
        : `就这 ${this.pickLimit} 件，走进考场`;
    }
  }

  private confirmPick(): void {
    if (!this.pickMode || this.selectedPicks.length < this.pickLimit) return;
    const optionId = this.choiceItems[0]?.id ?? this.event?.options[0]?.id;
    if (!optionId) return;
    const picks = [...this.selectedPicks];
    const callback = this.onPick;
    this.hide();
    callback?.(optionId, false, picks);
  }

  private installPickKeys(): void {
    this.removePickKeys();
    this.pickKeyHandler = (event: KeyboardEvent) => {
      if (!this.pickMode || event.repeat) return;
      if (event.key === '1' || event.key === '2' || event.key === '3') {
        const index = Number(event.key) - 1;
        const item = this.checklistItems.filter((entry) => Boolean(entry.id) && !entry.done)[index];
        if (!item?.id) return;
        event.preventDefault();
        this.togglePick(item.id);
        return;
      }
      if (event.key === 'Enter') {
        if (this.selectedPicks.length >= this.pickLimit) {
          event.preventDefault();
          this.confirmPick();
        }
      }
    };
    window.addEventListener('keydown', this.pickKeyHandler);
  }

  private removePickKeys(): void {
    if (!this.pickKeyHandler) return;
    window.removeEventListener('keydown', this.pickKeyHandler);
    this.pickKeyHandler = null;
  }

  private renderWall(event: GameEvent): void {
    const wall = event.wall;
    this.titleEl.textContent = '校园墙 · 匿名帖';
    this.body.classList.add('narrative-body--wall');
    const tag = document.createElement('div');
    tag.className = 'wall-tag';
    tag.textContent = wall?.tag ?? '校园见闻';
    const title = document.createElement('div');
    title.className = 'wall-title';
    title.textContent = this.resolveText(wall?.title ?? event.title as string);
    const author = document.createElement('div');
    author.className = 'wall-author';
    author.textContent = wall?.author ?? '匿名同学';
    this.body.append(tag, title, author);
    for (const post of wall?.posts ?? [event.text]) {
      const text = document.createElement('p');
      text.className = 'wall-post';
      text.textContent = this.resolveText(typeof post === 'string' ? post : '');
      this.body.appendChild(text);
    }
  }

  private revealAll(): void {
    if (!this.event || this.event.frame !== 'groupchat') return;
    if (this.shown >= this.messages.length) return;
    this.clearTimer();
    while (this.shown < this.messages.length) {
      const message = this.messages[this.shown];
      const row = document.createElement('div');
      row.className = 'chat-line';
      const from = document.createElement('span');
      from.className = 'chat-from';
      from.textContent = this.senderName(message.from);
      const bubble = document.createElement('span');
      bubble.className = 'chat-bubble';
      bubble.textContent = this.resolveText(message.text);
      if (message.from === 'system' || message.from === 'narrator') {
        row.classList.add('chat-line--system');
        if (message.from === 'narrator') row.classList.add('chat-line--narrator');
      }
      row.append(from, bubble);
      this.body.appendChild(row);
      this.shown += 1;
    }
    this.hintEl.classList.add('hidden');
    this.messagesReady = true;
    this.body.scrollTop = this.body.scrollHeight;
    this.showChoices();
  }

  /** 序章跳过：沿用第一个选项，确保 intro_seen 等既有效果仍由 core 执行。 */
  private finishIntro(force = false): void {
    if (!this.event?.skippable) return;
    if (!this.messagesReady && !force) {
      this.revealAll();
      return;
    }
    const optionId = this.choiceItems[0]?.id;
    if (optionId) this.handleChoice(optionId, force);
  }

  private readonly handleIntroKey = (event: KeyboardEvent): void => {
    if (!this.event?.skippable) return;
    if (event.code !== 'Space' && event.key !== ' ' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.finishIntro();
  };

  private senderName(id: string): string {
    if (id === 'chen') return '老陈';
    if (id === 'lin') return '小林';
    if (id === 'juan') return '阿卷';
    if (id === 'parents') return '家里';
    if (id === 'system') return '站台广播';
    if (id === 'narrator') return '';
    return id || '室友';
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
