import { api, HttpError, json, requireDb } from "@/app/server/store";
import { processPdfJob, cleanupPdfJobs, type PdfJob } from "@/app/server/pdf-jobs";
import { getChatGPTUser } from "@/app/chatgpt-auth";

type Params = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

async function currentUser() {
  const db = requireDb();
  const identity = await getChatGPTUser();
  if (!identity) throw new HttpError(401, "请先登录。");
  return { db, user: { id: identity.userId } };
}

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const { db, user } = await currentUser();
    let job = await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>();
    if (!job || job.user_id !== user.id) throw new HttpError(404, "PDF 任务不存在。");
    if (job.status === "processing" && job.updated_at < new Date(Date.now() - 90_000).toISOString()) {
      await db.prepare("UPDATE pdf_jobs SET status = 'queued', updated_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
      job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
    }
    if (job.status === "queued" && job.not_before <= new Date().toISOString()) {
      const now = new Date().toISOString();
      const until = new Date(Date.now() + 120_000).toISOString();
      const lock = await db
        .prepare("INSERT INTO pdf_worker_lock (id, expires_at) VALUES ('global', ?) ON CONFLICT(id) DO UPDATE SET expires_at = excluded.expires_at WHERE pdf_worker_lock.expires_at < ?")
        .bind(until, now)
        .run();
      if ((lock.meta?.changes || 0) > 0) {
        const claim = await db.prepare("UPDATE pdf_jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'queued'").bind(now, id).run();
        if ((claim.meta?.changes || 0) > 0) {
          job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
          try {
            await processPdfJob(db, job);
          } finally {
            await db.prepare("DELETE FROM pdf_worker_lock WHERE id = 'global' AND expires_at = ?").bind(until).run();
          }
          job = (await db.prepare("SELECT * FROM pdf_jobs WHERE id = ?").bind(id).first<PdfJob>())!;
        } else {
          await db.prepare("DELETE FROM pdf_worker_lock WHERE id = 'global' AND expires_at = ?").bind(until).run();
        }
      }
    }
    await cleanupPdfJobs(db);
    return json({ job: { ...job, downloadUrl: job.status === "done" ? "/api/pdf/jobs/" + job.id + "/download" : null } });
  });
}
