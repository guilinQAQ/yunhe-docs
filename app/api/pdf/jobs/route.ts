import { api, body, context, getFile, HttpError, json, mutation } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { SHEET_MIME } from "@/app/server/sheets";
import { ensurePages, pickPage } from "@/app/server/sheet-pages";
import { cleanupPdfJobs } from "@/app/server/pdf-jobs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const input = await body(request);
    const kind = String(input.kind || "");
    const fileId = String(input.fileId || "");
    if (!["document", "sheet"].includes(kind) || !fileId) throw new HttpError(400, "请指定要导出的文件。");
    const ctx = await context(fileId);
    const file = await getFile(ctx, fileId);
    if (kind === "document" && file.mime !== DOCUMENT_MIME) throw new HttpError(400, "此文件不是在线文档。");
    if (kind === "sheet" && file.mime !== SHEET_MIME) throw new HttpError(400, "此文件不是在线表格。");
    let pageId: string | null = null;
    if (kind === "sheet") {
      const meta = await ctx.db.prepare("SELECT cols, rows FROM sheets WHERE file_id = ?").bind(fileId).first<{ cols: number; rows: number }>();
      if (!meta) throw new HttpError(404, "表格不存在。");
      const pages = await ensurePages(ctx.db, fileId, meta.cols, meta.rows);
      pageId = pickPage(pages, typeof input.pageId === "string" ? input.pageId : null).id;
    }
    const activeCount = await ctx.db
      .prepare("SELECT count(*) AS total FROM pdf_jobs WHERE user_id = ? AND status IN ('queued', 'processing') AND expires_at > ?")
      .bind(ctx.user.id, new Date().toISOString())
      .first<{ total: number }>();
    if (Number(activeCount?.total || 0) >= 5) {
      throw new HttpError(429, "当前正在排队的 PDF 任务过多，请等待完成后再导出。");
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await ctx.db.prepare("INSERT INTO pdf_jobs (id, user_id, workspace_id, file_id, kind, page_id, status, attempts, not_before, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)")
      .bind(id, ctx.user.id, ctx.workspace.id, fileId, kind, pageId, now, now, now, expires).run();
    await cleanupPdfJobs(ctx.db);
    return json({ job: { id, status: "queued", kind, fileId, pageId, attempts: 0, error: null, downloadUrl: null, createdAt: now, updatedAt: now } }, 202);
  });
}
