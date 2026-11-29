/**
 * 外观计算：输入游戏状态，输出每个图层应该显示的款式。
 * 纯函数，不依赖 Phaser 与 DOM，Node 里可直接测试。
 */
import { check } from './conditions';
import type { Condition, GameState } from './types';

export const LAYERS = ['body', 'clothes', 'hair', 'face', 'fx'] as const;
export type LayerName = (typeof LAYERS)[number];
export type LayerVariants = Record<LayerName, string>;

export interface AppearanceRule {
  layer: LayerName;
  variant: string;
  /** 数值越大越优先，同一图层取第一个命中的规则 */
  priority: number;
  when?: Condition;
  always?: boolean;
}

export interface SpeedRule {
  mul: number;
  when?: Condition;
  always?: boolean;
}

export interface GrayRule {
  when: Condition;
}

export interface AppearanceData {
  rules: AppearanceRule[];
  speed: SpeedRule[];
  gray: GrayRule[];
}

export interface Appearance {
  layers: LayerVariants;
  /** 行走速度倍率，心态低时变慢 */
  speedMul: number;
  /** 道心破碎：整体变灰 */
  gray: boolean;
  /** 用于判断外观是否变化 */
  signature: string;
}

const FALLBACK: LayerVariants = {
  body: 'base',
  clothes: 'hoodie',
  hair: 'short',
  face: 'normal',
  fx: 'none',
};

export function computeAppearance(state: GameState, data: AppearanceData): Appearance {
  const layers: LayerVariants = { ...FALLBACK };
  const rules = [...data.rules].sort((a, b) => b.priority - a.priority);

  for (const layer of LAYERS) {
    const rule = rules.find(
      (item) =>
        item.layer === layer &&
        (item.always === true || (item.when !== undefined && check(item.when, state))),
    );
    if (rule) {
      layers[layer] = rule.variant;
    }
  }

  const speed = data.speed.find(
    (rule) => rule.always === true || (rule.when !== undefined && check(rule.when, state)),
  );
  const gray = data.gray.some((rule) => check(rule.when, state));

  return {
    layers,
    speedMul: speed?.mul ?? 1,
    gray,
    signature: `${LAYERS.map((layer) => layers[layer]).join('|')}|${speed?.mul ?? 1}|${gray ? 1 : 0}`,
  };
}
