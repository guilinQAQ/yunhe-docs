import { api, context, json } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { SHEET_MIME } from "@/app/server/sheets";
import { versionText } from "@/app/docs/version-utils";

export const dynamic = "force-dynamic";

function snippet(text: string, query: string): string {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return text.slice(0, 100);
  const start = Math.max(0, index - 36);
  return (start > 0 ? "…" : "") + text.slice(start, index + query.length + 64).replace(/\s+/g, " ") + (start + 100 < text.length ? "…" : "");
}

// 全文搜索：文档取最近一个历史版本正文，表格取非空单元格值。
export async function GET(request: Request) {
  return api(async () => {
    const ctx = await context();
    const query = (new URL(request.url).searchParams.get("q") || "").trim().slice(0, 80);
    if (!query) return json({ results: [], query });
    const like = "%" + query.replace(/[%_]/g, " ") + "%";
    const [documents, sheets] = await Promise.all([
      ctx.db.prepare("SELECT f.id, f.name, f.mime, f.updated_at AS updatedAt, v.content FROM files f JOIN document_versions v ON v.file_id = f.id WHERE f.workspace_id = ? AND f.trashed = 0 AND f.kind = 'file' AND f.mime = ? AND v.id = (SELECT v2.id FROM document_versions v2 WHERE v2.file_id = f.id ORDER BY v2.created_at DESC, v2.rowid DESC LIMIT 1) ORDER BY f.updated_at DESC LIMIT 80").bind(ctx.workspace.id, DOCUMENT_MIME).all<{ id: string; name: string; mime: string; updatedAt: string; content: string }>(),
      ctx.db.prepare("SELECT f.id, f.name, f.mime, f.updated_at AS updatedAt, sc.cell, sc.value FROM sheet_cells sc JOIN files f ON f.id = sc.file_id WHERE f.workspace_id = ? AND f.trashed = 0 AND f.kind = 'file' AND f.mime = ? AND sc.value LIKE ? ORDER BY f.updated_at DESC LIMIT 40").bind(ctx.workspace.id, SHEET_MIME, like).all<{ id: string; name: string; mime: string; updatedAt: string; cell: string; value: string }>(),
    ]);
    const results: { id: string; name: string; mime: string; snippet: string; updatedAt: string; location?: string }[] = [];
    for (const row of documents.results) {
      let parsed: unknown;
      try { parsed = JSON.parse(row.content); } catch { continue; }
      const text = versionText(parsed);
      if (!text.toLowerCase().includes(query.toLowerCase())) continue;
      results.push({ id: row.id, name: row.name, mime: row.mime, snippet: snippet(text, query), updatedAt: row.updatedAt });
      if (results.length >= 25) break;
    }
    for (const row of sheets.results) {
      if (results.length >= 30) break;
      results.push({ id: row.id, name: row.name, mime: row.mime, snippet: row.cell + "：" + row.value.slice(0, 140), updatedAt: row.updatedAt, location: row.cell });
    }
    return json({ results, query });
  });
}
