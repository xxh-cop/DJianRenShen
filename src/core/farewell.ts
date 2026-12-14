/**
 * 送别长廊：按关系值决定谁会在站台出现，并给每个出现的人一句送别语。
 * 纯逻辑，不依赖 Phaser / DOM；站位与气泡由画面层负责。
 */
import { crushStyleGender, selectedCrushCharacterId } from './characters';
import { textResolve } from './textResolve';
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
  /** 站台上的告别语（关系达标时出现） */
  line?: string;
  /** 后日谈（报告里的一句话） */
  afterstory?: string;
  /** 没来站台的人 → 手机消息气泡（步骤 4） */
  absentMessage?: string;
}

/**
 * 送别者在站台上的世界坐标：从 300 开始等分到终点前 40px。
 * 空阵容返回空数组；单人固定在起点 300。坐标始终位于 [0, length)。
 */
export function farewellCastPositions(length: number, count: number, start = 300, endPadding = 40): number[] {
  if (count <= 0) return [];
  const safeLength = Math.max(1, length);
  const safeStart = Math.max(0, Math.min(start, safeLength - 1));
  const end = Math.max(safeStart, safeLength - Math.max(0, endPadding));
  const step = count > 1 ? (end - safeStart) / (count - 1) : 0;
  return Array.from({ length: count }, (_, index) => Math.round(safeStart + index * step));
}

/** 用种子和 id 确定性地取一句，保证同一局可复现 */
function pickLine(lines: string[], seed: number, id: string): string {
  if (lines.length === 0) return '';
  let hash = seed >>> 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return lines[hash % lines.length];
}

export function crushName(state: GameState): string {
  // T4：改用 textResolve，不再写死 小美 / 小帅 / TA
  const crushId = selectedCrushCharacterId(state.flags);
  const variant = crushId === 'crush_b' ? 'b' : 'a';
  return textResolve('{crush}', {
    crushGender: crushStyleGender(state.flags) ?? undefined,
    crushVariant: variant,
  });
}

/** 心动线是否走到过「有来有往」的程度（覆盖 A/B/C 三候选人） */
function hasCrush(state: GameState): boolean {
  const flags = state.flags;
  const prefixes = ['crushA', 'crushB', 'crushC'];
  return prefixes.some((p) =>
    flags.includes(`${p}_met`) ||
    flags.includes(`${p}_together`) ||
    flags.includes(`${p}_friend`) ||
    flags.includes(`${p}_pursuing`) ||
    flags.includes(`${p}_lost`),
  );
}

/** 报告里的心动线 / 单身后日谈；没有感情线时返回 null */
export function crushAfterstory(state: GameState, data: FarewellData): string | null {
  const flags = state.flags;
  const prefixes = ['crushC', 'crushB', 'crushA']; // C/B 优先于 A（更后相遇但更用心）
  for (const p of prefixes) {
    if (flags.includes(`${p}_together`)) return data.crush.together;
    if (flags.includes(`${p}_rejected`)) return data.crush.friend;
    if (flags.includes(`${p}_friend`)) return data.crush.friend;
    if (flags.includes(`${p}_pursuing`)) return data.crush.pursuing;
    if (flags.includes(`${p}_lost`) || flags.includes(`${p}_ignored`) || flags.includes(`${p}_passed`)) {
      return data.crush.missed;
    }
  }
  return null;
}

/** 站台上会出现的人：关系达标才出现；未达标但 orFlag 有的人发手机消息（步骤 4） */
export function buildFarewellCast(state: GameState, data: FarewellData): FarewellCastResult[] {
  const result: FarewellCastResult[] = [];

  // T4：统一 ResolveContext，让 farewell.json 里的 {ta:chen} 等占位符能解析
  const crushId = selectedCrushCharacterId(state.flags);
  const variant: 'a' | 'b' = crushId === 'crush_b' ? 'b' : 'a';
  const ctx = {
    playerGender: state.gender,
    playerName: state.name,
    crushGender: crushStyleGender(state.flags) ?? undefined,
    crushVariant: variant,
  };

  for (const def of data.cast) {
    const byRel = (state.rel[def.id] ?? 0) >= def.threshold;
    const byFlag = Boolean(def.orFlag && state.flags.includes(def.orFlag));
    const isAbsent = !byRel && !byFlag;

    if (isAbsent) continue; // 完全没联系的人不出现

    const line = textResolve(pickLine(def.lines, state.seed, def.id), ctx);
    const afterstory = def.afterstory ? textResolve(def.afterstory, ctx) : undefined;

    // 步骤 4：只有关系达标（byRel）才站台；orFlag 触发但 rel 不够 → 手机消息
    if (!byRel && byFlag) {
      result.push({
        id: def.id,
        name: def.name,
        role: def.role,
        side: def.side,
        absentMessage: textResolve(`「我来不了了，${line.replace(/^「|」$/g, '')}」`, ctx),
        afterstory,
      });
    } else {
      result.push({
        id: def.id,
        name: def.name,
        role: def.role,
        side: def.side,
        line,
        afterstory,
      });
    }
  }

  // 心动候选人 A/B/C：取关系值最高、且 together/friend/pursuing/lost 过的那个
  const relKeys = ['crushC', 'crushB', 'crushA'];
  const crushFlagKey = relKeys.find((p) =>
    state.flags.includes(`${p}_together`) ||
    state.flags.includes(`${p}_friend`) ||
    state.flags.includes(`${p}_pursuing`) ||
    state.flags.includes(`${p}_lost`),
  );
  const crushPresent = hasCrush(state) && crushFlagKey && (state.rel[crushFlagKey] ?? 0) >= data.crush.threshold;
  if (hasCrush(state) && crushFlagKey) {
    const name = crushName(state);
    const line = textResolve(pickLine(data.crush.lines, state.seed, 'crush'), ctx);
    const afterstory = crushAfterstory(state, data) ? textResolve(crushAfterstory(state, data)!, ctx) : undefined;
    if (crushPresent) {
      result.push({ id: 'crush', name, role: '心动的人', side: 'right', line, afterstory });
    } else {
      // 心动对象：有联系但关系不够 → 发消息
      result.push({ id: 'crush', name, role: '心动的人', side: 'right', absentMessage: `「到了说一声，${line.replace(/^「|」$/g, '')}」`, afterstory });
    }
  }

  return result;
}
