import { api, context, getFile, HttpError } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { renderStoredDocumentHtml } from "@/app/server/document-html";
import { renderPdfQueued, pdfHeaders } from "@/app/server/pdf";
import { env } from "cloudflare:workers";

type Params = { params: Promise<{ id: string }> };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

export async function GET(_request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== DOCUMENT_MIME) throw new HttpError(404, "文档不存在或你没有访问权限。");
    const images = await ctx.db.prepare("SELECT id, object_key, mime FROM document_images WHERE file_id = ?").bind(id).all<{ id: string; object_key: string; mime: string }>();
    const imageMap = new Map<string, string>();
    for (const image of images.results) {
      try {
        const object = await ctx.bucket.get(image.object_key);
        if (!object) continue;
        const bytes = new Uint8Array(await object.arrayBuffer());
        let binary = "";
        for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        imageMap.set(image.id, "data:" + image.mime + ";base64," + btoa(binary));
      } catch { /* 图片读取失败时保留占位，不影响文字 PDF */ }
    }
    const rendered = await renderStoredDocumentHtml(ctx.db, id, (src) => {
      const match = /^\/api\/documents\/[^/]+\/images\/([0-9a-f-]{36})$/i.exec(src);
      return match ? imageMap.get(match[1]) || null : null;
    });
    if (!rendered.mime) throw new HttpError(404, "文档内容不可用。");
    const html = "<!doctype html><html><head><meta charset=utf-8><style>" +
      "*{box-sizing:border-box}body{font-family:'Microsoft YaHei','Noto Sans SC','PingFang SC',sans-serif;margin:0;color:#25362c;font-size:11pt;line-height:1.75}" +
      ".paper{max-width:760px;margin:0 auto;padding:8mm 12mm}h1{font-size:22pt;line-height:1.35;margin:0 0 12pt;color:#1f3a2e}" +
      ".meta{font-size:8.5pt;color:#7e9185;border-bottom:1px solid #e3eee7;padding-bottom:8pt;margin-bottom:16pt}" +
      "h2{font-size:15pt;margin:18pt 0 8pt}h3{font-size:12.5pt;margin:14pt 0 6pt}p{margin:0 0 8pt}blockquote{border-left:3px solid #b9d8c8;background:#f5f9f6;margin:10pt 0;padding:8pt 12pt;color:#54685c}" +
      "ul,ol{padding-left:1.4em;margin:0 0 10pt}table{border-collapse:collapse;width:100%;margin:10pt 0}th,td{border:1px solid #d8e5dd;padding:5pt 6pt;vertical-align:top;font-size:9pt}th{background:#eff7f2}" +
      "img{max-width:100%;height:auto;display:block;margin:8pt auto}.share-image-missing{font-size:8pt;color:#9aa79f;text-align:center}" +
      "@page{size:A4 portrait;margin:12mm}" +
      "</style></head><body><div class=paper><h1>" + escapeHtml(rendered.title || file.name) + "</h1><div class=meta>云合文档 · 导出时间 " + new Date().toLocaleString("zh-CN") + "</div>" + (rendered.html || "<p>（空白文档）</p>") + "</div></body></html>";
    const pdf = await renderPdfQueued(env, html, { landscape: false, title: file.name });
    return new Response(pdf, { headers: pdfHeaders(file.name + ".pdf") });
  });
}
