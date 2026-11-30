/**
 * 文本本地化：事件文案可以按专业取不同版本。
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
  return (
    text[state.major] ??
    text[MAJOR_ALIAS[state.major]] ??
    text.default ??
    Object.values(text)[0] ??
    ''
  );
}
