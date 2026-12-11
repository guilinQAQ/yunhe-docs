import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable, type RouteParams } from "@/app/server/store";
import { SHEET_MIME } from "@/app/server/sheets";
import { ensurePages, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { parsePivot, pivotToJson } from "@/app/sheets/sheet-pivot";
import { notifyRealtime } from "@/worker/realtime";

export const dynamic = "force-dynamic";

export async function POST(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
    writable(ctx);
    const input = await body(request);
    const pivot = parsePivot(input);
    if (!pivot) throw new HttpError(400, "透视配置无效。");
    const sheet = await ctx.db.prepare("SELECT cols, rows FROM sheets WHERE file_id = ?").bind(id).first<{ cols: number; rows: number }>();
    if (!sheet) throw new HttpError(404, "表格不存在。");
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = requirePage(pages, pageFromQuery(request));
    const now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("UPDATE sheet_pages SET pivot = ?, updated_at = ? WHERE id = ? AND file_id = ?")
        .bind(pivotToJson(pivot), now, page.id, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
    ]);
    await notifyRealtime(env.REALTIME, id);
    return json({ pivot, pageId: page.id, updatedAt: now });
  });
}
