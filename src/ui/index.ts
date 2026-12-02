import { bus, BUS } from '../bus';
import { resolveLocalized } from '../core/text';
import type { Change, GameState, LocalizedText } from '../core/types';
import { Choices } from './Choices';
import { Dialog } from './Dialog';
import { HrSix } from './HrSix';
import { Hud } from './Hud';
import { Interview } from './Interview';
import { Report } from './Report';
import { Screens } from './Screens';
import { Toast } from './Toast';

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
  const hud = new Hud(root);
  const toast = new Toast(root, hud);
  const dialog = new Dialog(root);
  const choices = new Choices(root);
  const screens = new Screens(root);
  const report = new Report(root);
  const hr = new HrSix(root);
  let interviewEventId = '';
  const interview = new Interview(root, {
    onAnswer: (answer) => bus.emit(BUS.INTERVIEW_ANSWER, answer),
    onDone: () => bus.emit(BUS.INTERVIEW_DONE, { eventId: interviewEventId }),
  });

  bus.on(BUS.UI_SCREEN, ({ screen, hasSave }) => {
    hud.setVisible(screen === 'game');
    if (screen !== 'ending') report.hide();
    if (screen !== 'game') {
      dialog.hide();
      choices.hide();
      hr.hide();
      interview.hide();
    }
    if (screen === 'title') screens.showTitle(Boolean(hasSave));
    else if (screen === 'setup') screens.showSetup();
    else screens.hideAll();
  });

  bus.on(BUS.GAME_ENDED, (payload) => {
    hud.setVisible(false);
    dialog.hide();
    choices.hide();
    hr.hide();
    interview.hide();
    screens.hideAll();
    report.show(payload);
  });

  let state: GameState | null = null;
  let lastChanges: Change[] = [];

  const crushName = (): string => {
    if (!state) return 'TA';
    if (state.flags.includes('crush_female')) return '小美';
    if (state.flags.includes('crush_male')) return '小帅';
    return 'TA';
  };

  const resolve = (text: string): string =>
    text.replace(/\{name\}/g, state?.name || '你').replace(/\{crush\}/g, crushName());

  const textOf = (value: LocalizedText): string => {
    if (typeof value === 'string') return resolve(value);
    if (state) return resolve(resolveLocalized(value, state));
    return resolve(value.default ?? Object.values(value)[0] ?? '');
  };

  bus.on(BUS.STATE_CHANGED, (payload) => {
    state = payload.state;
    lastChanges = payload.changes;
    hud.update(payload.state);
    if (payload.changes.length > 0) {
      toast.show(payload.changes);
    }
  });

  bus.on(BUS.SCENE_START, (payload) => {
    hud.setTerm(payload.year, payload.term);
  });

  bus.on(BUS.MINIGAME_START, () => {
    dialog.hide();
    choices.hide();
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

  bus.on(BUS.EVENT_START, (payload) => {
    const event = payload.event;
    choices.hide();
    dialog.setSpeaker(event.speaker ?? null, state?.gender ?? '');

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

    dialog.showEvent(textOf(event.title), textOf(event.text), () => {
      choices.show(
        event.options.map((option) => ({
          id: option.id,
          text: resolve(option.text),
          dejaVu: newGamePlus && isKeyOption(option),
        })),
        (optionId) => {
          bus.emit(BUS.EVENT_CHOICE, { eventId: event.id, optionId });
        },
        { timeLimit: event.timeLimit, timeoutOptionId: event.timeoutOption },
      );
    });
  });

  bus.on(BUS.EVENT_FEEDBACK, (payload) => {
    dialog.showFeedback(resolve(payload.text || summarize(lastChanges)), () => {
      dialog.hide();
      bus.emit(BUS.EVENT_END, { eventId: payload.eventId });
    });
  });
}
