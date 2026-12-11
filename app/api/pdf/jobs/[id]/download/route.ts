import { api, context, HttpError, requireDb } from "@/app/server/store";
import { pdfHeaders } from "@/app/server/pdf";
import { resolveObjectStore } from "@/app/server/storage";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { env } from "cloudflare:workers";

type Params = { params: Promise<{ id: string }> };
export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const db = requireDb();
    const identity = await getChatGPTUser();
    if (!identity) throw new HttpError(401, "请先登录。");
    const job = await db
      .prepare("SELECT * FROM pdf_jobs WHERE id = ?")
      .bind(id)
      .first<{ user_id: string; file_id: string; status: string; r2_key: string | null }>();
    if (!job || job.user_id !== identity.userId) throw new HttpError(404, "PDF 任务不存在。");
    if (job.status !== "done" || !job.r2_key) throw new HttpError(404, "PDF 尚未生成完成。");
    await context(job.file_id);
    const store = resolveObjectStore(env);
    if (!store) throw new HttpError(503, "PDF 存储暂不可用。");
    const object = await store.get(job.r2_key);
    if (!object) throw new HttpError(404, "PDF 文件已过期，请重新导出。");
    const file = await db.prepare("SELECT name FROM files WHERE id = ?").bind(job.file_id).first<{ name: string }>();
    return new Response(object.body, { headers: pdfHeaders((file?.name || "云合文档") + ".pdf") });
  });
}
