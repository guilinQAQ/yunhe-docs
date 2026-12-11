import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { SHEET_MIME, validRange, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { sanitizeCharts } from "@/app/sheets/sheet-charts";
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
    const input = await body(request);
    let charts;
    try { charts = sanitizeCharts(input.charts); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "图表配置无效。"); }
    for (const chart of charts) {
      const [start, end = start] = chart.range.split(":");
      validRange(start, end, page.cols, page.rows, 4000);
    }
    const now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("UPDATE sheet_pages SET charts = ?, updated_at = ? WHERE id = ? AND file_id = ?").bind(JSON.stringify(charts), now, page.id, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
    ]);
    await notifyRealtime(env.REALTIME, id);
    return json({ charts, pageId: page.id, updatedAt: now });
  });
}
