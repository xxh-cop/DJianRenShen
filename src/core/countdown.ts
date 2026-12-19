/**
 * T15：我的毕业倒计时（纯函数，不依赖 DOM / Phaser）。
 * 玩家选择「你现在是」+「想走的路」，生成接下来 12 个月已核实的关键节点，
 * 每个节点附「现在就能做的一件事」和官方入口。
 */
import type { KeyNodeDef } from './report';

export type CountdownStage = 'pre' | 'year1' | 'year2' | 'year3' | 'year4';
export type CountdownRoute = 'all' | 'kaoyan' | 'baoyan' | 'job' | 'gwy';

export interface CountdownItem {
  id: string;
  title: string;
  when: string;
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

/** 距「大一上 9 月」的月数偏移 */
const STAGE_OFFSET: Record<string, number> = {
  '大一上': 0,
  '大一下': 5,
  '大二上': 12,
  '大二下': 17,
  '大二暑假': 22,
  '大三上': 24,
  '大三下': 29,
  '大三暑假': 34,
  '大四上': 36,
  '大四下': 41,
};

/** 玩家当前所处月份（距大一上 9 月的月数） */
const STAGE_NOW: Record<CountdownStage, number> = {
  pre: 0,
  year1: 0,
  year2: 12,
  year3: 24,
  year4: 36,
};

export interface CountdownInput {
  stage: CountdownStage;
  route: CountdownRoute;
  nodes: KeyNodeDef[];
}

/** 生成接下来 12 个月内、已核实（verified=true）的节点列表 */
export function buildCountdown(input: CountdownInput): CountdownItem[] {
  const { stage, route, nodes } = input;
  const now = STAGE_NOW[stage];
  const routeTag = COUNTDOWN_ROUTES.find((r) => r.id === route)?.tag ?? null;
  const items: CountdownItem[] = [];

  for (const node of nodes) {
    if (!node.verified) continue;
    const stageOffset = STAGE_OFFSET[node.stage];
    if (stageOffset === undefined) continue;
    const diff = stageOffset - now;
    if (diff < 0 || diff > 12) continue;
    if (routeTag !== null) {
      const hit = node.tags.includes(routeTag) || node.tags.includes('通用');
      if (!hit) continue;
    }
    const domain = node.official?.domain?.trim() ?? '';
    items.push({
      id: node.id,
      title: node.title,
      when: node.when,
      monthOffset: diff,
      monthLabel: diff === 0 ? '这个月' : diff === 1 ? '1 个月后' : `${diff} 个月后`,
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
