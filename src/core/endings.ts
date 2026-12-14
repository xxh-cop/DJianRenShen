/**
 * 结局判定：按 priority 从小到大检查，第一个满足条件的生效。
 * 纯逻辑，输入状态、输出结局，方便 Node 脚本直接调用。
 *
 * 支持：
 *   - 每个结局可指定 path（'study'|'job'|'civil'|'free'|null=任意）
 *   - 同一路线多个结局 → 按 priority 取最高
 *   - 没有 path 字段 → 对所有路线可见
 *   - 快速模式优先用 quickCondition（事件量减半，阈值略降）
 *   - fallback 结局 always=true → 兜底
 */
import { check } from './conditions';
import type { Condition, GameState } from './types';
import type { GameMode } from './mode';

export interface EndingDef {
  id: string;
  name: string;
  /** 报告顶部标题；未提供时回退 name */
  title?: string;
  /** 副标题（一句故事钩子）；未提供时回退 text 第一句 */
  subtitle?: string;
  /** 结局卡正文（报告"你的去向"板块） */
  text: string;
  /** story-v2: 三年后文案，按路线×结局取；专业补一句细节由 report.ts 拼接 */
  threeYears?: string;
  /** story-v2: 决定性节点句子，如"你赶上了夏令营" */
  deciderNode?: string;
  priority: number;
  /** 路线限定；null / 缺省 = 所有路线可见 */
  path?: 'study' | 'job' | 'civil' | 'free' | null;
  condition?: Condition;
  /** 快速模式专用阈值（事件量减半，阈值按 ×0.8 降低） */
  quickCondition?: Condition;
  /** 兜底结局：没有条件，永远命中（放在同路径最高 priority 末尾） */
  always?: boolean;
}

/** 从 state.path 读路线 flag 名 */
function pathFlagFor(path: string | undefined): string | null {
  if (!path) return null;
  return `path_${path}`;
}

/** 返回命中的结局；没有兜底时返回最后一个 */
export function resolveEnding(
  state: GameState,
  endings: EndingDef[],
  mode: GameMode = 'full',
): EndingDef {
  if (endings.length === 0) {
    throw new Error('resolveEnding: endings 不能为空');
  }
  const sorted = [...endings].sort((a, b) => a.priority - b.priority);

  for (const ending of sorted) {
    // 路线匹配：优先检查 state.path；flag 作为备用（兼容旧数据）
    if (ending.path) {
      const matchesState = state.path === ending.path;
      const matchesFlag = (state.flags ?? []).includes(pathFlagFor(ending.path) ?? '');
      if (!matchesState && !matchesFlag) continue;
    }
    if (ending.always) return ending;
    // 快速模式优先用 quickCondition
    const cond = mode === 'quick' && ending.quickCondition
      ? ending.quickCondition
      : ending.condition;
    if (cond && check(cond, state)) return ending;
  }

  return sorted[sorted.length - 1];
}

/** 辅助：结局中文路线名（报告里用） */
export const PATH_NAMES: Record<string, string> = {
  study: '深造',
  job: '就业',
  civil: '考公',
  free: '自由',
};

/** 辅助：结局中文名称（给 UI / 报告用） */
export function endingFullName(e: EndingDef): string {
  if (e.path && PATH_NAMES[e.path]) return `${PATH_NAMES[e.path]} · ${e.name}`;
  return e.name;
}
