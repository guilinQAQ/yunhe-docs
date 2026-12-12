import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { assertCellInsideSheet, SHEET_MIME, validCell, validStyle, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageCellKey, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { notifyRealtime } from "@/worker/realtime";
import { chunkArray } from "@/app/server/sql-chunks";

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
    const input = await body(request);
    if (!Array.isArray(input.cells) || !input.cells.length || input.cells.length > 100) throw new HttpError(400, "一次最多设置 100 个单元格的格式。");
    const now = new Date().toISOString();
    const rows = input.cells.map((raw) => {
      if (!raw || typeof raw !== "object") throw new HttpError(400, "单元格格式无效。");
      const item = raw as Record<string, unknown>;
      const cell = validCell(item.cell);
      assertCellInsideSheet(cell, page.cols, page.rows);
      return { cell, key: pageCellKey(id, page.id, cell), style: validStyle(item) };
    });
    type ExistingStyleRow = { cell: string; bold: number; italic: number; color: string | null; background: string | null; align: string; numberFormat: string; border: number };
    const current = new Map<string, ExistingStyleRow>();
    for (const batch of chunkArray(rows.map((row) => row.key), 50)) {
      const existing = await ctx.db
        .prepare(
          "SELECT cell, bold, italic, color, background, align, number_format AS numberFormat, border FROM sheet_cells WHERE file_id = ? AND cell IN (" +
            batch.map(() => "?").join(",") +
            ")",
        )
        .bind(id, ...batch)
        .all<ExistingStyleRow>();
      for (const row of existing.results) current.set(row.cell, row);
    }
    const statements = rows.map(({ key, style }) => {
      const base = current.get(key);
      const bold = style.bold ?? Boolean(base?.bold);
      const italic = style.italic ?? Boolean(base?.italic);
      const color = "color" in style ? style.color : base?.color ?? null;
      const background = "background" in style ? style.background : base?.background ?? null;
      const align = style.align ?? base?.align ?? "left";
      const numberFormat = style.numberFormat ?? base?.numberFormat ?? "general";
      const border = style.border ?? Boolean(base?.border);
      return ctx.db.prepare(
        "INSERT INTO sheet_cells (file_id, cell, value, bold, italic, color, background, align, number_format, border, updated_at) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(file_id, cell) DO UPDATE SET bold = excluded.bold, italic = excluded.italic, color = excluded.color, background = excluded.background, align = excluded.align, number_format = excluded.number_format, border = excluded.border, updated_at = excluded.updated_at"
      ).bind(id, key, bold ? 1 : 0, italic ? 1 : 0, color, background, align, numberFormat, border ? 1 : 0, now);
    });
    statements.push(ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id));
    statements.push(ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id));
    await ctx.db.batch(statements);
    await notifyRealtime(env.REALTIME, id);
    return json({
      cells: rows.map(({ cell, key, style }) => {
        const base = current.get(key);
        return {
          cell,
          bold: style.bold ?? Boolean(base?.bold),
          italic: style.italic ?? Boolean(base?.italic),
          color: "color" in style ? style.color : base?.color ?? null,
          background: "background" in style ? style.background : base?.background ?? null,
          align: style.align ?? base?.align ?? "left",
          numberFormat: style.numberFormat ?? base?.numberFormat ?? "general",
          border: style.border ?? Boolean(base?.border),
          updatedAt: now,
        };
      }),
      pageId: page.id,
      updatedAt: now,
    });
  });
}
