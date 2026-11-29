export interface ChoiceItem {
  id: string;
  text: string;
}

/** 最多 3 个选项，支持鼠标、触摸和数字键 1～3 */
export class Choices {
  private readonly root: HTMLDivElement;
  private readonly items: ChoiceItem[] = [];
  private onPick: ((optionId: string) => void) | null = null;
  private visible = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'choices hidden';
    parent.appendChild(this.root);
  }

  show(items: ChoiceItem[], onPick: (optionId: string) => void): void {
    this.items.length = 0;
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
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        this.pick(item.id);
      });
      this.root.appendChild(button);
    });

    this.root.classList.remove('hidden');
    this.visible = true;
    window.addEventListener('keydown', this.handleKey);
  }

  hide(): void {
    this.visible = false;
    this.onPick = null;
    this.items.length = 0;
    this.root.classList.add('hidden');
    this.root.replaceChildren();
    window.removeEventListener('keydown', this.handleKey);
  }

  private pick(optionId: string): void {
    const done = this.onPick;
    this.hide();
    done?.(optionId);
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    const index = ['1', '2', '3', '4'].indexOf(event.key);
    if (index < 0 || index >= this.items.length) return;
    event.preventDefault();
    event.stopPropagation();
    this.pick(this.items[index].id);
  };
}
