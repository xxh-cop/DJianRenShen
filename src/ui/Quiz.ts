/**
 * T10 学长的考题 UI。
 *
 * 复用 Choices 组件做逐题单选；不当场公布答案。
 * skip 按钮在序章模式可见；复测模式不可 skip。
 *
 * 单一事实来源：
 *   Quiz 对象（打乱后的题序 + 选项序）由 core/quiz.pickQuiz 生成，
 *   UI 只存玩家选的 optionIds 数组，不改 Quiz 本身。
 *   ——经验 100027954：源状态 + 派生值 + 统一出口。
 */
import { Choices } from './Choices';
import type { Quiz as QuizData, QuizRecord, ShuffledQuestion } from '../core/quiz';

export interface QuizShowOptions {
  mode: 'pre' | 'post';
  /** 仅序章模式可跳过 */
  skippable?: boolean;
  /** 序章模式的开场引导文字（程远的话） */
  intro?: string;
  /** 序章跳过：整轮不答题；复测不支持 skip */
  onDone: (record: QuizRecord) => void;
  /** 复测模式：每题显示前测选择（可选） */
  preRecord?: QuizRecord | null;
}

export class Quiz {
  private readonly root: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly footerEl: HTMLDivElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly choices: Choices;

  private quiz: QuizData | null = null;
  private optionIds: (string | null)[] = [];
  private done: ((record: QuizRecord) => void) | null = null;
  private currentIndex = -1;
  private optionsOrder: number[] = [];
  private mode: 'pre' | 'post' = 'pre';
  private preRecord: QuizRecord | null = null;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'quiz-layer hidden';
    this.root.innerHTML = `
      <div class="quiz-backdrop"></div>
      <div class="quiz-panel">
        <div class="quiz-title"></div>
        <div class="quiz-body"></div>
        <div class="quiz-footer"></div>
        <button type="button" class="quiz-skip hidden">跳过（不计入复测）</button>
      </div>
    `;
    parent.appendChild(this.root);

    this.panel = this.root.querySelector<HTMLDivElement>('.quiz-panel')!;
    this.titleEl = this.root.querySelector<HTMLDivElement>('.quiz-title')!;
    this.body = this.root.querySelector<HTMLDivElement>('.quiz-body')!;
    this.footerEl = this.root.querySelector<HTMLDivElement>('.quiz-footer')!;
    this.skipBtn = this.root.querySelector<HTMLButtonElement>('.quiz-skip')!;
    this.skipBtn.addEventListener('click', () => this.skip());

    // Choices 复用在 panel 内部，不挂到 body；用 fixed 定位覆盖整个面板
    const choicesMount = document.createElement('div');
    choicesMount.className = 'quiz-choices-mount';
    this.panel.appendChild(choicesMount);
    this.choices = new Choices(choicesMount);
  }

  show(quiz: QuizData, opts: QuizShowOptions): void {
    this.hide();
    this.quiz = quiz;
    this.mode = opts.mode;
    this.preRecord = opts.preRecord ?? null;
    this.done = opts.onDone;
    this.currentIndex = -1;
    this.optionIds = new Array(quiz.questions.length).fill(null);
    this.optionsOrder = quiz.questions.map((_, i) => i);

    // 标题
    this.titleEl.textContent = opts.mode === 'pre'
      ? '学长的考题 · 序章'
      : '学长的考题 · 复测';

    // 开场引导（只序章有）
    if (opts.intro && opts.mode === 'pre') {
      this.body.innerHTML = `<p class="quiz-intro">${opts.intro}</p>
        <p class="quiz-disclaimer">${quiz.disclaimer}</p>
        <button class="quiz-start-btn">开始答题</button>`;
      this.body.querySelector('.quiz-start-btn')?.addEventListener('click', () => this.next(), { once: true });
    } else if (opts.mode === 'post') {
      this.body.innerHTML = `<p class="quiz-intro">一年过去了。程远说：「答一遍，看看有没有比上次明白点什么。」</p>`;
      this.body.innerHTML += `<p class="quiz-disclaimer">${quiz.disclaimer}</p>`;
      this.body.innerHTML += `<button class="quiz-start-btn">开始复测</button>`;
      this.body.querySelector('.quiz-start-btn')?.addEventListener('click', () => this.next(), { once: true });
    } else {
      // pre 但没传 intro
      this.body.innerHTML = `<p class="quiz-disclaimer">${quiz.disclaimer}</p>
        <button class="quiz-start-btn">开始答题</button>`;
      this.body.querySelector('.quiz-start-btn')?.addEventListener('click', () => this.next(), { once: true });
    }

    // skip 按钮：只序章模式且允许时显示
    this.skipBtn.classList.toggle('hidden', !(opts.mode === 'pre' && opts.skippable));

    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.choices.hide();
    this.root.classList.add('hidden');
    this.quiz = null;
    this.done = null;
    this.currentIndex = -1;
    this.optionIds = [];
    this.body.innerHTML = '';
    this.titleEl.textContent = '';
    this.footerEl.textContent = '';
  }

  private skip(): void {
    if (this.mode !== 'pre') return;
    this.done?.({ optionIds: new Array(this.quiz?.questions.length ?? 3).fill(null), order: this.optionsOrder, skipped: true });
    this.hide();
  }

  private next(): void {
    if (!this.quiz) return;
    this.currentIndex += 1;
    if (this.currentIndex >= this.quiz.questions.length) {
      this.finish();
      return;
    }
    this.renderQuestion(this.quiz.questions[this.currentIndex]);
  }

  private renderQuestion(q: ShuffledQuestion): void {
    this.body.innerHTML = `<p class="quiz-progress">第 ${this.currentIndex + 1} / ${this.quiz!.questions.length} 题</p>
      <p class="quiz-prompt">${q.original.prompt}</p>`;
    if (q.original.disclaimer) {
      this.body.innerHTML += `<p class="quiz-disclaimer">${q.original.disclaimer}</p>`;
    }

    const items = q.options.map((opt) => ({
      id: opt.id,
      text: opt.text,
    }));

    // 复测模式：标出前测选了什么
    if (this.mode === 'post' && this.preRecord && this.preRecord.optionIds[this.currentIndex]) {
      const prevIdx = this.preRecord.optionIds[this.currentIndex];
      if (prevIdx) {
        const hint = items.find((it) => it.id === prevIdx);
        if (hint) {
          this.footerEl.innerHTML = `<p class="quiz-prev-hint">你序章时选了：「${hint.text}」（当时的顺序已打乱，按你的选项 id 标记）</p>`;
        }
      }
    } else {
      this.footerEl.innerHTML = '';
    }

    this.choices.show(items, (optId) => {
      this.optionIds[this.currentIndex] = optId;
      this.next();
    });
  }

  private finish(): void {
    const record: QuizRecord = { optionIds: this.optionIds, order: this.optionsOrder };
    this.done?.(record);
    this.hide();
  }
}
