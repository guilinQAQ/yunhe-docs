import puppeteer from "@cloudflare/puppeteer";
import { HttpError } from "./store";

export async function renderPdf(env: Cloudflare.Env, html: string, options: { landscape?: boolean; title?: string } = {}): Promise<Uint8Array<ArrayBuffer>> {
  if (!env.BROWSER) throw new HttpError(503, "服务端 PDF 暂不可用，请使用浏览器打印。");
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
    try {
      browser = await puppeteer.launch(env.BROWSER);
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
      await page.emulateMediaType("print");
      const pdf = await page.pdf({
        format: "A4",
        landscape: options.landscape !== false,
        printBackground: true,
        margin: { top: "12mm", right: "10mm", bottom: "12mm", left: "10mm" },
        displayHeaderFooter: true,
        headerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center;">' + (options.title || "云合文档") + "</div>",
        footerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      });
      // 明确拷贝到独立的 ArrayBuffer，才能直接作为 Response 的 body 使用。
      return new Uint8Array(pdf);
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 7000));
    } finally {
      if (browser) { try { await browser.close(); } catch { /* ignore */ } }
    }
  }
  console.error("PDF_RENDER_ERROR", lastError instanceof Error ? lastError.stack : String(lastError));
  throw new HttpError(503, "PDF 生成暂时失败，请稍后重试，或使用浏览器打印。");
}

export function pdfHeaders(filename: string) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const unicode = encodeURIComponent(filename).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return {
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + unicode,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

export async function renderPdfQueued(env: Cloudflare.Env, html: string, options: { landscape?: boolean; title?: string } = {}): Promise<Uint8Array<ArrayBuffer>> {
  // Browser Rendering 在免费额度下有冷却；统一走带 7s/14s 退避的重试，
  // 不长期占用额外 Durable Object 请求。
  return renderPdf(env, html, options);
}
