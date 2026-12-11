export type PivotAggregation = "sum" | "count" | "average";
export type PivotConfig = { rowIndex: number; valueIndex: number; aggregation: PivotAggregation };
export type PivotRowResult = { label: string; value: number };

function clampIndex(value: unknown, fallback: number) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 500) return fallback;
  return number;
}

export function parsePivot(value: unknown): PivotConfig | null {
  let input: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return null;
    try {
      input = JSON.parse(value);
    } catch {
      return null;
    }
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

export function parseNumericDisplay(value: string | undefined): number | null {
  const raw = (value ?? "").trim().replace(/^[¥￥$]\s*/, "").replace(/,/g, "").replace(/%$/, "");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

export function computePivotRows(
  rows: string[][],
  rowIndex: number,
  valueIndex: number,
  aggregation: PivotAggregation,
): PivotRowResult[] {
  const map = new Map<string, { sum: number; count: number; nonEmpty: number }>();
  for (const row of rows) {
    const key = row[rowIndex] ?? "";
    const cellText = (row[valueIndex] ?? "").trim();
    if (!key.trim() && !cellText) continue;
    const item = map.get(key) || { sum: 0, count: 0, nonEmpty: 0 };
    if (cellText || key.trim()) {
      item.count += cellText ? 1 : 0;
    }
    const number = parseNumericDisplay(cellText);
    if (number !== null) {
      item.sum += number;
      item.nonEmpty += 1;
    }
    map.set(key, item);
  }
  return [...map.entries()]
    .map(([label, item]) => ({
      label,
      value:
        aggregation === "count"
          ? item.count
          : aggregation === "average"
            ? item.nonEmpty
              ? item.sum / item.nonEmpty
              : 0
            : item.sum,
    }))
    .sort((a, b) => b.value - a.value);
}
