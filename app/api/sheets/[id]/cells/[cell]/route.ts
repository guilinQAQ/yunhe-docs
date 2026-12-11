import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { assertCellInsideSheet, SHEET_MIME, validCell, validSheetValue, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageCellKey, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { parseValidationRules, validationErrorForCell } from "@/app/sheets/sheet-rules";
import { notifyRealtime } from "@/worker/realtime";

type CellParams = { params: Promise<{ id: string; cell: string }> };
export const dynamic = "force-dynamic";

export async function PUT(request: Request, route: CellParams) {
  return api(async () => {
    mutation(request);
    const { id, cell: rawCell } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
    writable(ctx);
    const sheet = await ctx.db.prepare("SELECT cols, rows, updated_at FROM sheets WHERE file_id = ?").bind(id).first<SheetRow>();
    if (!sheet) throw new HttpError(404, "表格不存在或你没有访问权限。");
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = requirePage(pages, pageFromQuery(request));
    const ruleRow = await ctx.db.prepare("SELECT validations FROM sheet_pages WHERE id = ? AND file_id = ?").bind(page.id, id).first<{ validations: string }>();
    const validations = parseValidationRules(ruleRow?.validations);
    const cell = validCell(rawCell);
    assertCellInsideSheet(cell, page.cols, page.rows);
    const input = await body(request);
    if (!("value" in input)) throw new HttpError(400, "请提供单元格内容。");
    const value = validSheetValue(input.value);
    const validation = validationErrorForCell(cell, value, validations);
    if (validation) throw new HttpError(400, validation);
    const now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("INSERT INTO sheet_cells (file_id, cell, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(file_id, cell) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .bind(id, pageCellKey(id, page.id, cell), value, now),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
    ]);
    await notifyRealtime(env.REALTIME, id);
    return json({ cell, value, updatedAt: now, pageId: page.id });
  });
}
