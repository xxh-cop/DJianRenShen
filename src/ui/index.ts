import { bus, BUS } from '../bus';
import { crushGenderOf, portraitPath, selectedCrushCharacterId, speakerToCharacter } from '../core/characters';
import { visibleItems } from '../core/checklist';
import { pickQuiz } from '../core/quiz';
import { resolveLocalized } from '../core/text';
import { textResolve, type ResolveContext } from '../core/textResolve';
import type { Change, GameState, LocalizedText } from '../core/types';
import { quizDef } from '../game/loadStory';
import { Choices } from './Choices';
import { Dialog } from './Dialog';
import { HrSix } from './HrSix';
import { Hud } from './Hud';
import { Interview } from './Interview';
import { NarrativeFrame } from './NarrativeFrame';
import { Quiz } from './Quiz';
import type { Report as ReportInstance } from './Report';
import { Screens } from './Screens';
import { Toast } from './Toast';
import { ViewCaption } from './ViewCaption';
import { YearTicket } from './YearTicket';
import { GameMenu } from './GameMenu';

const LABELS: Record<string, string> = {
  study: '学业',
  skill: '能力',
  exp: '经历',
  social: '人脉',
  mood: '心态',
  money: '金钱',
};

/** 选项没写反馈时，用变化列表拼一句话 */
function summarize(changes: Change[]): string {
  const parts: string[] = [];
  for (const change of changes) {
    if (typeof change.delta !== 'number' || change.delta === 0) continue;
    const label = LABELS[change.key];
    if (!label) continue;
    const sign = change.delta > 0 ? '+' : '−';
    parts.push(`${label} ${sign}${Math.abs(change.delta)}`);
  }
  return parts.length > 0 ? parts.join('，') : '时间继续向前。';
}

