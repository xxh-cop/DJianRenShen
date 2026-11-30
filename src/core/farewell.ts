/**
 * 送别长廊：按关系值决定谁会在站台出现，并给每个出现的人一句送别语。
 * 纯逻辑，不依赖 Phaser / DOM；站位与气泡由画面层负责。
 */
import type { GameState } from './types';

export type FarewellSide = 'left' | 'right';

export interface FarewellCastDef {
  id: string;
  name: string;
  role: string;
  side: FarewellSide;
  /** 关系值达到这个数才会出现 */
  threshold: number;
  /** 或：拥有这个标记也会出现（例如见过学长 / 喂过猫） */
  orFlag?: string;
  lines: string[];
  /** 后日谈（报告里的一句话） */
  afterstory?: string;
}

export interface FarewellCrushDef {
  threshold: number;
  lines: string[];
  together: string;
  friend: string;
  pursuing: string;
  missed: string;
}

export interface FarewellData {
  length: number;
  walkSpeed: number;
  cast: FarewellCastDef[];
  crush: FarewellCrushDef;
  single: string;
}

export interface FarewellCastResult {
  id: string;
  name: string;
  role: string;
  side: FarewellSide;
  line: string;
  afterstory?: string;
}

/** 用种子和 id 确定性地取一句，保证同一局可复现 */
function pickLine(lines: string[], seed: number, id: string): string {
  if (lines.length === 0) return '';
  let hash = seed >>> 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return lines[hash % lines.length];
}

export function crushName(state: GameState): string {
  if (state.flags.includes('crush_female')) return '小美';
  if (state.flags.includes('crush_male')) return '小帅';
  return 'TA';
}

/** 心动线是否走到过「有来有往」的程度 */
function hasCrush(state: GameState): boolean {
  return (
    state.flags.includes('crushA_met') ||
    state.flags.includes('crushA_together') ||
    state.flags.includes('crushA_friend') ||
    state.flags.includes('crushA_pursuing') ||
    state.flags.includes('crushA_lost')
  );
}

/** 报告里的心动线 / 单身后日谈；没有感情线时返回 null */
export function crushAfterstory(state: GameState, data: FarewellData): string | null {
  if (state.flags.includes('crushA_together')) return data.crush.together;
  if (state.flags.includes('crushA_friend')) return data.crush.friend;
  if (state.flags.includes('crushA_pursuing')) return data.crush.pursuing;
  if (
    state.flags.includes('crushA_lost') ||
    state.flags.includes('crushA_ignored') ||
    state.flags.includes('crushA_passed')
  ) {
    return data.crush.missed;
  }
  return null;
}

/** 站台上会出现的人：关系达标才出现，顺便带上送别语 */
export function buildFarewellCast(state: GameState, data: FarewellData): FarewellCastResult[] {
  const result: FarewellCastResult[] = [];

  for (const def of data.cast) {
    const byRel = (state.rel[def.id] ?? 0) >= def.threshold;
    const byFlag = Boolean(def.orFlag && state.flags.includes(def.orFlag));
    if (!byRel && !byFlag) continue;
    result.push({
      id: def.id,
      name: def.name,
      role: def.role,
      side: def.side,
      line: pickLine(def.lines, state.seed, def.id),
      afterstory: def.afterstory,
    });
  }

  if (hasCrush(state) && (state.rel.crushA ?? 0) >= data.crush.threshold) {
    result.push({
      id: 'crush',
      name: crushName(state),
      role: '心动的人',
      side: 'right',
      line: pickLine(data.crush.lines, state.seed, 'crush'),
      afterstory: crushAfterstory(state, data) ?? undefined,
    });
  }

  return result;
}
