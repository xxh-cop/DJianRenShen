import type { TicketStub } from '../core/ticket';
import { audio } from '../game/Audio';

/** 学年末检票：HTML 画的车票，盖在画布过场之上，不拦截点击。 */
export class YearTicket {
  private readonly root: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly countsEl: HTMLDivElement;
  private readonly stubsEl: HTMLDivElement;
  private readonly sentenceEl: HTMLDivElement;
  private readonly nextEl: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'year-ticket hidden';

    const card = document.createElement('div');
    card.className = 'year-ticket-card';

    const head = document.createElement('div');
    head.className = 'year-ticket-head';
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'year-ticket-title';
    this.countsEl = document.createElement('div');
    this.countsEl.className = 'year-ticket-counts';
    head.append(this.titleEl, this.countsEl);

    this.stubsEl = document.createElement('div');
    this.stubsEl.className = 'year-ticket-stubs';

    this.sentenceEl = document.createElement('div');
    this.sentenceEl.className = 'year-ticket-sentence';

    card.append(head, this.stubsEl, this.sentenceEl);

    this.nextEl = document.createElement('div');
    this.nextEl.className = 'year-ticket-next';

    this.root.append(card, this.nextEl);
    parent.appendChild(this.root);
  }

  show(
    yearLabel: string,
    nextLabel: string,
    stubs: TicketStub[],
    view?: { short: string; color: string; seen: boolean },
  ): void {
    this.titleEl.textContent = `${yearLabel} · 检票`;

    const caught = stubs.filter((stub) => stub.status === 'caught').length;
    const missed = stubs.filter((stub) => stub.status === 'missed');
    const locked = stubs.filter((stub) => stub.status === 'locked');
    this.countsEl.textContent = `停下来 ${caught} 次 · 走过去 ${missed.length} 次`;

    this.stubsEl.replaceChildren();
    stubs.forEach((stub, index) => {
      const column = document.createElement('div');
      column.className = 'year-ticket-stub';

      const mark = document.createElement('div');
      mark.className = `year-ticket-mark ${stub.status}`;
      mark.style.animationDelay = `${300 + 160 * index}ms`;
      column.appendChild(mark);

      const name = document.createElement('div');
      name.className = 'year-ticket-name';
      name.textContent = stub.opportunity.name;
      column.appendChild(name);

      if (stub.status !== 'caught' && stub.opportunity.month) {
        const month = document.createElement('div');
        month.className = 'year-ticket-month';
        month.textContent = `现实里 ${stub.opportunity.month}`;
        column.appendChild(month);
      }

      this.stubsEl.appendChild(column);
    });

    if (view) {
      const stamp = document.createElement('div');
      stamp.className = `year-ticket-stamp ${view.seen ? 'seen' : 'unseen'}`;
      stamp.textContent = view.short;
      if (view.seen) {
        stamp.style.background = view.color;
        stamp.style.color = '#fff6e0';
      }
      this.stubsEl.appendChild(stamp);
    }

    if (stubs.every((stub) => stub.status === 'caught')) {
      this.sentenceEl.textContent = '这一年，你都停下来了。';
    } else if (missed.length > 0) {
      const picked = missed.find((stub) => Boolean(stub.opportunity.month)) ?? missed[0]!;
      this.sentenceEl.textContent = picked.opportunity.missedLater ?? '';
    } else {
      const picked = locked.find((stub) => Boolean(stub.opportunity.lockedText)) ?? locked[0];
      this.sentenceEl.textContent = picked?.opportunity.lockedText ?? '';
    }

    this.nextEl.textContent = `${nextLabel}　新学期开始`;
    this.root.classList.remove('hidden');
    audio.playSfx('page_flip');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}
