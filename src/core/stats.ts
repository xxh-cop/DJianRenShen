/** 描述统计：纯逻辑，模拟脚本与测试共用。 */

/**
 * 线性插值百分位数（与常见表格软件的 PERCENTILE.INC 一致）。
 * p 取 0～1；空数组返回 0，不修改输入数组。
 */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const ratio = Math.min(1, Math.max(0, p));
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export interface Distribution {
  mean: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
}

export function distribution(values: readonly number[]): Distribution {
  if (values.length === 0) return { mean: 0, p50: 0, p90: 0, min: 0, max: 0 };
  const sum = values.reduce((total, value) => total + value, 0);
  return {
    mean: sum / values.length,
    p50: percentile(values, 0.5),
    p90: percentile(values, 0.9),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}
