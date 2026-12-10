export type PivotAggregation = "sum" | "count" | "average";
export type PivotConfig = { rowIndex: number; valueIndex: number; aggregation: PivotAggregation };

function clampIndex(value: unknown, fallback: number) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 500) return fallback;
  return number;
}

export function parsePivot(value: unknown): PivotConfig | null {
  let input: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return null;
    try { input = JSON.parse(value); } catch { return null; }
  }
  if (!input || typeof input !== "object") return null;
  const object = input as Record<string, unknown>;
  const aggregation = object.aggregation === "count" || object.aggregation === "average" ? object.aggregation : "sum";
  const rowIndex = clampIndex(object.rowIndex, 0);
  const valueIndex = clampIndex(object.valueIndex, 1);
  return { rowIndex, valueIndex, aggregation };
}

export function pivotToJson(config: PivotConfig): string {
  return JSON.stringify({ rowIndex: config.rowIndex, valueIndex: config.valueIndex, aggregation: config.aggregation });
}
