import { api, HttpError, json, mutation, RouteParams, writable } from "@/app/server/store";
import { documentContext, versionBody } from "@/app/server/documents";
import { VERSION_KEEP, versionChars, versionPreview } from "@/app/docs/version-utils";

export const dynamic = "force-dynamic";

function safeParse(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

// 版本名称：最多 80 个字符，首尾空白忽略；null / 空字符串表示清除名称。
function readLabel(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new HttpError(400, "版本名称无效。");
  const label = value.trim();
  if (label.length > 80) throw new HttpError(400, "版本名称最多 80 个字符。");
  if (/[\u0000-\u001f\u007f]/.test(label)) throw new HttpError(400, "版本名称包含不支持的字符。");
  return label || null;
}

export async function GET(request: Request, route: RouteParams) {
  return api(async () => {
    const { id } = await route.params;
    const { ctx } = await documentContext(id);
    const requested = Number(new URL(request.url).searchParams.get("limit") || "30");
    const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.trunc(requested), 1), 50) : 30;
    const result = await ctx.db.prepare("SELECT v.id, v.title, v.chars, v.kind, v.label, v.content, v.created_at AS createdAt, u.name AS authorName FROM document_versions v JOIN users u ON u.id = v.created_by WHERE v.file_id = ? ORDER BY v.created_at DESC, v.rowid DESC LIMIT ?").bind(id, limit).all<{ id: string; title: string; chars: number; kind: "manual" | "auto"; label: string | null; content: string; createdAt: string; authorName: string }>();
    // 列表只返回摘要文本，正文留在服务端，恢复时再按需读取。
    const versions = result.results.map(row => ({
      id: row.id, title: row.title, chars: row.chars, kind: row.kind, label: row.label, createdAt: row.createdAt, authorName: row.authorName,
      preview: versionPreview(safeParse(row.content)),
    }));
    return json({ versions, keep: VERSION_KEEP });
  });
}

export async function POST(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    // 先读完请求体再鉴权：否则只读成员被拒绝时，连接里残留的正文会让本地 Worker 的下一次请求长时间停顿。
    const input = await versionBody(request);
    const label = readLabel(input.label);
    const { ctx, file } = await documentContext(id);
    writable(ctx);
    const kind = input.kind === "auto" ? "auto" : "manual";
    if (typeof input.content !== "string" || !input.content) throw new HttpError(400, "版本内容无效。");
    let parsed: unknown;
    try { parsed = JSON.parse(input.content); } catch { throw new HttpError(400, "版本内容无效。"); }
    const tree = parsed as { type?: unknown; content?: unknown };
    if (!parsed || typeof parsed !== "object" || tree.type !== "doc" || !Array.isArray(tree.content)) throw new HttpError(400, "版本内容无效。");
    if (input.content.length > 174_000) throw new HttpError(413, "版本内容过大，请分段保存。");
    const versionId = crypto.randomUUID(), createdAt = new Date().toISOString(), chars = versionChars(parsed);
    await ctx.db.batch([
      ctx.db.prepare("INSERT INTO document_versions (id, file_id, title, content, chars, kind, label, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(versionId, id, file.name, input.content, chars, kind, label, ctx.user.id, createdAt),
      ctx.db.prepare("DELETE FROM document_versions WHERE file_id = ? AND id NOT IN (SELECT id FROM document_versions WHERE file_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)").bind(id, id, VERSION_KEEP),
    ]);
    return json({ version: { id: versionId, title: file.name, chars, kind, label, createdAt, authorName: ctx.user.name, preview: versionPreview(parsed) } }, 201);
  });
}
