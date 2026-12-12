import { env } from "cloudflare:workers";
import { api, bodyWithLimit, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { assertCellInsideSheet, SHEET_MIME, validCell, validSheetValue, type SheetRow } from "@/app/server/sheets";
import { ensurePages, legacyPage, pageCellKey, pageFilter, mergeFilter, pageFromQuery, requirePage, validPageDims } from "@/app/server/sheet-pages";
import { parseValidationRules, validationErrorForCell } from "@/app/sheets/sheet-rules";
import { notifyRealtime } from "@/worker/realtime";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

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
    const ruleRow = await ctx.db.prepare("SELECT validations FROM sheet_pages WHERE id = ? AND file_id = ?").bind(page.id, id).first<{ validations: string }>();
    const validations = parseValidationRules(ruleRow?.validations);
    const input = await bodyWithLimit(request, 1_048_576);
    if (!Array.isArray(input.cells) || !input.cells.length || input.cells.length > 2000) throw new HttpError(400, "导入内容须为 1–2000 个非空单元格。");
    const dims = validPageDims(input.cols, input.rows);
    const now = new Date().toISOString();
    const deduped = new Map<string, { cell: string; key: string; value: string }>();
    for (const raw of input.cells) {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "导入的单元格格式无效。");
      const item = raw as Record<string, unknown>;
      const cell = validCell(item.cell);
      assertCellInsideSheet(cell, dims.cols, dims.rows);
      const value = validSheetValue(item.value);
      const validation = validationErrorForCell(cell, value, validations);
      if (validation) throw new HttpError(400, validation);
      deduped.set(cell, { cell, key: pageCellKey(id, page.id, cell), value });
    }
    const values = [...deduped.values()];
    const cellFilter = pageFilter(id, page.id);
    const mergeWhere = mergeFilter(id, page.id);
    // 使用多行 VALUES 压缩到单次原子 batch（每句最多 20 格 = 80 个绑定参数，2000 格仅 100 条语句），防止中途失败清空原表。
    const insertStatements: D1PreparedStatement[] = [];
    for (let index = 0; index < values.length; index += 20) {
      const chunk = values.slice(index, index + 20);
      const placeholders = chunk.map(() => "(?, ?, ?, ?)").join(", ");
      const bindings: unknown[] = [];
      for (const item of chunk) bindings.push(id, item.key, item.value, now);
      insertStatements.push(
        ctx.db.prepare("INSERT OR REPLACE INTO sheet_cells (file_id, cell, value, updated_at) VALUES " + placeholders).bind(...bindings),
      );
    }
    const statements: D1PreparedStatement[] = [
      ctx.db.prepare("DELETE FROM sheet_cells WHERE file_id = ? AND " + cellFilter.where).bind(id, ...cellFilter.args),
      ctx.db.prepare("DELETE FROM sheet_merges WHERE file_id = ? AND " + mergeWhere.where).bind(id, ...mergeWhere.args),
      ctx.db.prepare("UPDATE sheet_pages SET cols = ?, rows = ?, updated_at = ? WHERE id = ? AND file_id = ?").bind(dims.cols, dims.rows, now, page.id, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
      ...insertStatements,
    ];
    if (legacyPage(id, page.id)) statements.push(ctx.db.prepare("UPDATE sheets SET cols = ?, rows = ? WHERE file_id = ?").bind(dims.cols, dims.rows, id));
    await ctx.db.batch(statements);
    await notifyRealtime(env.REALTIME, id);
    return json({ ok: true, cells: values.length, cols: dims.cols, rows: dims.rows, pageId: page.id, updatedAt: now });
  });
}
