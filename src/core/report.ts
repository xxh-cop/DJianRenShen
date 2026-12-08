/**
 * 结局报告：把状态、结局、室友结果与送别人物整理成一份可直接渲染的数据。
 * 建议卡、称号、试玩码的选择逻辑都在 core，报告界面只负责显示。
 */
import { resolveAdvice } from './advice';
import type { AdviceCard } from './advice';
import { decodePlayCode, encodePlayCode } from './playcode';
import type { PlayCodeContext } from './playcode';
import { resolveLocalized } from './text';
import { mainTitle, resolveTitles } from './titles';
import type { TitleDef, TitleResult } from './titles';
import type { EndingDef } from './endings';
import type { GameEvent, GameState, LocalizedText, RoommateResult } from './types';
import type { FarewellCastResult } from './farewell';

export interface ReportData {
  threeYears: Record<string, string>;
  shareQuotes: Record<string, string>;
  smallTasks: string[];
}

export interface ReportReplay {
  eventId: string;
  /** 当时的选择场景，例如「大二结束时选的方向」 */
  replay: string;
  /** 实际选择 */
  choice: string;
  /** 如果当时没这么做 */
  ifNot: string;
}

export interface AfterstoryItem {
  name: string;
  role: string;
  text: string;
}

export interface ShareReport {
  title: string;
  endingName: string;
  majorName: string;
  quote: string;
  seed: number;
  attrs: GameState['attrs'];
  money: number;
}

export interface ReportModel {
  ending: EndingDef;
  majorName: string;
  threeYears: string;
  afterstory: AfterstoryItem[];
  replays: ReportReplay[];
  advice: AdviceCard[];
  smallTasks: string[];
  titles: TitleResult[];
  mainTitle: string;
  share: ShareReport;
  playCode: string;
  durationSeconds: number;
  /** 快速报告只保留去向 / 三建议卡 / 分享卡 */
  quick: boolean;
}

export interface BuildReportInput {
  state: GameState;
  ending: EndingDef;
  endings: EndingDef[];
  events: GameEvent[];
  majorNames: Record<string, string>;
  titles: TitleDef[];
  adviceCards: AdviceCard[];
  reportData: ReportData;
  roommates: RoommateResult[];
  farewell: FarewellCastResult[];
  /** 心动线后日谈；为空时使用单身后日谈 */
  crushAfterstory: AfterstoryItem | null;
  singleAfterstory: string;
  durationSeconds: number;
  quick?: boolean;
}

function textOf(value: LocalizedText | undefined, state: GameState): string {
  if (!value) return '';
  return resolveLocalized(value, state);
}

/** 从带 key 的历史里均匀挑 5 个关键时刻 */
function pickReplays(state: GameState, events: GameEvent[], limit = 5): ReportReplay[] {
  const byId = new Map(events.map((event) => [event.id, event]));
  const moments: ReportReplay[] = [];

  for (const entry of state.history) {
    if (!entry.event) continue;
    const event = byId.get(entry.event);
    if (!event?.key) continue;
    const option = event.options.find((item) => item.id === entry.choice);
    moments.push({
      eventId: event.id,
      replay: event.key.replay,
      choice: option ? textOf(option.text, state) : entry.choice ?? '',
      ifNot: event.key.ifNot ?? '',
    });
  }

  if (moments.length <= limit) return moments;
  const picked: ReportReplay[] = [];
  const used = new Set<number>();
  for (let i = 0; i < limit; i++) {
    const index = Math.round((i * (moments.length - 1)) / (limit - 1));
    if (!used.has(index)) {
      used.add(index);
      picked.push(moments[index]);
    }
  }
  for (let i = 0; picked.length < limit && i < moments.length; i++) {
    if (!used.has(i)) {
      used.add(i);
      picked.push(moments[i]);
    }
  }
  return picked;
}

/** 用种子确定性地挑三件小事（按步长错开，不同局不一样） */
function pickSmallTasks(tasks: string[], seed: number, count = 3): string[] {
  if (tasks.length === 0) return [];
  const start = seed % tasks.length;
  const step = 3;
  const picked: string[] = [];
  for (let i = 0; i < count && i < tasks.length; i++) {
    picked.push(tasks[(start + i * step) % tasks.length]);
  }
  return picked;
}

