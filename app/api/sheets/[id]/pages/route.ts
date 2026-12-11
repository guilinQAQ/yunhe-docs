import { env } from "cloudflare:workers";
import { activity, api, body, context, getFile, HttpError, json, mutation, writable } from "@/app/server/store";
import { SHEET_MIME, type SheetRow } from "@/app/server/sheets";
import { ensurePages, MAX_SHEET_PAGES, pruneOutOfBoundsMergesStatements, validPageDims, validPageName, type SheetPage } from "@/app/server/sheet-pages";
import { notifyRealtime } from "@/worker/realtime";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

async function sheetFor(ctx: Awaited<ReturnType<typeof context>>, id: string) {
  const file = await getFile(ctx, id);
  if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
  const sheet = await ctx.db.prepare("SELECT cols, rows, updated_at FROM sheets WHERE file_id = ?").bind(id).first<SheetRow>();
  if (!sheet) throw new HttpError(404, "表格不存在或你没有访问权限。");
  return { file, sheet };
}

function pageList(pages: SheetPage[]) {
  return pages.map((page) => ({ id: page.id, name: page.name, cols: page.cols, rows: page.rows }));
}

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const { sheet } = await sheetFor(ctx, id);
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    return json({ pages: pageList(pages) });
  });
}

export async function POST(request: Request, route: Params) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const { file, sheet } = await sheetFor(ctx, id);
    writable(ctx);
    const input = await body(request);
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    if (pages.length >= MAX_SHEET_PAGES) throw new HttpError(400, "最多支持 " + MAX_SHEET_PAGES + " 个工作表。");
    const name = validPageName(input.name, "Sheet" + (pages.length + 1));
    if (pages.some((page) => page.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "已存在同名工作表。");
    const dims = "cols" in input || "rows" in input ? validPageDims(input.cols ?? sheet.cols, input.rows ?? sheet.rows) : { cols: sheet.cols, rows: sheet.rows };
    const now = new Date().toISOString();
    const pageId = crypto.randomUUID();
    await ctx.db.batch([
      ctx.db.prepare("INSERT INTO sheet_pages (id, file_id, name, position, cols, rows, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(pageId, id, name, pages.length, dims.cols, dims.rows, now),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
      activity(ctx, "新建了工作表", file.name + " / " + name),
    ]);
    await notifyRealtime(env.REALTIME, id);
    const next = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = next.find((item) => item.id === pageId)!;
    return json({ page: { id: page.id, name: page.name, cols: page.cols, rows: page.rows }, pages: pageList(next), updatedAt: now }, 201);
  });
}

export async function PATCH(request: Request, route: Params) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const { sheet } = await sheetFor(ctx, id);
    writable(ctx);
    const input = await body(request);
    const pageId = typeof input.id === "string" ? input.id : "";
    if (!pageId) throw new HttpError(400, "请指定要修改的工作表。");
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = pages.find((item) => item.id === pageId);
    if (!page) throw new HttpError(404, "工作表不存在。");
    const name = "name" in input ? validPageName(input.name) : page.name;
    if (pages.some((item) => item.id !== pageId && item.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "已存在同名工作表。");
    const dims = "cols" in input || "rows" in input ? validPageDims(input.cols ?? page.cols, input.rows ?? page.rows) : { cols: page.cols, rows: page.rows };
    const position = "position" in input ? Math.max(0, Math.min(pages.length - 1, Number(input.position) || 0)) : null;
    const now = new Date().toISOString();
    const staleMerges = await pruneOutOfBoundsMergesStatements(ctx.db, id, pageId, dims.cols, dims.rows);
    const statements = [
      ctx.db.prepare("UPDATE sheet_pages SET name = ?, cols = ?, rows = ?, updated_at = ? WHERE id = ? AND file_id = ?")
        .bind(name, dims.cols, dims.rows, now, pageId, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
      ...staleMerges,
    ];
    if (position !== null) statements.push(ctx.db.prepare("UPDATE sheet_pages SET position = ? WHERE id = ? AND file_id = ?").bind(position, pageId, id));
    if (pageId === id) statements.push(ctx.db.prepare("UPDATE sheets SET cols = ?, rows = ? WHERE file_id = ?").bind(dims.cols, dims.rows, id));
    await ctx.db.batch(statements);
    await notifyRealtime(env.REALTIME, id);
    const next = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    return json({ page: { id: pageId, name, cols: dims.cols, rows: dims.rows }, pages: pageList(next), updatedAt: now });
  });
}

export async function DELETE(request: Request, route: Params) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const { sheet } = await sheetFor(ctx, id);
    writable(ctx);
    const pageId = new URL(request.url).searchParams.get("id") || "";
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    if (pages.length <= 1) throw new HttpError(400, "至少保留一个工作表。");
    const page = pages.find((item) => item.id === pageId);
    if (!page) throw new HttpError(404, "工作表不存在。");
    const prefix = pageId === id ? null : pageId + "!%";
    const now = new Date().toISOString();
    const statements = [
      prefix
        ? ctx.db.prepare("DELETE FROM sheet_cells WHERE file_id = ? AND cell LIKE ?").bind(id, prefix)
        : ctx.db.prepare("DELETE FROM sheet_cells WHERE file_id = ? AND cell NOT LIKE '%!%'").bind(id),
      prefix
        ? ctx.db.prepare("DELETE FROM sheet_merges WHERE file_id = ? AND start_cell LIKE ?").bind(id, prefix)
        : ctx.db.prepare("DELETE FROM sheet_merges WHERE file_id = ? AND start_cell NOT LIKE '%!%'").bind(id),
      ctx.db.prepare("DELETE FROM sheet_pages WHERE id = ? AND file_id = ?").bind(pageId, id),
      ctx.db.prepare("UPDATE sheets SET updated_at = ? WHERE file_id = ?").bind(now, id),
      ctx.db.prepare("UPDATE files SET updated_at = ?, version = version + 1 WHERE id = ? AND workspace_id = ?").bind(now, id, ctx.workspace.id),
    ];
    await ctx.db.batch(statements);
    await notifyRealtime(env.REALTIME, id);
    const next = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    return json({ pages: pageList(next), updatedAt: now });
  });
}
