/**
 * 把 JSON 剧情数据转成 core 期望的类型。
 * JSON 导入的字段会被推断为 string，这里集中做一次断言，避免散落在场景代码里。
 */
import type { AppearanceData } from '../core/appearance';
import type { AdviceCard } from '../core/advice';
import type { BubbleData, RoommateData } from '../core/types';
import type { FarewellData } from '../core/farewell';
import type { ReportData } from '../core/report';
import type { TitleDef } from '../core/titles';
import type { EndingDef } from '../core/endings';
import type { InterviewData } from '../core/interview';
import type { ResumeData } from '../core/resume';
import type { MajorDef, TraitDef } from '../core/setup';
import type { TimelineData } from '../core/timeline';
import type { GameEvent } from '../core/types';
import type { SceneArtData } from '../core/sceneryTypes';
import adviceRaw from '../data/advice.json';
import appearanceRaw from '../data/appearance.json';
import bubblesRaw from '../data/bubbles.json';
import campusEventsRaw from '../data/events/campus.json';
import cityEventsRaw from '../data/events/city.json';
import farewellRaw from '../data/farewell.json';
import keyNodesRaw from '../data/keyNodes.json';
import quizRaw from '../data/quiz.json';
import payoffEventsRaw from '../data/events/payoff.json';
import crushEventsRaw from '../data/chains/crush.json';
import reportRaw from '../data/report.json';
import sourcesRaw from '../data/sources.json';
import titlesRaw from '../data/titles.json';
import endingsRaw from '../data/endings.json';
import interviewRaw from '../data/interview.json';
import majorComputerRaw from '../data/events/major_computer.json';
import majorFinanceRaw from '../data/events/major_finance.json';
import majorMedicineRaw from '../data/events/major_medicine.json';
import majorArtRaw from '../data/events/major_art.json';
import seniorRaw from '../data/chains/senior.json';
import crushBRaw from '../data/chains/crush_b.json';
import crushCRaw from '../data/chains/crush_c.json';
import extraChainsRaw from '../data/chains/extra_chains.json';
import openingRaw from '../data/chains/opening.json';
import requiredEventsRaw from '../data/events/required.json';
import roommatesRaw from '../data/chains/roommates.json';
import eventsRaw from '../data/events/test.json';
import majorsRaw from '../data/majors.json';
import resumesRaw from '../data/resumes.json';
import scenesRaw from '../data/scenes.json';
import sceneArtRaw from '../data/sceneArt.json';
import timelineRaw from '../data/timeline.json';
import timelineQuickRaw from '../data/timeline_quick.json';
import traitsRaw from '../data/traits.json';

/** 场景定义：背景暂时用占位颜色 */
export interface SceneDef {
  id: string;
  name: string;
  bgKey: string;
  color: string;
}

export const timelineData = timelineRaw as unknown as TimelineData;
export const timelineQuickData = timelineQuickRaw as unknown as TimelineData;
export function timelineForMode(mode: unknown): TimelineData {
  return mode === 'quick' ? timelineQuickData : timelineData;
}
export const eventPool = [
  ...(requiredEventsRaw as unknown as { events: GameEvent[] }).events,
  ...(eventsRaw as unknown as { events: GameEvent[] }).events,
  ...(campusEventsRaw as unknown as { events: GameEvent[] }).events,
  ...(cityEventsRaw as unknown as { events: GameEvent[] }).events,
  ...(payoffEventsRaw as unknown as { events: GameEvent[] }).events,
  ...(crushEventsRaw as unknown as { events: GameEvent[] }).events,
  ...(roommatesRaw as unknown as RoommateData).events,
  ...(majorComputerRaw as unknown as { events: GameEvent[] }).events,
  ...(majorFinanceRaw as unknown as { events: GameEvent[] }).events,
  ...(majorMedicineRaw as unknown as { events: GameEvent[] }).events,
  ...(majorArtRaw as unknown as { events: GameEvent[] }).events,
  ...(seniorRaw as unknown as { events: GameEvent[] }).events,
  ...(crushBRaw as unknown as { events: GameEvent[] }).events,
  ...(crushCRaw as unknown as { events: GameEvent[] }).events,
  ...(extraChainsRaw as unknown as { events: GameEvent[] }).events,
  ...(openingRaw as unknown as { events: GameEvent[] }).events,
];
export const sceneDefs = (scenesRaw as unknown as { scenes: SceneDef[] }).scenes;
export const sceneArtData = sceneArtRaw as unknown as SceneArtData;
export const majorDefs = (majorsRaw as unknown as { majors: MajorDef[] }).majors;
export const traitDefs = (traitsRaw as unknown as { traits: TraitDef[] }).traits;
export const endingDefs = (endingsRaw as unknown as { endings: EndingDef[] }).endings;
export const appearanceData = appearanceRaw as unknown as AppearanceData;
export const resumeData = resumesRaw as unknown as ResumeData;
export const interviewData = interviewRaw as unknown as InterviewData;
export const roommateData = roommatesRaw as unknown as RoommateData;
export const bubbleData = bubblesRaw as unknown as BubbleData;
export const farewellData = farewellRaw as unknown as FarewellData;
export const reportData = reportRaw as unknown as ReportData;
export const adviceCards = (adviceRaw as unknown as { cards: AdviceCard[] }).cards;
export const titleDefs = (titlesRaw as unknown as { titles: TitleDef[] }).titles;

/* ---------------- C7 关键节点 & 资料来源 ---------------- */
import type { KeyNodeDef, SourceDef } from '../core/report';
import type { QuizDef } from '../core/quiz';
export const keyNodes = (keyNodesRaw as unknown as { nodes: KeyNodeDef[] }).nodes;
export const sources = (sourcesRaw as unknown as { sources: SourceDef[] }).sources;
export const quizDef = quizRaw as unknown as QuizDef;
