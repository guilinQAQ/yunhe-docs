import { api, context, getFile, HttpError } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { buildDocumentPdfHtml } from "@/app/server/pdf-templates";
import { renderPdfQueued, pdfHeaders } from "@/app/server/pdf";
import { env } from "cloudflare:workers";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== DOCUMENT_MIME) throw new HttpError(404, "文档不存在或你没有访问权限。");
    const rendered = await buildDocumentPdfHtml(ctx.db, ctx.bucket, id);
    const pdf = await renderPdfQueued(env, rendered.html, { landscape: rendered.landscape, title: rendered.title });
    return new Response(pdf, { headers: pdfHeaders(file.name + ".pdf") });
  });
}
