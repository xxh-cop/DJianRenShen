/**
 * 试玩码：把专业、去向、称号、关键选择、单局时长编码成一串短字符。
 * 只包含游戏数据，不包含任何个人信息；编码 / 解码都在 core，Node 脚本可复用。
 */
import type { MajorKey } from './types';

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
/** 专业固定顺序，解码端不需要依赖 majors.json 的顺序 */
export const PLAYCODE_MAJORS: MajorKey[] = ['computer', 'finance', 'medicine', 'art'];
const NONE_INDEX = 35;

export interface PlayCodeContext {
  /** 去向结局 id 列表，编码为下标 */
  endingIds: string[];
  /** 称号 id 列表，编码为下标 */
  titleIds: string[];
  /** 带 key 的事件，按 id 排序后固定；choices 为该事件的选项 id */
  keyEvents: { id: string; choices: string[] }[];
}

export interface PlayCodeChoice {
  eventId: string;
  choiceId: string;
}

export interface PlayCodeInput {
  major: MajorKey;
  endingId: string;
  /** 主称号 id；没有称号时传空字符串 */
  titleId: string;
  durationSeconds: number;
  choices: PlayCodeChoice[];
}

export interface DecodedPlayCode {
  major: MajorKey;
  endingId: string;
  titleId: string;
  durationSeconds: number;
  choices: PlayCodeChoice[];
}

function toB36(value: number): string {
  const n = Math.max(0, Math.floor(value));
  return n.toString(36);
}

function indexChar(index: number): string {
  if (index < 0) return 'z';
  return B36[index] ?? 'z';
}

function charIndex(char: string): number {
  const index = B36.indexOf(char);
  return index < 0 ? NONE_INDEX : index;
}

function checksum(payload: string): string {
  let sum = 0;
  for (const char of payload) sum += char.charCodeAt(0);
  return (sum % 1296).toString(36).padStart(2, '0');
}

/** 编码：DK1-<专业><去向><称号>-<时长>-<选择数><选择对>-<校验> */
export function encodePlayCode(input: PlayCodeInput, ctx: PlayCodeContext): string {
  const majorIndex = PLAYCODE_MAJORS.indexOf(input.major);
  const endingIndex = ctx.endingIds.indexOf(input.endingId);
  if (majorIndex < 0) throw new Error(`playcode: 未知专业 ${input.major}`);
  if (endingIndex < 0) throw new Error(`playcode: 未知结局 ${input.endingId}`);
  const titleIndex = input.titleId ? ctx.titleIds.indexOf(input.titleId) : -1;

  const head = `${indexChar(majorIndex)}${indexChar(endingIndex)}${indexChar(titleIndex)}`;

  const pairs: string[] = [];
  const used = input.choices.slice(0, 5);
  for (const choice of used) {
    const eventIndex = ctx.keyEvents.findIndex((event) => event.id === choice.eventId);
    if (eventIndex < 0) continue;
    const choiceIndex = ctx.keyEvents[eventIndex].choices.indexOf(choice.choiceId);
    if (choiceIndex < 0) continue;
    pairs.push(`${indexChar(eventIndex)}${indexChar(choiceIndex)}`);
  }

  const seconds = Math.max(0, Math.round(input.durationSeconds));
  const body = `${head}-${toB36(seconds)}-${indexChar(pairs.length)}${pairs.join('')}`;
  return `DK1-${body}-${checksum(body)}`;
}

/** 解码：校验失败时抛出错误，方便问卷脚本直接提示「试玩码无效」 */
export function decodePlayCode(code: string, ctx: PlayCodeContext): DecodedPlayCode {
  const trimmed = code.trim().replace(/\s+/g, '');
  const match = /^DK1-([0-9a-z]{3})-([0-9a-z]+)-([0-9a-z]+)-([0-9a-z]{2})$/i.exec(trimmed);
  if (!match) throw new Error('playcode: 格式不正确');

  const [, head, secondsPart, choicesPart, sum] = match;
  const body = `${head}-${secondsPart}-${choicesPart}`;
  if (checksum(body) !== sum.toLowerCase()) throw new Error('playcode: 校验失败，可能抄错了一个字符');

  const major = PLAYCODE_MAJORS[charIndex(head[0])];
  if (!major) throw new Error('playcode: 专业下标越界');
  const endingId = ctx.endingIds[charIndex(head[1])];
  if (!endingId) throw new Error('playcode: 去向下标越界');
  const titleIndex = charIndex(head[2]);
  const titleId = titleIndex === NONE_INDEX ? '' : ctx.titleIds[titleIndex] ?? '';

  const count = charIndex(choicesPart[0]);
  const choices: PlayCodeChoice[] = [];
  for (let i = 0; i < count; i++) {
    const eventChar = choicesPart[1 + i * 2];
    const choiceChar = choicesPart[2 + i * 2];
    if (eventChar === undefined || choiceChar === undefined) break;
    const event = ctx.keyEvents[charIndex(eventChar)];
    if (!event) continue;
    const choiceId = event.choices[charIndex(choiceChar)];
    if (choiceId) choices.push({ eventId: event.id, choiceId });
  }

  return {
    major,
    endingId,
    titleId,
    durationSeconds: parseInt(secondsPart, 36) || 0,
    choices,
  };
}
