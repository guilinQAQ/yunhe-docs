import { env } from "cloudflare:workers";
import { renderPdf } from "./pdf";
import { buildDocumentPdfHtml, buildSheetPdfHtml } from "./pdf-templates";
import { resolveObjectStore } from "./storage";
import { HttpError } from "./store";

export type PdfJob = {
  id: string;
  user_id: string;
  workspace_id: string;
  file_id: string;
  kind: string;
  page_id: string | null;
  status: "queued" | "processing" | "done" | "error";
  attempts: number;
  error: string | null;
  r2_key: string | null;
  not_before: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
};

export type PublicPdfJob = {
  id: string;
  status: PdfJob["status"];
  kind: string;
  fileId: string;
  pageId: string | null;
  attempts: number;
  error: string | null;
  downloadUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toPublicPdfJob(job: PdfJob): PublicPdfJob {
  return {
    id: job.id,
    status: job.status,
    kind: job.kind,
    fileId: job.file_id,
    pageId: job.page_id,
    attempts: Number(job.attempts) || 0,
    error: job.error,
    downloadUrl: job.status === "done" ? "/api/pdf/jobs/" + job.id + "/download" : null,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
  };
}

export async function withPdfWorkerLock<T>(db: D1Database, work: () => Promise<T>): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const now = new Date().toISOString();
  const until = new Date(Date.now() + 120_000).toISOString();
  const lock = await db
    .prepare("INSERT INTO pdf_worker_lock (id, expires_at) VALUES ('global', ?) ON CONFLICT(id) DO UPDATE SET expires_at = excluded.expires_at WHERE pdf_worker_lock.expires_at < ?")
    .bind(until, now)
    .run();
  if ((lock.meta?.changes || 0) <= 0) return { acquired: false };
  try {
    return { acquired: true, value: await work() };
  } finally {
    await db.prepare("DELETE FROM pdf_worker_lock WHERE id = 'global' AND expires_at = ?").bind(until).run().catch(() => undefined);
  }
}

export type PdfRenderer = (
  targetEnv: Cloudflare.Env,
  html: string,
  options: { landscape?: boolean; title?: string; maxAttempts?: number },
) => Promise<Uint8Array<ArrayBuffer>>;

function safePdfErrorMessage(error: unknown): string {
  if (error instanceof HttpError) return error.message.slice(0, 180);
  if (error instanceof Error && /^[\u4e00-\u9fa5\s，。！？·、A-Za-z0-9\-]+$/.test(error.message) && error.message.length <= 120) {
    return error.message;
  }
  return "PDF 生成暂时失败，请稍后重试，或使用浏览器打印。";
}

export async function processPdfJobWithEnv(
  db: D1Database,
  job: PdfJob,
  targetEnv: Cloudflare.Env,
  renderer: PdfRenderer = renderPdf,
): Promise<PdfJob> {
  const now = new Date().toISOString();
  const attempts = (Number(job.attempts) || 0) + 1;
  const store = resolveObjectStore(targetEnv);

  if (!targetEnv.BROWSER) {
    const msg = "当前环境未启用服务端 PDF 渲染，请使用浏览器打印。";
    await db
      .prepare("UPDATE pdf_jobs SET status = 'error', attempts = ?, error = ?, updated_at = ? WHERE id = ?")
      .bind(attempts, msg, now, job.id)
      .run();
    return (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(job.id).first<PdfJob>())!;
  }

  if (!store) {
    const msg = "对象存储暂不可用，请使用浏览器打印。";
    await db
      .prepare("UPDATE pdf_jobs SET status = 'error', attempts = ?, error = ?, updated_at = ? WHERE id = ?")
      .bind(attempts, msg, now, job.id)
      .run();
    return (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(job.id).first<PdfJob>())!;
  }

  let uploadedKey: string | null = null;
  try {
    const html =
      job.kind === "document"
        ? await buildDocumentPdfHtml(db, store, job.file_id)
        : await buildSheetPdfHtml(db, job.file_id, job.page_id);
    const bytes = await renderer(targetEnv, html.html, {
      landscape: html.landscape,
      title: html.title,
      maxAttempts: 1,
    });
    const key = "pdf-jobs/" + job.workspace_id + "/" + job.id + ".pdf";
    await store.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    uploadedKey = key;
    await db
      .prepare("UPDATE pdf_jobs SET status = 'done', attempts = ?, r2_key = ?, error = NULL, updated_at = ? WHERE id = ?")
      .bind(attempts, key, now, job.id)
      .run();
  } catch (error) {
    if (uploadedKey) {
      await store.delete(uploadedKey).catch(() => undefined);
    }
    const message = safePdfErrorMessage(error);
    if (attempts >= 3) {
      await db
        .prepare("UPDATE pdf_jobs SET status = 'error', attempts = ?, error = ?, updated_at = ? WHERE id = ?")
        .bind(attempts, message, now, job.id)
        .run();
    } else {
      const next = new Date(Date.now() + attempts * 7000).toISOString();
      await db
        .prepare("UPDATE pdf_jobs SET status = 'queued', attempts = ?, error = ?, not_before = ?, updated_at = ? WHERE id = ?")
        .bind(attempts, message, next, now, job.id)
        .run();
    }
  }
  return (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(job.id).first<PdfJob>())!;
}

export async function processPdfJob(db: D1Database, job: PdfJob): Promise<PdfJob> {
  return processPdfJobWithEnv(db, job, env);
}

export async function cleanupPdfJobs(db: D1Database): Promise<void> {
  const store = resolveObjectStore(env);
  if (store) {
    const expired = await db
      .prepare("SELECT id, r2_key FROM pdf_jobs WHERE expires_at < ? LIMIT 20")
      .bind(new Date().toISOString())
      .all<{ id: string; r2_key: string | null }>();
    for (const job of expired.results) {
      if (job.r2_key) {
        try {
          await store.delete(job.r2_key);
        } catch {
          // ignore deletion failures during cleanup
        }
      }
      await db.prepare("DELETE FROM pdf_jobs WHERE id = ?").bind(job.id).run();
    }
  }
  await db.prepare("DELETE FROM pdf_worker_lock WHERE expires_at < ?").bind(new Date().toISOString()).run();
}
