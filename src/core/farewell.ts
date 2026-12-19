/**
 * 送别长廊：按关系值决定谁会在站台出现，并给每个出现的人一句送别语。
 * 纯逻辑，不依赖 Phaser / DOM；站位与气泡由画面层负责。
 * story-v2：顺序 爸妈 → 小林 → 老陈 → 阿卷 → 心动对象 → 车门；没到阈值的人不出现，但会发一条消息（在报告里出现）。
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
  /** 关系好时的告别语 */
  goodLine?: string;
  /** 关系一般时的告别语 */
  normalLine?: string;
  /** 旧字段：多条候选台词（兼容旧数据） */
  lines?: string[];
  /** 没到站台时发来的消息（报告里出现） */
  absentMessage?: string;
  /** 只发消息、不站台 */
  messageOnly?: boolean;
  /** 排在心动对象之后（饭团） */
  afterCrush?: boolean;
  /** 后日谈（报告里的一句话） */
  afterstory?: string;
}

export interface FarewellCrushDef {
  threshold: number;
  lines: string[];
  /** 后日谈：一起走 */
  together: string;
  /** 后日谈：朋友 / 好好告别 */
  friend: string;
  /** 后日谈：追求中 */
  pursuing: string;
  /** 后日谈：错过 */
  missed: string;
  /** 站台告别语（story-v2：一起走 / 先异地 / 好好告别） */
  spokenTogether?: string;
  spokenApart?: string;
  spokenFriend?: string;
  spokenMissed?: string;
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
  /** 只发消息、不站台（画面层跳过） */
  messageOnly?: boolean;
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

function crushPrefix(state: GameState): string | undefined {
  return ['crushC', 'crushB', 'crushA'].find((p) =>
    state.flags.includes(`${p}_together`) ||
    state.flags.includes(`${p}_friend`) ||
    state.flags.includes(`${p}_pursuing`) ||
    state.flags.includes(`${p}_lost`) ||
    state.flags.includes(`${p}_passed`),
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

/** 站台上的心动对象告别语：一起走 / 先异地 / 好好告别 */
function crushFarewellLine(state: GameState, data: FarewellData, ctx: Parameters<typeof textResolve>[1], seed: number): string {
  const p = crushPrefix(state);
  if (p && state.flags.includes(`${p}_together`)) {
    return textResolve(data.crush.spokenTogether ?? data.crush.spokenFriend ?? data.crush.friend, ctx);
  }
  if (state.flags.includes('long_distance')) {
    return textResolve(data.crush.spokenApart ?? data.crush.spokenFriend ?? data.crush.friend, ctx);
  }
  if (p && (state.flags.includes(`${p}_lost`) || state.flags.includes(`${p}_ignored`) || state.flags.includes(`${p}_passed`))) {
    return textResolve(data.crush.spokenMissed ?? data.crush.spokenFriend ?? data.crush.friend, ctx);
  }
  if (p && (state.flags.includes(`${p}_friend`) || state.flags.includes(`${p}_pursuing`))) {
    return textResolve(data.crush.spokenFriend ?? data.crush.friend, ctx);
  }
  return textResolve(pickLine(data.crush.lines, seed, 'crush'), ctx);
}

/** 站台上会出现的人：关系达标才出现；未达标但 orFlag / 有联系方式的人发手机消息（报告里出现） */
export function buildFarewellCast(state: GameState, data: FarewellData): FarewellCastResult[] {
  const result: FarewellCastResult[] = [];
  const afterCrush: FarewellCastResult[] = [];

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
    const rel = state.rel[def.id] ?? 0;
    const byRel = rel >= def.threshold;
    const byFlag = Boolean(def.orFlag && state.flags.includes(def.orFlag));
    const hasContact = byRel || byFlag;
    const afterstory = def.afterstory ? textResolve(def.afterstory, ctx) : undefined;

    if (def.messageOnly) {
      if (hasContact) {
        result.push({
          id: def.id,
          name: def.name,
          role: def.role,
          side: def.side,
          absentMessage: textResolve(def.absentMessage ?? def.goodLine ?? def.normalLine ?? '', ctx),
          afterstory,
          messageOnly: true,
        });
      }
      continue;
    }

    if (!hasContact) {
      // story-v2：没达到阈值的人不站台，但会发一条消息（在报告里出现）；饭团没喂过就不出现
      if (def.id !== 'cat' && def.absentMessage) {
        result.push({
          id: def.id,
          name: def.name,
          role: def.role,
          side: def.side,
          absentMessage: textResolve(def.absentMessage, ctx),
          afterstory,
          messageOnly: true,
        });
      }
      continue;
    }

    if (!byRel && byFlag) {
      // 有标记但关系没到阈值 → 不站台，只发消息
      const raw = def.normalLine ?? pickLine(def.lines ?? [], state.seed, def.id);
      const entry: FarewellCastResult = {
        id: def.id,
        name: def.name,
        role: def.role,
        side: def.side,
        absentMessage: textResolve(def.absentMessage ?? `「我来不了了，${raw.replace(/^「|」$/g, '')}」`, ctx),
        afterstory,
        messageOnly: true,
      };
      if (def.afterCrush) afterCrush.push(entry);
      else result.push(entry);
      continue;
    }

    // 关系好（阈值 + 3 以上）用 goodLine，否则 normalLine
    const good = rel >= def.threshold + 3;
    const raw = good
      ? (def.goodLine ?? pickLine(def.lines ?? [], state.seed, def.id))
      : (def.normalLine ?? pickLine(def.lines ?? [], state.seed, def.id));
    const entry: FarewellCastResult = {
      id: def.id,
      name: def.name,
      role: def.role,
      side: def.side,
      line: textResolve(raw, ctx),
      afterstory,
    };
    if (def.afterCrush) afterCrush.push(entry);
    else result.push(entry);
  }

  // 心动候选人 A/B/C：取关系值最高、且 together/friend/pursuing/lost 过的那个
  const relKeys = ['crushC', 'crushB', 'crushA'];
  const crushFlagKey = relKeys.find((p) =>
    state.flags.includes(`${p}_together`) ||
    state.flags.includes(`${p}_friend`) ||
    state.flags.includes(`${p}_pursuing`) ||
    state.flags.includes(`${p}_lost`) ||
    state.flags.includes(`${p}_passed`),
  );
  const crushPresent = hasCrush(state) && crushFlagKey && (state.rel[crushFlagKey] ?? 0) >= data.crush.threshold;
  if (hasCrush(state) && crushFlagKey) {
    const name = crushName(state);
    const line = crushFarewellLine(state, data, ctx, state.seed);
    const afterstory = crushAfterstory(state, data) ? textResolve(crushAfterstory(state, data)!, ctx) : undefined;
    if (crushPresent) {
      result.push({ id: 'crush', name, role: '心动的人', side: 'right', line, afterstory });
    } else {
      // 心动对象：有联系但关系不够 → 发消息
      result.push({
        id: 'crush',
        name,
        role: '心动的人',
        side: 'right',
        absentMessage: `「到了说一声，${line.replace(/^「|」$/g, '')}」`,
        afterstory,
        messageOnly: true,
      });
    }
  }

  // 饭团等 afterCrush 角色排在心动对象之后（靠近车门）
  result.push(...afterCrush);

  return result;
}
