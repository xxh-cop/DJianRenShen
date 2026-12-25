/**
 * 建议卡：按玩家状态筛选，保证一张专业卡 + 一张心态 / 生活卡，
 * 同一类别最多 2 张，总数 3～5 张。纯逻辑，不依赖 Phaser / DOM。
 */
import { check } from './conditions';
import { usesMoney } from './titles';
import type { Condition, GameState } from './types';

export const ADVICE_CATEGORIES = [
  'major',
  'career',
  'mood',
  'life',
  'social',
  'safety',
  'love',
] as const;

export type AdviceCategory = (typeof ADVICE_CATEGORIES)[number];

export interface AdviceCard {
  id: string;
  category: AdviceCategory;
  /** 一句话建议 */
  advice: string;
  /** 现实中怎么做 */
  how: string;
  /** 校园里可以找谁 */
  where: string;
  condition?: Condition;
  /** 越小越优先，默认 50 */
  priority?: number;
}

const MAX_PER_CATEGORY = 2;
const MAX_CARDS = 5;
const MIN_CARDS = 3;

function priorityOf(card: AdviceCard): number {
  return card.priority ?? 50;
}

/** 按状态筛选建议卡：先保证专业卡与心态 / 生活卡，再按优先级补足 */
export function resolveAdvice(
  state: GameState,
  cards: AdviceCard[],
  limit = MAX_CARDS,
): AdviceCard[] {
  const sorted = [...cards].sort((a, b) => priorityOf(a) - priorityOf(b) || a.id.localeCompare(b.id));
  const quick = state.mode === 'quick';
  const skipMoney = (card: AdviceCard): boolean => quick && usesMoney(card.condition);
  const eligible = sorted.filter((card) => !skipMoney(card) && (card.condition ? check(card.condition, state) : true));

  const picked: AdviceCard[] = [];
  const categoryCount: Partial<Record<AdviceCategory, number>> = {};

  const add = (card: AdviceCard): boolean => {
    if (picked.length >= Math.min(limit, MAX_CARDS)) return false;
    if (picked.some((item) => item.id === card.id)) return false;
    if ((categoryCount[card.category] ?? 0) >= MAX_PER_CATEGORY) return false;
    picked.push(card);
    categoryCount[card.category] = (categoryCount[card.category] ?? 0) + 1;
    return true;
  };

  // 1. 一张专业卡
  const majorCard = eligible.find((card) => card.category === 'major');
  if (majorCard) add(majorCard);

  // 2. 一张心态或生活卡
  const moodCard = eligible.find(
    (card) => card.category === 'mood' || card.category === 'life',
  );
  if (moodCard) add(moodCard);

  // 3. 其余按优先级补足
  for (const card of eligible) {
    if (picked.length >= Math.min(limit, MAX_CARDS)) break;
    add(card);
  }

  // 4. 极端情况下数量不足（例如数据缺卡），放宽条件补到下限
  if (picked.length < MIN_CARDS) {
    for (const card of sorted) {
      if (picked.length >= MIN_CARDS) break;
      if (skipMoney(card)) continue;
      add(card);
    }
  }

  return picked;
}
