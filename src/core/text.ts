/**
 * 文本本地化：事件文案可以按专业取不同版本；两拍正文可以是字符串数组（最多 2 段）。
 * 纯函数，不依赖 Phaser 与 DOM。
 */
import type { GameState, LocalizedText } from './types';

/** 专业 id 的短名别名，兼容 { "cs": "..." } 这种写法 */
const MAJOR_ALIAS: Record<string, string> = {
  computer: 'cs',
  finance: 'fin',
  medicine: 'med',
  art: 'art',
};

export function resolveLocalized(
  text: LocalizedText | undefined,
  state: Pick<GameState, 'major'>,
): string {
  if (text === undefined) return '';
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.join('\n\n');
  const picked =
    text[state.major] ??
    text[MAJOR_ALIAS[state.major]] ??
    text.default ??
    Object.values(text)[0];
  if (picked === undefined) return '';
  if (Array.isArray(picked)) return picked.join('\n\n');
  return picked;
}

/** 取出两拍正文的分段数组（最多 2 段），缺省按换行拆分。 */
export function resolveLocalizedParts(
  text: LocalizedText | undefined,
  state: Pick<GameState, 'major'>,
): string[] {
  const raw = resolveLocalized(text, state);
  if (!raw) return [];
  const split = raw.split(/\n\n|\n/).map((s) => s.trim()).filter(Boolean);
  return split.length > 0 ? split : [raw];
}
