import { api, context, getFile, HttpError } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { buildDocumentPdfHtml } from "@/app/server/pdf-templates";
import { renderPdf, pdfHeaders } from "@/app/server/pdf";
import { withPdfWorkerLock } from "@/app/server/pdf-jobs";
import { env } from "cloudflare:workers";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== DOCUMENT_MIME) throw new HttpError(404, "文档不存在或你没有访问权限。");
    const locked = await withPdfWorkerLock(ctx.db, async () => {
      const rendered = await buildDocumentPdfHtml(ctx.db, ctx.bucket, id);
      return renderPdf(env, rendered.html, { landscape: rendered.landscape, title: rendered.title, maxAttempts: 1 });
    });
    if (!locked.acquired) throw new HttpError(429, "PDF 渲染服务正忙，请稍后重试。");
    return new Response(locked.value, { headers: pdfHeaders(file.name + ".pdf") });
  });
}
