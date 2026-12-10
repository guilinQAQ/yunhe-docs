import { DOCUMENT_MIME } from "./documents";
import { renderStoredDocumentHtml } from "./document-html";
import { columnLabel, type SheetRow } from "./sheets";
import { ensurePages, pageFilter, pickPage, stripPageCell } from "./sheet-pages";

type Bucket = { get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null> };
export type PdfHtml = { html: string; title: string; landscape: boolean };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

const BASE_CSS = "*{box-sizing:border-box}body{font-family:'Microsoft YaHei','Noto Sans SC','PingFang SC',sans-serif;margin:0;color:#26352d}";

export async function buildDocumentPdfHtml(db: D1Database, bucket: Bucket, fileId: string): Promise<PdfHtml> {
  const file = await db.prepare("SELECT name, mime FROM files WHERE id = ?").bind(fileId).first<{ name: string; mime: string }>();
  if (!file || file.mime !== DOCUMENT_MIME) throw new Error("文档不存在。");
  const images = await db.prepare("SELECT id, object_key, mime FROM document_images WHERE file_id = ?").bind(fileId).all<{ id: string; object_key: string; mime: string }>();
  const imageMap = new Map<string, string>();
  for (const image of images.results) {
    try {
      const object = await bucket.get(image.object_key);
      if (!object) continue;
      const bytes = new Uint8Array(await object.arrayBuffer());
      let binary = "";
      for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
      imageMap.set(image.id, "data:" + image.mime + ";base64," + btoa(binary));
    } catch { /* 图片失败不影响文字 */ }
  }
  const rendered = await renderStoredDocumentHtml(db, fileId, (src) => {
    const match = /^\/api\/documents\/[^/]+\/images\/([0-9a-f-]{36})$/i.exec(src);
    return match ? imageMap.get(match[1]) || null : null;
  });
  const body = rendered.html || "<p>（空白文档）</p>";
  return {
    title: rendered.title || file.name,
    landscape: false,
    html: "<!doctype html><html><head><meta charset=utf-8><style>" + BASE_CSS +
      ".paper{max-width:760px;margin:0 auto;padding:8mm 12mm}h1{font-size:22pt;line-height:1.35;margin:0 0 12pt;color:#1f3a2e}" +
      ".meta{font-size:8.5pt;color:#7e9185;border-bottom:1px solid #e3eee7;padding-bottom:8pt;margin-bottom:16pt}h2{font-size:15pt;margin:18pt 0 8pt}h3{font-size:12.5pt;margin:14pt 0 6pt}p{margin:0 0 8pt}blockquote{border-left:3px solid #b9d8c8;background:#f5f9f6;margin:10pt 0;padding:8pt 12pt;color:#54685c}ul,ol{padding-left:1.4em;margin:0 0 10pt}table{border-collapse:collapse;width:100%;margin:10pt 0}th,td{border:1px solid #d8e5dd;padding:5pt 6pt;vertical-align:top;font-size:9pt}th{background:#eff7f2}img{max-width:100%;height:auto;display:block;margin:8pt auto}@page{size:A4 portrait;margin:12mm}" +
      "</style></head><body><div class=paper><h1>" + escapeHtml(rendered.title || file.name) + "</h1><div class=meta>云合文档 · 导出时间 " + new Date().toLocaleString("zh-CN") + "</div>" + body + "</div></body></html>",
  };
}

export async function buildSheetPdfHtml(db: D1Database, fileId: string, pageId?: string | null): Promise<PdfHtml> {
  const sheet = await db.prepare("SELECT name, mime FROM files WHERE id = ?").bind(fileId).first<{ name: string; mime: string }>();
  if (!sheet) throw new Error("表格不存在。");
  const meta = await db.prepare("SELECT cols, rows FROM sheets WHERE file_id = ?").bind(fileId).first<SheetRow>();
  if (!meta) throw new Error("表格不存在。");
  const pages = await ensurePages(db, fileId, meta.cols, meta.rows);
  const page = pickPage(pages, pageId);
  const filter = pageFilter(fileId, page.id);
  const rows = await db.prepare("SELECT cell, value, bold, italic, color, background, align, border FROM sheet_cells WHERE file_id = ? AND " + filter.where + " ORDER BY cell")
    .bind(fileId, ...filter.args).all<{ cell: string; value: string; bold: number; italic: number; color: string | null; background: string | null; align: string; border: number }>();
  const cells = new Map(rows.results.map((cell) => [stripPageCell(fileId, page.id, cell.cell) || cell.cell, cell]));
  const head = "<tr><th class=corner></th>" + Array.from({ length: page.cols }, (_, col) => "<th>" + columnLabel(col + 1) + "</th>").join("") + "</tr>";
  const body = Array.from({ length: page.rows }, (_, row) => "<tr><th>" + (row + 1) + "</th>" + Array.from({ length: page.cols }, (_, col) => {
    const cell = cells.get(columnLabel(col + 1) + (row + 1));
    const value = cell?.value ?? "";
    const style = [cell?.bold ? "font-weight:700" : "", cell?.italic ? "font-style:italic" : "", cell?.color ? "color:" + cell.color : "", cell?.background ? "background:" + cell.background : "", cell?.align ? "text-align:" + cell.align : "", cell?.border ? "border:1px solid #7a9a88" : ""].filter(Boolean).join(";");
    return "<td" + (style ? ' style="' + style + '"' : "") + ">" + escapeHtml(value) + "</td>";
  }).join("") + "</tr>");
  return {
    title: sheet.name + " · " + page.name,
    landscape: true,
    html: "<!doctype html><html><head><meta charset=utf-8><style>" + BASE_CSS +
      "h1{font-size:18px;margin:0 0 10px;color:#1f3a2e}.meta{font-size:9px;color:#718276;margin-bottom:12px}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:8px}th,td{border:1px solid #d7e3dc;height:22px;padding:2px 4px;overflow:hidden;vertical-align:middle;word-break:break-all}th{background:#eef6f1;color:#386b53;font-weight:600;text-align:center}.corner{width:28px}@page{size:A4 landscape;margin:10mm}" +
      "</style></head><body><h1>" + escapeHtml(sheet.name) + " · " + escapeHtml(page.name) + "</h1><div class=meta>云合文档 · " + page.cols + " 列 × " + page.rows + " 行 · 导出时间 " + new Date().toLocaleString("zh-CN") + "</div><table><thead>" + head + "</thead><tbody>" + body + "</tbody></table></body></html>",
  };
}
