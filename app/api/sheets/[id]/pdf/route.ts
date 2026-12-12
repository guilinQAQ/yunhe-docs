import { api, context, getFile, HttpError } from "@/app/server/store";
import { env } from "cloudflare:workers";
import { SHEET_MIME } from "@/app/server/sheets";
import { pageFromQuery } from "@/app/server/sheet-pages";
import { buildSheetPdfHtml } from "@/app/server/pdf-templates";
import { renderPdf, pdfHeaders } from "@/app/server/pdf";
import { withPdfWorkerLock } from "@/app/server/pdf-jobs";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
    const locked = await withPdfWorkerLock(ctx.db, async () => {
      const rendered = await buildSheetPdfHtml(ctx.db, id, pageFromQuery(request));
      return renderPdf(env, rendered.html, { landscape: rendered.landscape, title: rendered.title, maxAttempts: 1 });
    });
    if (!locked.acquired) throw new HttpError(429, "PDF 渲染服务正忙，请稍后重试。");
    return new Response(locked.value, { headers: pdfHeaders(file.name + ".pdf") });
  });
}
