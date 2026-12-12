// 表格展示层公式：只读展示时计算，编辑框始终显示原始文本。
// 支持 =SUM / AVERAGE / MAX / MIN / COUNT（单个单元格或 A1:B3 区域，可逗号分隔多个区域）。
export type FormulaLookup = (cell: string) => string | undefined;

const CELL_REF = /^([A-Za-z]{1,2})([1-9]|[1-9][0-9]|1[0-9]{2}|200)$/;
const FORMULA = /^\s*=\s*([A-Za-z]+)\s*\((.*)\)\s*$/;
const FUNCTIONS = new Set(["SUM", "AVERAGE", "MAX", "MIN", "COUNT"]);

export function columnLabel(index: number): string {
  let label = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

export function cellName(col: number, row: number): string {
  return columnLabel(col) + String(row + 1);
}

function parseRef(text: string): string | null {
  const match = CELL_REF.exec(text.trim());
  if (!match) return null;
  return match[1].toUpperCase() + String(Number(match[2]));
}

const MAX_FORMULA_CELLS = 5_000;

function rangeCells(argument: string, budget: { remaining: number }): string[] | null {
  const parts = argument.split(":");
  if (parts.length === 1) {
    const ref = parseRef(parts[0]);
    if (!ref) return null;
    budget.remaining -= 1;
    return budget.remaining >= 0 ? [ref] : null;
  }
  if (parts.length !== 2) return null;
  const start = parseRef(parts[0]);
  const end = parseRef(parts[1]);
  if (!start || !end) return null;
  const startMatch = CELL_REF.exec(start)!;
  const endMatch = CELL_REF.exec(end)!;
  const startCol = columnLabelIndex(startMatch[1]);
  const endCol = columnLabelIndex(endMatch[1]);
  const startRow = Number(startMatch[2]);
  const endRow = Number(endMatch[2]);
  if (startCol > endCol || startRow > endRow) return null;
  const total = (endRow - startRow + 1) * (endCol - startCol + 1);
  if (total > budget.remaining) return null;
  budget.remaining -= total;
  const cells: string[] = [];
  for (let row = startRow; row <= endRow; row += 1) {
    for (let col = startCol; col <= endCol; col += 1) {
      cells.push(columnLabel(col - 1) + String(row));
    }
  }
  return cells;
}

function columnLabelIndex(label: string): number {
  let index = 0;
  for (const char of label.toUpperCase()) index = index * 26 + char.charCodeAt(0) - 64;
  return index;
}

function numeric(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function resolveCell(
  cell: string,
  lookup: FormulaLookup,
  visiting: Set<string>,
  cache: Map<string, number | null>,
  budget: { remaining: number },
): number | null {
  if (cache.has(cell)) return cache.get(cell) ?? null;
  if (visiting.has(cell) || budget.remaining <= 0) return null;
  const raw = lookup(cell);
  if (raw === undefined || raw.trim() === "") {
    cache.set(cell, null);
    return null;
  }
  if (raw.trim().startsWith("=")) {
    visiting.add(cell);
    const result = evaluateFormula(raw, lookup, visiting, cache, budget);
    visiting.delete(cell);
    const normalized = result === null || Number.isNaN(result) ? null : result;
    if (budget.remaining > 0) cache.set(cell, normalized);
    return normalized;
  }
  const value = numeric(raw);
  cache.set(cell, value);
  return value;
}

function evaluateFormula(
  raw: string,
  lookup: FormulaLookup,
  visiting: Set<string>,
  cache: Map<string, number | null>,
  budget: { remaining: number },
): number | null {
  const match = FORMULA.exec(raw);
  if (!match) return null;
  const name = match[1].toUpperCase();
  if (!FUNCTIONS.has(name)) return null;
  const argumentText = match[2].trim();
  if (!argumentText) return null;
  const refs: string[] = [];
  for (const argument of argumentText.split(",")) {
    const cells = rangeCells(argument.trim(), budget);
    if (!cells) return null;
    for (const ref of cells) refs.push(ref);
  }
  const numbers: number[] = [];
  for (const cell of refs) {
    const value = resolveCell(cell, lookup, visiting, cache, budget);
    if (value !== null) numbers.push(value);
  }
  switch (name) {
    case "SUM": {
      let sum = 0;
      for (const value of numbers) sum += value;
      return sum;
    }
    case "AVERAGE": {
      if (!numbers.length) return Number.NaN;
      let sum = 0;
      for (const value of numbers) sum += value;
      return sum / numbers.length;
    }
    case "MAX": {
      if (!numbers.length) return 0;
      let best = numbers[0];
      for (let i = 1; i < numbers.length; i += 1) if (numbers[i] > best) best = numbers[i];
      return best;
    }
    case "MIN": {
      if (!numbers.length) return 0;
      let best = numbers[0];
      for (let i = 1; i < numbers.length; i += 1) if (numbers[i] < best) best = numbers[i];
      return best;
    }
    case "COUNT":
      return numbers.length;
    default:
      return null;
  }
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "#NUM!";
  if (Object.is(value, -0)) return "0";
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(10)));
}

/** 只读展示值：普通文本原样显示；合法公式显示计算结果；非法公式显示原文本。 */
export function displayValue(
  cell: string,
  raw: string,
  lookup: FormulaLookup,
  cache: Map<string, number | null> = new Map(),
): string {
  if (!raw.startsWith("=")) return raw;
  const visiting = new Set<string>([cell]);
  const result = evaluateFormula(raw, lookup, visiting, cache, { remaining: MAX_FORMULA_CELLS });
  if (result === null) return raw;
  if (Number.isNaN(result)) return "#DIV/0!";
  return formatNumber(result);
}

export type CellNumberFormat = "general" | "number" | "percent" | "currency";

/** 展示层数字格式：只改变显示，不改变单元格原始值。 */
export function formatCellDisplay(value: string, format: CellNumberFormat = "general"): string {
  if (format === "general") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  const number = Number(trimmed.replace(/,/g, ""));
  if (!Number.isFinite(number)) return value;
  if (format === "percent") return (number * 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + "%";
  if (format === "currency") return "¥" + number.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return number.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}
