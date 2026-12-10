import { api, context, getFile, HttpError } from "@/app/server/store";
import { env } from "cloudflare:workers";
import { columnLabel, SHEET_MIME, type SheetRow } from "@/app/server/sheets";
import { ensurePages, pageFilter, pageFromQuery, pickPage, stripPageCell } from "@/app/server/sheet-pages";
import { renderPdfQueued, pdfHeaders } from "@/app/server/pdf";

type Params = { params: Promise<{ id: string }> };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

export async function GET(request: Request, route: Params) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    if (file.mime !== SHEET_MIME) throw new HttpError(404, "表格不存在或你没有访问权限。");
    const sheet = await ctx.db.prepare("SELECT cols, rows, updated_at FROM sheets WHERE file_id = ?").bind(id).first<SheetRow>();
    if (!sheet) throw new HttpError(404, "表格不存在或你没有访问权限。");
    const pages = await ensurePages(ctx.db, id, sheet.cols, sheet.rows);
    const page = pickPage(pages, pageFromQuery(request));
    const filter = pageFilter(id, page.id);
    const rows = await ctx.db.prepare("SELECT cell, value, bold, italic, color, background, align, number_format AS numberFormat, border FROM sheet_cells WHERE file_id = ? AND " + filter.where + " ORDER BY cell")
      .bind(id, ...filter.args).all<{ cell: string; value: string; bold: number; italic: number; color: string | null; background: string | null; align: string; numberFormat: string; border: number }>();
    const cells = new Map(rows.results.map((cell) => [stripPageCell(id, page.id, cell.cell) || cell.cell, cell]));
    const head = "<tr><th class=corner></th>" + Array.from({ length: page.cols }, (_, col) => "<th>" + columnLabel(col + 1) + "</th>").join("") + "</tr>";
    const body = Array.from({ length: page.rows }, (_, row) => "<tr><th>" + (row + 1) + "</th>" + Array.from({ length: page.cols }, (_, col) => {
      const cell = cells.get(columnLabel(col + 1) + (row + 1));
      const value = cell?.value ?? "";
      const style = [cell?.bold ? "font-weight:700" : "", cell?.italic ? "font-style:italic" : "", cell?.color ? "color:" + cell.color : "", cell?.background ? "background:" + cell.background : "", cell?.align ? "text-align:" + cell.align : "", cell?.border ? "border:1px solid #7a9a88" : ""].filter(Boolean).join(";");
      return "<td" + (style ? ' style="' + style + '"' : "") + ">" + escapeHtml(value) + "</td>";
    }).join("") + "</tr>");
    const html = "<!doctype html><html><head><meta charset=utf-8><style>" +
      "*{box-sizing:border-box}body{font-family:'Microsoft YaHei','Noto Sans SC','PingFang SC',sans-serif;margin:0;color:#26352d}" +
      "h1{font-size:18px;margin:0 0 10px;color:#1f3a2e}.meta{font-size:9px;color:#718276;margin-bottom:12px}" +
      "table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:8px}th,td{border:1px solid #d7e3dc;height:22px;padding:2px 4px;overflow:hidden;vertical-align:middle;word-break:break-all}" +
      "th{background:#eef6f1;color:#386b53;font-weight:600;text-align:center}.corner{width:28px}" +
      "@page{size:A4 landscape;margin:10mm}" +
      "</style></head><body><h1>" + escapeHtml(file.name) + " · " + escapeHtml(page.name) + "</h1><div class=meta>云合文档 · " + page.cols + " 列 × " + page.rows + " 行 · 导出时间 " + new Date().toLocaleString("zh-CN") + "</div><table><thead>" + head + "</thead><tbody>" + body + "</tbody></table></body></html>";
    const pdf = await renderPdfQueued(env, html, { landscape: true, title: file.name + " · " + page.name });
    return new Response(pdf, { headers: pdfHeaders(file.name + ".pdf") });
  });
}
