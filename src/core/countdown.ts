/**
 * T15：我的毕业倒计时（纯函数，不依赖 DOM / Phaser）。
 * 玩家选择「你现在是」+「想走的路」，生成接下来 12 个月已核实的关键节点，
 * 每个节点附「现在就能做的一件事」和官方入口。
 */
import { enrollYearOf, monthsUntil, nextDate } from './reminders';
import type { KeyNodeDef } from './report';

export type CountdownStage = 'pre' | 'year1' | 'year2' | 'year3' | 'year4';
export type CountdownRoute = 'all' | 'kaoyan' | 'baoyan' | 'job' | 'gwy';

export interface CountdownItem {
  id: string;
  title: string;
  when: string;
  year: number;
  month: number;
  monthOffset: number;
  monthLabel: string;
  /** 现在就能做的一件事 */
  action: string;
  officialName: string;
  officialUrl: string | null;
}

export const COUNTDOWN_STAGES: { id: CountdownStage; label: string }[] = [
  { id: 'pre', label: '准大学生' },
  { id: 'year1', label: '大一' },
  { id: 'year2', label: '大二' },
  { id: 'year3', label: '大三' },
  { id: 'year4', label: '大四' },
];

export const COUNTDOWN_ROUTES: { id: CountdownRoute; label: string; tag: string | null }[] = [
  { id: 'all', label: '还没想好', tag: null },
  { id: 'kaoyan', label: '考研', tag: '考研' },
  { id: 'baoyan', label: '保研', tag: '保研' },
  { id: 'job', label: '就业', tag: '就业' },
  { id: 'gwy', label: '考公', tag: '考公' },
];

export interface CountdownInput {
  stage: CountdownStage;
  route: CountdownRoute;
  nodes: KeyNodeDef[];
  today?: Date;
}

/** 倒计时选项 → 年级（准大学生 0，大一～大四 1～4） */
export function gradeOf(stage: CountdownStage): 0 | 1 | 2 | 3 | 4 {
  if (stage === 'pre') return 0;
  if (stage === 'year1') return 1;
  if (stage === 'year2') return 2;
  if (stage === 'year3') return 3;
  return 4;
}

/** 生成接下来 12 个月内、已核实（verified=true）的节点列表 */
export function buildCountdown(input: CountdownInput): CountdownItem[] {
  const { stage, route, nodes } = input;
  const today = input.today ?? new Date();
  const enrollYear = enrollYearOf(gradeOf(stage), today);
  const routeTag = COUNTDOWN_ROUTES.find((r) => r.id === route)?.tag ?? null;
  const items: CountdownItem[] = [];

  for (const node of nodes) {
    if (!node.verified) continue;
    if (!node.remind) continue;
    const next = nextDate(node.remind, enrollYear, today);
    if (!next) continue;
    const diff = monthsUntil(next, today);
    if (diff < 0 || diff > 12) continue;
    if (routeTag !== null) {
      const hit = node.tags.includes(routeTag) || node.tags.includes('通用');
      if (!hit) continue;
    }
    const domain = node.official?.domain?.trim() ?? '';
    const relative = diff === 0 ? '这个月' : `${diff} 个月后`;
    items.push({
      id: node.id,
      title: node.title,
      when: node.when,
      year: next.year,
      month: next.month,
      monthOffset: diff,
      monthLabel: `${next.year} 年 ${next.month} 月 · ${relative}`,
      action: node.prepare,
      officialName: node.official?.name ?? '',
      officialUrl: domain ? `https://${domain}` : null,
    });
  }

  items.sort((a, b) => {
    if (a.monthOffset !== b.monthOffset) return a.monthOffset - b.monthOffset;
    return a.id.localeCompare(b.id);
  });
  return items;
}
