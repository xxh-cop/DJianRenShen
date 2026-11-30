/**
 * localStorage 存档。属于浏览器层，所有读写都用 try/catch 包住。
 * 存档带版本号，版本不一致时自动作废。
 */
import type { GameState } from '../core/types';

export const SAVE_KEY = 'dkey-life-save';
/** 时间轴 / 状态结构调整后升版，旧存档自动作废 */
export const SAVE_VERSION = 4;

export interface SaveData {
  version: number;
  state: GameState;
  segmentIndex: number;
  sceneIndex: number;
  /** 已游玩的有效秒数，继续游戏时累加，用于结局报告与试玩码 */
  elapsed: number;
}

export type SavePayload = Omit<SaveData, 'version'>;

export function saveGame(payload: SavePayload): void {
  try {
    const data: SaveData = { version: SAVE_VERSION, ...payload };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch (error) {
    console.warn('[save] 写入存档失败', error);
  }
}

export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (parsed.version !== SAVE_VERSION || !parsed.state) {
      localStorage.removeItem(SAVE_KEY);
      return null;
    }
    return parsed as SaveData;
  } catch (error) {
    console.warn('[save] 读取存档失败，已忽略', error);
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (error) {
    console.warn('[save] 清除存档失败', error);
  }
}
