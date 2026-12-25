/**
 * 毕业车票：每遇到一个机会留下痕迹。
 * 停下来（taken）是实线，走过去（missed / locked）是空线。
 * 只写 state.flags，不依赖 DOM / Phaser，也不改存档结构。
 */
import { check } from './conditions';
import { allOpportunities } from './opportunities';
import type { Opportunity } from './opportunities';
import type { GameState } from './types';

export type TicketStatus = 'caught' | 'missed' | 'locked';

export interface TicketStub {
  id: string;
  status: TicketStatus;
  opportunity: Opportunity;
}

function flagOf(id: string, kind: 'taken' | 'missed' | 'locked'): string {
  return `opt_${id}_${kind}`;
}

/** 已经留下过痕迹（走进 / 错过 / 锁住）的机会不重复记。 */
function alreadyMarked(state: GameState, id: string): boolean {
  return state.flags.includes(flagOf(id, 'taken'))
    || state.flags.includes(flagOf(id, 'missed'))
    || state.flags.includes(flagOf(id, 'locked'));
}

/**
 * 牌子过期时调用。返回这次新记下的结果；没有新记就返回 null。
 * - neverExpires 不记
 * - skipIf 满足不记（这件事已经不需要了）
 * - 前置条件不满足记 locked，否则记 missed
 */
export function recordMiss(opportunity: Opportunity, state: GameState): TicketStub | null {
  if (opportunity.neverExpires) return null;
  if (alreadyMarked(state, opportunity.id)) return null;
  if (opportunity.skipIf && check(opportunity.skipIf, state)) return null;

  const locked = opportunity.requires ? !check(opportunity.requires, state) : false;
  const status: TicketStatus = locked ? 'locked' : 'missed';
  state.flags.push(flagOf(opportunity.id, locked ? 'locked' : 'missed'));
  return { id: opportunity.id, status, opportunity };
}

/**
 * 按 state.flags 里的先后顺序返回车票痕迹。
 * taken 对应 caught；neverExpires 的不算。
 */
export function ticketStubs(state: GameState): TicketStub[] {
  const byId = new Map(allOpportunities().map((opportunity) => [opportunity.id, opportunity]));
  const stubs: TicketStub[] = [];
  for (const flag of state.flags) {
    const match = /^opt_(.+)_(taken|missed|locked)$/.exec(flag);
    if (!match) continue;
    const id = match[1];
    const raw = match[2];
    if (!id || !raw) continue;
    const opportunity = byId.get(id);
    if (!opportunity || opportunity.neverExpires) continue;
    const status: TicketStatus = raw === 'taken' ? 'caught' : raw === 'missed' ? 'missed' : 'locked';
    stubs.push({ id, status, opportunity });
  }
  return stubs;
}

/** 只留下指定学年（stage.year 为数组时取第一个）的车票痕迹，顺序和状态不变。 */
export function stubsOfYear(state: GameState, year: number): TicketStub[] {
  return ticketStubs(state).filter((stub) => {
    const raw = stub.opportunity.stage.year;
    const stubYear = Array.isArray(raw) ? raw[0] : raw;
    return stubYear === year;
  });
}
