import { api, context, getFile, HttpError, json, mutation, requireDb } from "@/app/server/store";
import { processPdfJob, cleanupPdfJobs, toPublicPdfJob, withPdfWorkerLock, type PdfJob } from "@/app/server/pdf-jobs";
import { getAuthenticatedUser } from "@/app/server/identity";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

async function loadAuthorizedJob(id: string): Promise<{ db: D1Database; job: PdfJob }> {
  const db = requireDb();
  const identity = await getAuthenticatedUser();
  if (!identity) throw new HttpError(401, "请先登录。");
  const job = await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>();
  if (!job || job.user_id !== identity.userId) throw new HttpError(404, "PDF 任务不存在。");
  // 复核用户仍属于目标空间且目标文件未移入回收站。
  const ctx = await context(job.file_id);
  await getFile(ctx, job.file_id);
  return { db, job };
}

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const { job } = await loadAuthorizedJob(id);
    return json({ job: toPublicPdfJob(job) });
  });
}

export async function POST(request: Request, route: Params) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const { db, job: initialJob } = await loadAuthorizedJob(id);
    let job = initialJob;
    if (job.status === "processing" && job.updated_at < new Date(Date.now() - 90_000).toISOString()) {
      await db.prepare("UPDATE pdf_jobs SET status = 'queued', updated_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
      job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
    }
    if (job.status === "queued" && job.not_before <= new Date().toISOString()) {
      await withPdfWorkerLock(db, async () => {
        const now = new Date().toISOString();
        const claim = await db.prepare("UPDATE pdf_jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'queued'").bind(now, id).run();
        if ((claim.meta?.changes || 0) > 0) {
          job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
          await processPdfJob(db, job);
          job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
        }
      });
    }
    await cleanupPdfJobs(db);
    return json({ job: toPublicPdfJob(job) });
  });
}
