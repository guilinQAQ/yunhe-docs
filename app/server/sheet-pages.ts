import { HttpError } from "./store";
import { cellPosition, SHEET_DEFAULT_COLS, SHEET_DEFAULT_ROWS, SHEET_MAX_COLS, SHEET_MAX_ROWS, SHEET_MIN_COLS, SHEET_MIN_ROWS } from "./sheets";

export type SheetPage = { id: string; name: string; cols: number; rows: number };
export type SheetPageRow = { id: string; name: string; cols: number; rows: number; position: number };
export const MAX_SHEET_PAGES = 20;

function validDim(value: unknown, min: number, max: number, label: string) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new HttpError(400, label + "须为 " + min + "–" + max + " 之间的整数。");
  return number;
}

export function validPageName(value: unknown, fallback?: string): string {
  const name = String(value ?? fallback ?? "").trim().normalize("NFC");
  if (!name || name.length > 40 || /[\x00-\x1f\x7f/\\]/.test(name)) throw new HttpError(400, "工作表名称须为 1–40 个字符，且不能包含斜杠或控制字符。");
  return name;
}

export function validPageDims(cols: unknown, rows: unknown): { cols: number; rows: number } {
  return { cols: validDim(cols, SHEET_MIN_COLS, SHEET_MAX_COLS, "列数"), rows: validDim(rows, SHEET_MIN_ROWS, SHEET_MAX_ROWS, "行数") };
}

export async function ensurePages(db: D1Database, fileId: string, cols = SHEET_DEFAULT_COLS, rows = SHEET_DEFAULT_ROWS): Promise<SheetPage[]> {
  let result = await db.prepare("SELECT id, name, cols, rows, position FROM sheet_pages WHERE file_id = ? ORDER BY position, rowid").bind(fileId).all<SheetPageRow>();
  if (!result.results.length) {
    const now = new Date().toISOString();
    await db.prepare("INSERT OR IGNORE INTO sheet_pages (id, file_id, name, position, cols, rows, updated_at) VALUES (?, ?, 'Sheet1', 0, ?, ?, ?)")
      .bind(fileId, fileId, cols, rows, now).run();
    result = await db.prepare("SELECT id, name, cols, rows, position FROM sheet_pages WHERE file_id = ? ORDER BY position, rowid").bind(fileId).all<SheetPageRow>();
  }
  return result.results.map((row) => ({ id: row.id, name: row.name, cols: row.cols, rows: row.rows }));
}

export function pickPage(pages: SheetPage[], requested?: string | null): SheetPage {
  if (!requested) return pages[0];
  return pages.find((page) => page.id === requested) || pages[0];
}

export function requirePage(pages: SheetPage[], requested?: string | null): SheetPage {
  if (!requested) return pages[0];
  const found = pages.find((page) => page.id === requested);
  if (!found) throw new HttpError(404, "当前工作表已被删除，请切换到其他工作表。");
  return found;
}

export function pageFromQuery(request: Request): string | null {
  const value = new URL(request.url).searchParams.get("page");
  return value && value.length <= 80 ? value : null;
}

export function legacyPage(fileId: string, pageId: string): boolean {
  return fileId === pageId;
}

export function pageCellKey(fileId: string, pageId: string, cell: string): string {
  return legacyPage(fileId, pageId) ? cell : pageId + "!" + cell;
}

export function stripPageCell(fileId: string, pageId: string, key: string): string | null {
  if (legacyPage(fileId, pageId)) return key.includes("!") ? null : key;
  const prefix = pageId + "!";
  return key.startsWith(prefix) ? key.slice(prefix.length) : null;
}

export function pageFilter(fileId: string, pageId: string): { where: string; args: string[] } {
  return legacyPage(fileId, pageId)
    ? { where: "cell NOT LIKE '%!%'", args: [] }
    : { where: "cell LIKE ?", args: [pageId + "!%"] };
}

export function mergeFilter(fileId: string, pageId: string): { where: string; args: string[] } {
  return legacyPage(fileId, pageId)
    ? { where: "start_cell NOT LIKE '%!%'", args: [] }
    : { where: "start_cell LIKE ?", args: [pageId + "!%"] };
}

export function outOfBoundsMergeKeys(
  merges: { start_cell: string; end_cell: string }[],
  fileId: string,
  pageId: string,
  cols: number,
  rows: number,
): string[] {
  const keys: string[] = [];
  for (const row of merges) {
    const startRef = stripPageCell(fileId, pageId, row.start_cell);
    const endRef = stripPageCell(fileId, pageId, row.end_cell);
    if (startRef === null || endRef === null) continue;
    try {
      const a = cellPosition(startRef);
      const b = cellPosition(endRef);
      if (Math.max(a.col, b.col) > cols || Math.max(a.row, b.row) > rows) {
        keys.push(row.start_cell);
      }
    } catch {
      keys.push(row.start_cell);
    }
  }
  return keys;
}

export async function pruneOutOfBoundsMergesStatements(
  db: D1Database,
  fileId: string,
  pageId: string,
  cols: number,
  rows: number,
): Promise<D1PreparedStatement[]> {
  const filter = mergeFilter(fileId, pageId);
  const existing = await db
    .prepare("SELECT start_cell, end_cell FROM sheet_merges WHERE file_id = ? AND " + filter.where)
    .bind(fileId, ...filter.args)
    .all<{ start_cell: string; end_cell: string }>();
  const stale = outOfBoundsMergeKeys(existing.results, fileId, pageId, cols, rows);
  return stale.map((startKey) =>
    db.prepare("DELETE FROM sheet_merges WHERE file_id = ? AND start_cell = ?").bind(fileId, startKey),
  );
}
