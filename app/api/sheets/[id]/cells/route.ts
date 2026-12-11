import { env } from "cloudflare:workers";
import { api, bodyWithLimit, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { assertCellInsideSheet, SHEET_MIME, validCell, validSheetValue, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageCellKey, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { parseValidationRules, validationErrorForCell } from "@/app/sheets/sheet-rules";
import { notifyRealtime } from "@/worker/realtime";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, route: Params) {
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
    const ruleRow = await ctx.db.prepare("SELECT validations FROM sheet_pages WHERE id = ? AND file_id = ?").bind(page.id, id).first<{ validations: string }>();
    const validations = parseValidationRules(ruleRow?.validations);
    const input = await bodyWithLimit(request, 1_048_576);
    if (!Array.isArray(input.cells) || !input.cells.length || input.cells.length > 500) throw new HttpError(400, "一次最多写入 500 个单元格。");
    const now = new Date().toISOString();
    const values = input.cells.map((raw) => {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "单元格数据无效。");
      const item = raw as Record<string, unknown>;
      const cell = validCell(item.cell);
      assertCellInsideSheet(cell, page.cols, page.rows);
      const value = validSheetValue(item.value);
      const validation = validationErrorForCell(cell, value, validations);
      if (validation) throw new HttpError(400, validation);
      return { cell, key: pageCellKey(id, page.id, cell), value };
    });
    const statements = values.map((item) =>
      ctx.db
        .prepare(
          "INSERT INTO sheet_cells (file_id, cell, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(file_id, cell) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(id, item.key, item.value, now),
    );
    statements.push(ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id));
    statements.push(ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id));
    await ctx.db.batch(statements);
    await notifyRealtime(env.REALTIME, id);
    return json({ cells: values.map((item) => ({ cell: item.cell, value: item.value, updatedAt: now })), pageId: page.id, updatedAt: now });
  });
}
