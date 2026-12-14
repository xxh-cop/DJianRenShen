/**
 * localStorage 存档。属于浏览器层，所有读写都用 try/catch 包住。
 * 存档带版本号，版本不一致时自动作废；完整 / 快速模式使用独立 key。
 */
import { normalizeGameMode, MODE_CONFIG } from '../core/mode';
import type { GameMode } from '../core/mode';
import type { DurationSummary } from '../core/duration';
import type { GameState } from '../core/types';

export const SAVE_KEY = MODE_CONFIG.full.saveKey;
export const QUICK_SAVE_KEY = MODE_CONFIG.quick.saveKey;
/** 时间轴 / 状态结构调整后升版，旧版本自动作废 */
export const SAVE_VERSION = 9; // T4：人物表、代词占位符、flag 名（club_joined→joined_club）、岔路同行者映射

/** 通关标记 key：存 { ending, time }，用于二周目前世记忆 */
export const CLEARED_KEY = 'dkey-life-cleared';

export interface SaveData {
  version: number;
  state: GameState;
  segmentIndex: number;
  sceneIndex: number;
  /** 已游玩的有效秒数，继续游戏时累加，用于结局报告与试玩码 */
  elapsed: number;
  /** 与 state.mode 一致；旧存档缺省 full */
  mode?: GameMode;
  /** 分段计时；v7 旧存档可能没有，继续时以 elapsed 作为总量起点 */
  timing?: DurationSummary;
}

export type SavePayload = Omit<SaveData, 'version'>;

export function saveGame(payload: SavePayload): void {
  try {
    const mode = normalizeGameMode(payload.mode ?? payload.state.mode);
    const data: SaveData = { version: SAVE_VERSION, ...payload, mode };
    data.state.mode = mode;
    localStorage.setItem(MODE_CONFIG[mode].saveKey, JSON.stringify(data));
  } catch (error) {
    console.warn('[save] 写入存档失败', error);
  }
}

export function loadGame(mode: unknown = 'full'): SaveData | null {
  try {
    const expected = normalizeGameMode(mode);
    // 无参数调用保持旧行为：完整模式。标题页需要分别检查两种模式。
    const raw = localStorage.getItem(MODE_CONFIG[expected].saveKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (parsed.version !== SAVE_VERSION || !parsed.state) {
      localStorage.removeItem(MODE_CONFIG[expected].saveKey);
      return null;
    }
    const storedMode = normalizeGameMode(parsed.mode ?? parsed.state.mode);
    if (storedMode !== expected) return null;
    parsed.mode = storedMode;
    parsed.state.mode = storedMode;
    return parsed as SaveData;
  } catch (error) {
    console.warn('[save] 读取存档失败，已忽略', error);
    return null;
  }
}

export function clearSave(mode: unknown = 'full'): void {
  try {
    localStorage.removeItem(MODE_CONFIG[normalizeGameMode(mode)].saveKey);
  } catch (error) {
    console.warn('[save] 清除存档失败', error);
  }
}

/** 通关信息（二周目前世记忆用） */
export interface ClearedInfo {
  ending: string;
  time: number;
}

/** 通关后写入 localStorage，供下一局判断是否为二周目 */
export function setCleared(ending: string): void {
  try {
    const info: ClearedInfo = { ending, time: Date.now() };
    localStorage.setItem(CLEARED_KEY, JSON.stringify(info));
    console.log(`[save] 已记录通关：${ending}`);
  } catch (error) {
    console.warn('[save] 写入通关标记失败', error);
  }
}

/** 读取通关信息，未通关或格式错误时返回 null */
export function getCleared(): ClearedInfo | null {
  try {
    const raw = localStorage.getItem(CLEARED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClearedInfo>;
    if (!parsed.ending || typeof parsed.time !== 'number') return null;
    return parsed as ClearedInfo;
  } catch (error) {
    console.warn('[save] 读取通关标记失败', error);
    return null;
  }
}
