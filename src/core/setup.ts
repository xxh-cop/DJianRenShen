/**
 * 开局设置：把 majors.json / traits.json 的数据转成初始状态。
 * 纯逻辑，不依赖 Phaser 与 DOM。
 */
import { RNG } from './rng';
import { applyModifier, createBaseState } from './state';
import type { GameMode } from './mode';
import type { AttrKey, GameState, MajorKey } from './types';

export interface MajorDef {
  id: MajorKey;
  name: string;
  desc: string;
  attrs?: Partial<Record<AttrKey, number>>;
  money?: number;
}

export interface TraitDef {
  id: string;
  name: string;
  desc: string;
  attrs?: Partial<Record<AttrKey, number>>;
  money?: number;
  flags?: string[];
}

export interface SetupInput {
  major: MajorDef;
  trait: TraitDef;
  gender: string;
  name: string;
  seed: number;
  mode?: GameMode;
}

/** 用种子抽一支开局签，同一个种子结果固定 */
export function drawTrait(traits: TraitDef[], seed: number): TraitDef {
  if (traits.length === 0) {
    throw new Error('drawTrait: traits 不能为空');
  }
  return new RNG(seed ^ 0x5bf03635).pick(traits);
}

/** 根据设置生成初始状态 */
export function createSetupState(input: SetupInput): GameState {
  const state = createBaseState(
    input.major.id,
    input.trait.id,
    input.gender,
    input.name,
    input.seed,
  );

  applyModifier(state, { attrs: input.major.attrs, money: input.major.money });
  applyModifier(state, { attrs: input.trait.attrs, money: input.trait.money });

  state.mode = input.mode ?? 'full';

  for (const flag of input.trait.flags ?? []) {
    if (!state.flags.includes(flag)) {
      state.flags.push(flag);
    }
  }

  return state;
}
