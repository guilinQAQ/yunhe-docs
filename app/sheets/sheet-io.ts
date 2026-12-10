import * as XLSX from "xlsx";
import { cellName, displayValue } from "./formula";

type CellLike = { value: string } | undefined;
type CellMap = Record<string, CellLike>;

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(name: string) {
  return (name || "表格").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 80) || "表格";
}

function sheetMatrix(cols: number, rows: number, cells: CellMap) {
  const lookup = (cell: string) => cells[cell]?.value;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_, col) => {
    const cell = cellName(col, row);
    const raw = cells[cell]?.value ?? "";
    return raw.startsWith("=") ? displayValue(cell, raw, lookup) : raw;
  }));
}

export function downloadSheetExcel(name: string, cols: number, rows: number, cells: CellMap) {
  const sheet = XLSX.utils.aoa_to_sheet(sheetMatrix(cols, rows, cells));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Sheet1");
  const data = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  download(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), safeFilename(name) + ".xlsx");
}

export function downloadSheetCsv(name: string, cols: number, rows: number, cells: CellMap) {
  const sheet = XLSX.utils.aoa_to_sheet(sheetMatrix(cols, rows, cells));
  const csv = XLSX.utils.sheet_to_csv(sheet);
  download(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }), safeFilename(name) + ".csv");
}

export type ParsedSheet = { rows: number; cols: number; cells: { cell: string; value: string }[] };

export async function parseSheetFile(file: File): Promise<ParsedSheet> {
  const data = await file.arrayBuffer();
  const book = XLSX.read(data, { type: "array" });
  const first = book.Sheets[book.SheetNames[0]];
  if (!first) throw new Error("文件里没有工作表。");
  const aoa = XLSX.utils.sheet_to_json(first, { header: 1, raw: false, defval: "" }) as unknown[][];
  const cells: { cell: string; value: string }[] = [];
  let maxCol = 0;
  aoa.forEach((row, rowIndex) => {
    if (rowIndex >= 200) return;
    row.forEach((value, colIndex) => {
      if (colIndex >= 26) return;
      const text = value === null || value === undefined ? "" : String(value);
      if (!text) return;
      cells.push({ cell: cellName(colIndex, rowIndex), value: text.slice(0, 4000) });
      maxCol = Math.max(maxCol, colIndex + 1);
    });
  });
  const rows = Math.min(200, Math.max(5, aoa.length));
  const cols = Math.min(26, Math.max(4, maxCol));
  if (!cells.length) throw new Error("这张表里没有可导入的内容。");
  return { rows, cols, cells };
}
