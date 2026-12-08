/**
 * 新游戏的剧情初始化。全部为纯状态操作，方便 RoadScene 与模拟共用。
 */
import type { GameState, PendingEvent } from './types';

export const INTRO_EVENT_ID = 'intro_train_station';
export const STICKY_EVENT_ID = 'sticky_first_night';

export function setupOpeningStory(state: GameState): void {
  if (!state.flags.includes('intro_seen') && !state.newGamePlus) {
    state.pending.unshift({
      event: INTRO_EVENT_ID,
      year: 1,
      term: 'autumn',
      scene: 'train_station',
    });
  } else {
    state.flags.push('intro_seen');
  }
  if (!state.seenEvents.includes(STICKY_EVENT_ID)) {
    state.pending.push({
      event: STICKY_EVENT_ID,
      year: 1,
      term: 'autumn',
      scene: 'dorm',
    });
  }
}

/** 大四回收：按愿望与完成标记选择对应事件。 */
export const STICKY_RECOVERY_EVENT_IDS = {
  swim: 'sticky_recover_swim',
  music: 'sticky_recover_music',
  scholarship: 'sticky_recover_scholarship',
  none: 'sticky_recover_none',
  missed: 'sticky_recover_missed',
} as const;

export function scheduleStickyRecovery(state: GameState): PendingEvent | null {
  if (!state.flags.includes('sticky_chosen')) return null;
  let event: string = STICKY_RECOVERY_EVENT_IDS.missed;
  if (state.flags.includes('wish_none')) event = STICKY_RECOVERY_EVENT_IDS.none;
  else if (state.flags.includes('wish_swim')) {
    event = state.flags.includes('wish_swim_done')
      ? STICKY_RECOVERY_EVENT_IDS.swim
      : STICKY_RECOVERY_EVENT_IDS.missed;
  } else if (state.flags.includes('wish_music')) {
    event = state.flags.includes('wish_music_done')
      ? STICKY_RECOVERY_EVENT_IDS.music
      : STICKY_RECOVERY_EVENT_IDS.missed;
  } else if (state.flags.includes('wish_scholarship')) {
    event = state.flags.includes('wish_scholarship_done')
      ? STICKY_RECOVERY_EVENT_IDS.scholarship
      : STICKY_RECOVERY_EVENT_IDS.missed;
  }
  if (state.pending.some((item) => item.event === event)) return null;
  return { event, year: 4, term: 'autumn', scene: 'dorm' };
}
