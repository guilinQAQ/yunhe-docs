import puppeteer from "@cloudflare/puppeteer";
import { HttpError } from "./store";

export function escapePdfText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

export function buildPdfHeaderTemplate(title?: string): string {
  const safeTitle = escapePdfText((title || "云合文档").slice(0, 180));
  return '<div style="font-size:8px;color:#888;width:100%;text-align:center;">' + safeTitle + "</div>";
}

export function isAllowedPdfSubresourceUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return lower.startsWith("data:") || lower.startsWith("about:");
}

export async function renderPdf(
  env: Cloudflare.Env,
  html: string,
  options: { landscape?: boolean; title?: string; maxAttempts?: number } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  if (!env.BROWSER) throw new HttpError(503, "当前环境未启用服务端 PDF 渲染，请使用浏览器打印。");
  const maxAttempts = Math.max(1, Math.min(3, options.maxAttempts ?? 1));
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
    try {
      browser = await puppeteer.launch(env.BROWSER);
      const page = await browser.newPage();
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        if (isAllowedPdfSubresourceUrl(req.url())) {
          void req.continue().catch(() => undefined);
        } else {
          void req.abort("blockedbyclient").catch(() => undefined);
        }
      });
      await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
      await page.emulateMediaType("print");
      const pdf = await page.pdf({
        format: "A4",
        landscape: options.landscape !== false,
        printBackground: true,
        margin: { top: "12mm", right: "10mm", bottom: "12mm", left: "10mm" },
        displayHeaderFooter: true,
        headerTemplate: buildPdfHeaderTemplate(options.title),
        footerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      });
      return new Uint8Array(pdf);
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) await new Promise((resolve) => setTimeout(resolve, attempt * 7000));
    } finally {
      if (browser) {
        try {
          await browser.close();
        } catch {
          // ignore close errors
        }
      }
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
  return renderPdf(env, html, options);
}
