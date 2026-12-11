import { env } from "cloudflare:workers";
import { api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { SHEET_MIME, validRange, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageFromQuery, requirePage } from "@/app/server/sheet-pages";
import { parseConditionalRules, parseValidationRules, sanitizeConditionalRules, sanitizeValidationRules } from "@/app/sheets/sheet-rules";
import { notifyRealtime } from "@/worker/realtime";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

function checkRanges(rules: { range: string }[], cols: number, rows: number) {
  for (const rule of rules) {
    const [start, end = start] = rule.range.split(":");
    validRange(start, end, cols, rows, 4000);
  }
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
    const type = String(input.type || "");
    if (type !== "conditional" && type !== "validations") throw new HttpError(400, "规则类型无效。");
    let conditional = parseConditionalRules((await ctx.db.prepare("SELECT conditional FROM sheet_pages WHERE id = ? AND file_id = ?").bind(page.id, id).first<{ conditional: string }>())?.conditional);
    let validations = parseValidationRules((await ctx.db.prepare("SELECT validations FROM sheet_pages WHERE id = ? AND file_id = ?").bind(page.id, id).first<{ validations: string }>())?.validations);
    try {
      if (type === "conditional") {
        conditional = sanitizeConditionalRules(input.rules);
        checkRanges(conditional, page.cols, page.rows);
      } else {
        validations = sanitizeValidationRules(input.rules);
        checkRanges(validations, page.cols, page.rows);
      }
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "规则无效。");
    }
    const now = new Date().toISOString();
    await ctx.db.batch([
      ctx.db.prepare("UPDATE sheet_pages SET conditional = ?, validations = ?, updated_at = ? WHERE id = ? AND file_id = ?")
        .bind(JSON.stringify(conditional), JSON.stringify(validations), now, page.id, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
    ]);
    await notifyRealtime(env.REALTIME, id);
    return json({ conditional, validations, pageId: page.id, updatedAt: now });
  });
}
