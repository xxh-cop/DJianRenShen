/**
 * 称号判定：一局可以获得多个称号，最稀有的一个作为主称号。
 * 纯逻辑，条件复用 core/conditions；已写入 state.titles 的旧称号也算获得。
 */
import { check } from './conditions';
import type { Condition, GameState } from './types';

export interface TitleDef {
  id: string;
  name: string;
  /** 1～5，数字越大越稀有 */
  rarity: number;
  desc: string;
  condition?: Condition;
  /** 兜底称号：每局都获得 */
  always?: boolean;
}

export interface TitleResult {
  id: string;
  name: string;
  rarity: number;
  desc: string;
}

/** 条件里是否用到金钱（N41：快速模式不发放金钱类称号） */
export function usesMoney(cond: Condition | undefined): boolean {
  if (!cond) return false;
  const c = cond as Record<string, any>;
  if ('money' in c) return true;
  if (Array.isArray(c.all)) return c.all.some((item) => usesMoney(item as Condition));
  if (Array.isArray(c.any)) return c.any.some((item) => usesMoney(item as Condition));
  if (c.not) return usesMoney(c.not as Condition);
  return false;
}

/** 返回本局获得的称号，按稀有度从高到低排序 */
export function resolveTitles(state: GameState, defs: TitleDef[]): TitleResult[] {
  const earned: TitleResult[] = [];
  const quick = state.mode === 'quick';
  for (const def of defs) {
    // N41：快速模式不发金钱类称号（如"月光族"）
    if (quick && usesMoney(def.condition)) continue;
    const byName = state.titles.includes(def.name);
    const byCondition = def.condition ? check(def.condition, state) : false;
    if (byName || byCondition || def.always) {
      earned.push({ id: def.id, name: def.name, rarity: def.rarity, desc: def.desc });
    }
  }
  earned.sort((a, b) => b.rarity - a.rarity || a.id.localeCompare(b.id));
  return earned;
}

/** 主称号：稀有度最高者；没有称号时返回 null */
export function mainTitle(titles: TitleResult[]): TitleResult | null {
  return titles.length > 0 ? titles[0] : null;
}
