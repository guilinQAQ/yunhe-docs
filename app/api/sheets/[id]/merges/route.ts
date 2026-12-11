import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { SHEET_MIME, validRange, type SheetRange, type SheetRow } from "@/app/server/sheets";
import { ensurePages, mergeFilter, pageCellKey, pageFromQuery, requirePage, stripPageCell, type SheetPage } from "@/app/server/sheet-pages";
import { notifyRealtime } from "@/worker/realtime";

type Params = { params: Promise<{ id: string }> };
type MergeRow = { start_cell: string; end_cell: string };
export const dynamic = "force-dynamic";

function overlaps(a: SheetRange, b: SheetRange) {
  return !(a.endCol < b.startCol || b.endCol < a.startCol || a.endRow < b.startRow || b.endRow < a.startRow);
}
function rangeOf(row: MergeRow, cols: number, rows: number): SheetRange {
  return validRange(row.start_cell, row.end_cell, cols, rows, 4000);
}
async function listMerges(ctx: Awaited<ReturnType<typeof context>>, id: string, page: SheetPage) {
  const filter = mergeFilter(id, page.id);
  const rows = await ctx.db.prepare("SELECT start_cell, end_cell FROM sheet_merges WHERE file_id = ? AND " + filter.where + " ORDER BY start_cell")
    .bind(id, ...filter.args).all<MergeRow>();
  return rows.results.map((row) => ({ start: stripPageCell(id, page.id, row.start_cell) || row.start_cell, end: stripPageCell(id, page.id, row.end_cell) || row.end_cell }));
}

export async function POST(request: Request, route: Params) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
    writable(ctx);
    const sheet = await ctx.db.prepare("SELECT cols, rows, updated_at FROM sheets WHERE file_id = ?").bind(id).first<SheetRow>();
    if (!sheet) throw new HttpError(404, "表格不存在或你没有访问权限。");
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = requirePage(pages, pageFromQuery(request));
    const input = await body(request);
    if (typeof input.merge !== "boolean") throw new HttpError(400, "请指定合并还是取消合并。");
    const target = validRange(input.start, input.end, page.cols, page.rows, 200);
    const now = new Date().toISOString();
    const current = await listMerges(ctx, id, page);
    const ranges = current.map((row) => ({ row, range: rangeOf({ start_cell: row.start, end_cell: row.end }, page.cols, page.rows) }));
    const startKey = pageCellKey(id, page.id, target.start);
    if (input.merge) {
      if ((target.endCol - target.startCol + 1) * (target.endRow - target.startRow + 1) < 2) throw new HttpError(400, "合并至少需要选择两个单元格。");
      if (ranges.some(({ row, range }) => overlaps(target, range) && row.start !== target.start)) throw new HttpError(409, "选区与已有合并区域重叠，请先取消合并。");
      await ctx.db.batch([
        ctx.db.prepare("INSERT INTO sheet_merges (file_id, start_cell, end_cell, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(file_id, start_cell) DO UPDATE SET end_cell = excluded.end_cell, created_at = excluded.created_at")
          .bind(id, startKey, pageCellKey(id, page.id, target.end), now),
        ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
        ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
      ]);
    } else {
      const hit = ranges.find(({ range }) => overlaps(target, range));
      if (!hit) throw new HttpError(404, "选区内没有已合并的单元格。");
      await ctx.db.batch([
        ctx.db.prepare("DELETE FROM sheet_merges WHERE file_id = ? AND start_cell = ?").bind(id, pageCellKey(id, page.id, hit.row.start)),
        ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
        ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
      ]);
    }
    await notifyRealtime(env.REALTIME, id);
    return json({ merges: await listMerges(ctx, id, page), pageId: page.id, updatedAt: now });
  });
}
