/**
 * F0 止血：用户可见文本兜底过滤器。
 *
 * 所有直接渲染给玩家的文字出口统一调用 `sanitizeVisibleText(text)`，
 * 避免占位文字（TODO、example、XX...）泄漏到玩家界面。
 *
 * 规则（任一命中则返回空字符串）：
 *   1. text 为 undefined / null / 空字符串
 *   2. 包含 "TODO("
 *   3. 包含 "占位"
 *   4. 包含 "example."（作为 URL 的占位域名）
 *   5. 去掉前后空白后以 "XX" 开头（大写或小写）
 *   6. 整段为纯空白
 *
 * 正式构建下静默返回空字符串；
 * 开发模式下首次命中会 `console.warn` 一次，帮助定位漏网的调用点。
 */

const WARNED_KEYS = new Set<string>();

/** 重置 warn 缓存（单测用） */
export function _resetSanitizeWarnings(): void {
  WARNED_KEYS.clear();
}

export function sanitizeVisibleText(text: unknown): string {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';

  let reason: string | null = null;
  if (trimmed.includes('TODO(')) reason = 'TODO';
  else if (trimmed.includes('占位')) reason = '占位';
  else if (trimmed.includes('example.')) reason = 'example 占位域名';
  else if (/^[Xx]{2}/.test(trimmed)) reason = 'XX 开头';

  if (reason) {
    // 开发模式下首次命中会 warn 一次；正式构建 / Node 环境里静默返回
    try {
      if (import.meta.env?.DEV) {
        const key = trimmed.slice(0, 40);
        if (!WARNED_KEYS.has(key)) {
          WARNED_KEYS.add(key);
          console.warn(`[sanitizeVisibleText] 过滤 ${reason} 文本: ${trimmed.slice(0, 60)}`);
        }
      }
    } catch { /* Node / SSR 环境下 import.meta.env 不存在 */ }
    return '';
  }
  return trimmed;
}

/** 从字符串数组里过滤掉所有占位项，返回剩余（保留空数组）。 */
export function sanitizeTextList(list: unknown[]): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((s) => sanitizeVisibleText(s)).filter((s) => s.length > 0);
}
