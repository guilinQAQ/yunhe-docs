import { env } from "cloudflare:workers";
import { renderPdf } from "./pdf";
import { buildDocumentPdfHtml, buildSheetPdfHtml } from "./pdf-templates";

export type PdfJob = {
  id: string; user_id: string; workspace_id: string; file_id: string; kind: string; page_id: string | null;
  status: "queued" | "processing" | "done" | "error"; attempts: number; error: string | null; r2_key: string | null;
  not_before: string; created_at: string; updated_at: string; expires_at: string;
};

export async function processPdfJob(db: D1Database, job: PdfJob): Promise<PdfJob> {
  const now = new Date().toISOString();
  try {
    if (!env.BUCKET) throw new Error("R2 暂时不可用。");
    const html = job.kind === "document"
      ? await buildDocumentPdfHtml(db, env.BUCKET, job.file_id)
      : await buildSheetPdfHtml(db, job.file_id, job.page_id);
    const bytes = await renderPdf(env, html.html, { landscape: html.landscape, title: html.title });
    const key = "pdf-jobs/" + job.workspace_id + "/" + job.id + ".pdf";
    await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    await db.prepare("UPDATE pdf_jobs SET status = 'done', r2_key = ?, error = NULL, updated_at = ? WHERE id = ?")
      .bind(key, now, job.id).run();
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "PDF 生成失败。";
    const attempts = job.attempts + 1;
    if (attempts >= 3) {
      await db.prepare("UPDATE pdf_jobs SET status = 'error', error = ?, updated_at = ? WHERE id = ?").bind(message, now, job.id).run();
    } else {
      const next = new Date(Date.now() + 7000).toISOString();
      await db.prepare("UPDATE pdf_jobs SET status = 'queued', error = ?, not_before = ?, updated_at = ? WHERE id = ?").bind(message, next, now, job.id).run();
    }
  }
  return (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(job.id).first<PdfJob>())!;
}

export async function cleanupPdfJobs(db: D1Database): Promise<void> {
  if (!env.BUCKET) return;
  const expired = await db.prepare("SELECT id, r2_key FROM pdf_jobs WHERE expires_at < ? LIMIT 20").bind(new Date().toISOString()).all<{ id: string; r2_key: string | null }>();
  for (const job of expired.results) {
    if (job.r2_key) { try { await env.BUCKET.delete(job.r2_key); } catch { /* ignore */ } }
    await db.prepare("DELETE FROM pdf_jobs WHERE id = ?").bind(job.id).run();
  }
  await db.prepare("DELETE FROM pdf_worker_lock WHERE expires_at < ?").bind(new Date().toISOString()).run();
}
