/**
 * 单局开发者记录：试玩码保持 DK1 兼容，模式与分段放在独立记录中。
 * 不包含姓名等个人信息；浏览器自动化可通过 window.__dkeyRun 读取。
 */
import type { DurationSummary } from './duration';
import type { GameMode } from './mode';

export interface RunRecord {
  mode: GameMode;
  playCode: string;
  endingId: string;
  titleId?: string;
  seed: number;
  major: string;
  durationSeconds: number;
  timing: DurationSummary;
  history: Array<{ year: number; term: string; scene: string; event?: string; choice?: string }>;
  vistaIds: string[];
  minigameIds: string[];
  updatedAt: string;
}

declare global {
  interface Window {
    __dkeyRun?: RunRecord;
    __dkeyDuration?: DurationSummary;
    /** 只读调试句柄；浏览器自动化 / DEV 面板读取，不参与游戏逻辑。 */
    __dkeyGame?: unknown;
  }
}

export function publishRunRecord(record: RunRecord): void {
  if (typeof window === 'undefined') return;
  window.__dkeyRun = record;
  window.__dkeyDuration = record.timing;
  console.log(`[run] ${JSON.stringify(record)}`);
}