/** 挂载界面层并接好 bus 流程 */
export function mountUi(root: HTMLElement): void {
  let gameMenu: GameMenu | null = null;
  const hud = new Hud(root, () => gameMenu?.open());
  const toast = new Toast(root, hud);
  const uiToast = document.createElement('div');
  uiToast.className = 'ui-toast';
  root.appendChild(uiToast);
  let uiToastTimer: number | undefined;
  bus.on('ui:toast', (payload) => {
    if (uiToastTimer !== undefined) window.clearTimeout(uiToastTimer);
    if (payload.text.trim() === '') {
      uiToast.classList.remove('show');
      uiToast.textContent = '';
      uiToastTimer = undefined;
      return;
    }
    uiToast.textContent = payload.text;
    uiToast.classList.add('show');
    uiToastTimer = window.setTimeout(() => {
      uiToast.classList.remove('show');
      uiToastTimer = undefined;
    }, payload.duration ?? 1600);
  });
  const yearTicket = new YearTicket(root);
  bus.on(BUS.YEAR_TICKET, (payload) => {
    if (payload) yearTicket.show(payload.yearLabel, payload.nextLabel, payload.stubs, payload.view);
    else yearTicket.hide();
  });
  const viewCaption = new ViewCaption(root);
  bus.on(BUS.UI_VIEW, (payload) => {
    viewCaption.show(payload);
    hud.setViewMode(payload !== null);
  });
  const dialog = new Dialog(root);
  const choices = new Choices(root);
  const narrative = new NarrativeFrame(root, (text) => textOf(text));
  gameMenu = new GameMenu(root, () => hud.visible && !narrative.visible);
  const screens = new Screens(root);
  // T17：结局报告（含分享卡/html2canvas）按需动态加载，减小首屏主包
  let report: ReportInstance | null = null;
  let reportPromise: Promise<ReportInstance> | null = null;
  const ensureReport = (): Promise<ReportInstance> => {
    if (!reportPromise) {
      reportPromise = import('./Report').then(({ Report }) => {
        report = new Report(root);
        return report;
      });
    }
    return reportPromise;
  };
  const hr = new HrSix(root);
  const quiz = new Quiz(root);
  let interviewEventId = '';
  const interview = new Interview(root, {
    onAnswer: (answer) => bus.emit(BUS.INTERVIEW_ANSWER, answer),
    onBreathe: (payload) => bus.emit(BUS.INTERVIEW_BREATHE, payload),
    onDone: () => bus.emit(BUS.INTERVIEW_DONE, { eventId: interviewEventId }),
  });

  bus.on(BUS.UI_SCREEN, (payload) => {
    const { screen } = payload;
    hud.setVisible(screen === 'game');
    if (screen !== 'ending') report?.hide();
    if (screen !== 'game') {
      // preview 与 title / setup 一样只显示自身画布，不保留游戏 HUD。
      dialog.hide();
      choices.hide();
      narrative.hide();
      hr.hide();
      interview.hide();
    }
    if (screen === 'title') screens.showTitle(Boolean(payload.hasQuickSave));
    else if (screen === 'setup') {
      screens.showSetup(payload.gameMode);
      // N41：setup 页面就能判定 gameMode，提前让 HUD 隐藏金钱栏
      hud.setQuickMode(payload.gameMode === 'quick');
    }
    else screens.hideAll();
  });

  bus.on(BUS.GAME_ENDED, (payload) => {
    hud.setVisible(false);
    dialog.hide();
    choices.hide();
    narrative.hide();
    hr.hide();
    interview.hide();
    screens.hideAll();
    void ensureReport().then((instance) => instance.show(payload));
  });

  let state: GameState | null = null;
  let lastChanges: Change[] = [];
  /** 当前正在展示的事件 id，用于确定 {crush} 对应 A 线还是 B 线候选人。 */
  let activeEventId = '';

  const buildCtx = (): ResolveContext => {
    const crushId = selectedCrushCharacterId(state?.flags ?? []);
    const variant = activeEventId.startsWith('crushB') || crushId === 'crush_b' ? 'b' : 'a'; // c 线暂时 fallback 到 a
    return {
      playerGender: state?.gender,
      playerName: state?.name,
      crushGender: crushGenderOf(state),
      crushVariant: variant,
    };
  };

  const resolve = (text: string, ctx?: ResolveContext): string => textResolve(text, ctx ?? buildCtx());

  const textOf = (value: LocalizedText): string => {
    if (typeof value === 'string') return resolve(value);
    if (Array.isArray(value)) return resolve(value.join('\n\n'));
    if (state) return resolve(resolveLocalized(value, state));
    const pick: string | string[] | undefined = (value as Record<string, string | string[]>).default ?? Object.values(value)[0];
    return resolve(Array.isArray(pick) ? pick.join('\n\n') : (pick ?? ''));
  };

  bus.on(BUS.STATE_CHANGED, (payload) => {
    state = payload.state;
    lastChanges = payload.changes;
    hud.update(payload.state);
    toast.titles(payload.state.titles ?? []);
    if (payload.changes.length > 0) {
      toast.show(payload.changes);
    }
  });

  bus.on(BUS.SCENE_START, (payload) => {
    hud.setTerm(payload.year, payload.term, payload.name);
  });

  bus.on(BUS.MINIGAME_START, () => {
    dialog.hide();
    choices.hide();
    narrative.hide();
    hud.setVisible(false);
  });

  bus.on(BUS.MINIGAME_END, () => {
    hud.setVisible(true);
  });

  bus.on(BUS.HR_START, (payload) => {
    dialog.hide();
    choices.hide();
    hud.setVisible(false);
    hr.show(payload, (decisions) => {
      bus.emit(BUS.HR_DONE, { eventId: payload.eventId, decisions });
    });
  });

  bus.on(BUS.HR_HIDE, () => {
    hr.hide();
    hud.setVisible(true);
  });

  bus.on(BUS.INTERVIEW_START, (payload) => {
    interviewEventId = payload.eventId;
    dialog.hide();
    choices.hide();
    hud.setVisible(false);
    interview.showRound(payload);
  });

  bus.on(BUS.INTERVIEW_RESULT, (payload) => {
    interviewEventId = payload.eventId;
    interview.showResult(payload.outcome);
  });

  bus.on(BUS.INTERVIEW_HIDE, () => {
    interview.hide();
    hud.setVisible(true);
  });

  bus.on(BUS.QUIZ_PRE_TEST, (payload) => {
    dialog.hide();
    choices.hide();
    narrative.hide();
    hud.setVisible(false);
    const picked = pickQuiz(quizDef, payload.quizSeed, 3, true);
    quiz.show(picked, {
      mode: 'pre',
      skippable: true,
      intro: '程远帮你拖起一个箱子：「你也是江大的吧？考你三个问题，答错了不丢人。答案你会在路上看到。」',
      onDone: (record) => {
        bus.emit(BUS.QUIZ_PRE_TEST_DONE, { record });
        hud.setVisible(true);
      },
    });
  });

  bus.on(BUS.QUIZ_POST_TEST, () => {
    // 复测由 Report.ts 直接 Quiz.show 内部流程驱动，这里保留占位
  });

  bus.on(BUS.EVENT_START, (payload) => {
    const event = payload.event;
    activeEventId = event.id;
    dialog.setGameMode('quick');
    choices.hide();
    narrative.hide();
    const speakerId = speakerToCharacter(event.speaker, state ?? null);
    const portraitGender = speakerId?.startsWith('crush_')
      // T4：心动对象性别只取开局 crushPref，不再 fallback 到主角性别
      ? (crushGenderOf(state) ?? 'female')
      : state?.gender ?? '';
    const portraitUrl = speakerId && state
      ? portraitPath(speakerId, portraitGender, event.mood ?? 'calm', state.year)
      : null;
    dialog.setSpeaker(event.speaker ?? null, state?.gender ?? '', portraitUrl);

    // 判定某个选项是否为关键选项：effect 带 title / path / flag 的视为关键
    const isKeyOption = (option: typeof event.options[number]): boolean => {
      const e = option.effect;
      if (!e) return false;
      if (e.title) return true;
      if (e.path != null && e.path.length > 0) return true;
      if (e.flag && e.flag.length > 0) return true;
      return false;
    };

    const newGamePlus = state?.newGamePlus === true;

    const choiceItems = event.options.map((option) => ({
      id: option.id,
      // crush_style 的两个选项就是"选谁"：分别按选项自身的性别解析候选人名字
      text:
        event.id === 'crush_style' && (option.id === 'female' || option.id === 'male')
          ? resolve(option.text, { ...buildCtx(), crushGender: option.id })
          : resolve(option.text),
      dejaVu: newGamePlus && isKeyOption(option),
    }));
    const choiceOptions = { timeLimit: event.timeLimit, timeoutOptionId: event.timeoutOption };
    const pick = (optionId: string, skipFeedback = false, picks?: string[]) =>
      bus.emit(BUS.EVENT_CHOICE, {
        eventId: event.id,
        optionId,
        skipFeedback,
        ...(picks ? { picks } : {}),
      });

    if (event.frame) {
      dialog.hide();
      const checklistItems = event.checklist && state ? visibleItems(event, state) : undefined;
      narrative.show(event, choiceItems, pick, choiceOptions, checklistItems);
      return;
    }

    dialog.showEvent(textOf(event.title), textOf(event.text), () => {
      choices.show(choiceItems, pick, choiceOptions);
    });
  });

  bus.on(BUS.EVENT_FEEDBACK, (payload) => {
    activeEventId = payload.eventId;
    narrative.hide();
    if (payload.skipFeedback) {
      bus.emit(BUS.EVENT_END, { eventId: payload.eventId });
      return;
    }
    dialog.showFeedback(resolve(payload.text || summarize(lastChanges)), () => {
      dialog.hide();
      bus.emit(BUS.EVENT_END, { eventId: payload.eventId });
    });
  });
}
