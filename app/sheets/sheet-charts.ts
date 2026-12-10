import { validRuleRange } from "./sheet-rules";
export type SheetChartType = "bar" | "line" | "pie";
export type SheetChart = { id: string; title: string; type: SheetChartType; range: string };
const TYPES: SheetChartType[] = ["bar", "line", "pie"];

export function sanitizeCharts(input: unknown): SheetChart[] {
  if (!Array.isArray(input)) throw new Error("图表配置无效。");
  if (input.length > 20) throw new Error("最多 20 个图表。");
  return input.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error("图表配置无效。");
    const item = raw as Record<string, unknown>;
    const type = String(item.type || "") as SheetChartType;
    if (!TYPES.includes(type)) throw new Error("图表类型无效。");
    const title = String(item.title || "图表 " + (index + 1)).trim().slice(0, 60);
    return { id: typeof item.id === "string" && item.id.length <= 80 ? item.id : "chart_" + index, title: title || "图表 " + (index + 1), type, range: validRuleRange(item.range) };
  });
}

export function parseCharts(raw: unknown): SheetChart[] {
  if (typeof raw !== "string" || !raw) return [];
  try { return sanitizeCharts(JSON.parse(raw)); } catch { return []; }
}

export function chartRangePoints(range: string) {
  const [start, end = start] = range.toUpperCase().split(":");
  const parse = (cell: string) => {
    const match = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/.exec(cell);
    if (!match) return null;
    let col = 0;
    for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
    return { col, row: Number(match[2]) };
  };
  const a = parse(start), b = parse(end);
  if (!a || !b) return { startCol: 0, startRow: 0, endCol: 0, endRow: 0, cells: [] as string[] };
  const startCol = Math.min(a.col, b.col), endCol = Math.max(a.col, b.col), startRow = Math.min(a.row, b.row), endRow = Math.max(a.row, b.row);
  return { startCol, startRow, endCol, endRow, cells: [] };
}