function buildAfterstory(
  roommates: RoommateResult[],
  farewell: FarewellCastResult[],
  crushAfterstory: AfterstoryItem | null,
  singleAfterstory: string,
): AfterstoryItem[] {
  const items: AfterstoryItem[] = [];
  for (const roommate of roommates) {
    items.push({ name: roommate.name, role: '室友', text: roommate.outcome.text });
  }
  for (const cast of farewell) {
    if (cast.id === 'juan' || cast.id === 'chen' || cast.id === 'lin' || cast.id === 'crush') continue;
    if (!cast.afterstory) continue;
    items.push({ name: cast.name, role: cast.role, text: cast.afterstory });
  }
  if (crushAfterstory) {
    items.push(crushAfterstory);
  } else {
    items.push({ name: '写给自己', role: '后日谈', text: singleAfterstory });
  }
  return items;
}

/** 报告关闭、阅读时间结算后，用最终总秒数重编码同一个 DK1 试玩码。 */
export function reportPlayCodeForDuration(input: BuildReportInput, durationSeconds: number): string {
  const { state } = input;
  const replays = pickReplays(state, input.events);
  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));
  return encodePlayCode(
    {
      major: state.major,
      endingId: input.ending.id,
      titleId: mainTitle(resolveTitles(state, input.titles))?.id ?? '',
      durationSeconds,
      choices: replays.map((item) => ({
        eventId: item.eventId,
        choiceId: state.history.find((entry) => entry.event === item.eventId)?.choice ?? '',
      })),
    },
    {
      endingIds: input.endings.map((item) => item.id),
      titleIds: input.titles.map((item) => item.id),
      keyEvents,
    },
  );
}

/** 组装报告数据；同输入结果固定，方便测试与分享 */
export function buildReport(input: BuildReportInput): ReportModel {
  const { state, ending, reportData } = input;
  const titles = resolveTitles(state, input.titles);
  const main = mainTitle(titles);
  const advice = resolveAdvice(state, input.adviceCards);
  const replays = pickReplays(state, input.events);

  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));

  const ctx: PlayCodeContext = {
    endingIds: input.endings.map((item) => item.id),
    titleIds: input.titles.map((item) => item.id),
    keyEvents,
  };

  const playCode = encodePlayCode(
    {
      major: state.major,
      endingId: ending.id,
      titleId: main?.id ?? '',
      durationSeconds: input.durationSeconds,
      choices: replays.map((item) => ({
        eventId: item.eventId,
        choiceId: state.history.find((entry) => entry.event === item.eventId)?.choice ?? '',
      })),
    },
    ctx,
  );

  return {
    ending,
    majorName: input.majorNames[state.major] ?? state.major,
    threeYears: reportData.threeYears[state.major] ?? reportData.threeYears.default ?? '',
    afterstory: buildAfterstory(
      input.roommates,
      input.farewell,
      input.crushAfterstory,
      input.singleAfterstory,
    ),
    replays,
    advice: input.quick ? advice.slice(0, 3) : advice,
    quick: input.quick ?? false,
    smallTasks: pickSmallTasks(reportData.smallTasks, state.seed),
    titles,
    mainTitle: main?.name ?? '准时毕业',
    share: {
      title: main?.name ?? '准时毕业',
      endingName: ending.name,
      majorName: input.majorNames[state.major] ?? state.major,
      quote: reportData.shareQuotes[ending.id] ?? reportData.shareQuotes.default ?? '',
      seed: state.seed,
      attrs: { ...state.attrs },
      money: state.money,
    },
    playCode,
    durationSeconds: input.durationSeconds,
  };
}

/** 把试玩码还原成可读数据（供问卷 / 调试脚本使用） */
export function decodeReportCode(
  code: string,
  input: { endings: EndingDef[]; events: GameEvent[]; titles: TitleDef[]; majorNames: Record<string, string> },
): {
  majorName: string;
  endingName: string;
  titleName: string;
  durationSeconds: number;
  choices: { eventTitle: string; choice: string }[];
} {
  const keyEvents = input.events
    .filter((event) => event.key)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((event) => ({ id: event.id, choices: event.options.map((option) => option.id) }));
  const decoded = decodePlayCode(code, {
    endingIds: input.endings.map((item) => item.id),
    titleIds: input.titles.map((item) => item.id),
    keyEvents,
  });
  const byId = new Map(input.events.map((event) => [event.id, event]));
  return {
    majorName: input.majorNames[decoded.major] ?? decoded.major,
    endingName: input.endings.find((item) => item.id === decoded.endingId)?.name ?? decoded.endingId,
    titleName: input.titles.find((item) => item.id === decoded.titleId)?.name ?? '（无）',
    durationSeconds: decoded.durationSeconds,
    choices: decoded.choices.map((choice) => {
      const event = byId.get(choice.eventId);
      const option = event?.options.find((item) => item.id === choice.choiceId);
      return {
        eventTitle: event?.key?.replay ?? event?.id ?? choice.eventId,
        choice: option ? resolveLocalized(option.text, { major: decoded.major }) : choice.choiceId,
      };
    }),
  };
}
