import { env } from "cloudflare:workers";
import { createKvObjectStore, type ObjectStore } from "./storage";
import { getChatGPTUser } from "@/app/chatgpt-auth";

export type Role = "owner" | "editor" | "viewer";
export type Context = {
  db: D1Database;
  bucket: ObjectStore;
  user: { id: string; name: string; email: string };
  workspace: { id: string; name: string; role: Role };
};
export type FileRow = {
  id: string; workspace_id: string; parent_id: string | null; name: string;
  kind: "folder" | "file"; mime: string; size: number; object_key: string | null;
  owner_id: string; trashed: number; trash_group: string | null; version: number;
  created_at: string; updated_at: string;
};

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
export async function api(action: () => Promise<Response>) {
  try { return await action(); }
  catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    if (error instanceof Error && /UNIQUE constraint failed.*files|files_active_name_idx/i.test(error.message)) return json({ error: "此位置已存在同名文件或文件夹，请换个名称。" }, 409);
    console.error("Workspace request failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "服务暂时不可用，请稍后重试。" }, 500);
  }
}
export function mutation(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new HttpError(403, "请从本站页面提交操作。");
  }
  // 反向代理（例如 cloudflared 隧道）会把 Host 改成本机地址，Origin 仍是公网域名，
  // 这里把代理转发头也当作可信来源一起比对。
  const allowed = new Set<string>([new URL(request.url).origin]);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) allowed.add(forwardedProto + "://" + forwardedHost);
  // 反向代理会保留浏览器访问的 Host（请求实际打到本站），据此补上公网来源。
  const host = request.headers.get("host");
  if (host) { allowed.add("https://" + host); allowed.add("http://" + host); }
  if (!allowed.has(origin)) throw new HttpError(403, "请从本站页面提交操作。");
}
export async function body(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new HttpError(415, "请提交 JSON 数据。");
  const length = Number(request.headers.get("content-length") || "0");
  if (length > 32_768) throw new HttpError(413, "提交内容过大。");
  if (!request.body) throw new HttpError(400, "数据格式无效。");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength; if (total > 32_768) { await reader.cancel(); throw new HttpError(413, "提交内容过大。"); } chunks.push(value); }
  const data = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  const raw = new TextDecoder().decode(data);
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new HttpError(400, "数据格式无效。"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "数据格式无效。");
  return value as Record<string, unknown>;
}
export function validName(value: unknown) {
  if (typeof value !== "string") throw new HttpError(400, "请输入文件名称。");
  const name = value.trim().normalize("NFC");
  if (!name || name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(name) || name === "." || name === "..") {
    throw new HttpError(400, "名称须为 1–180 个字符，且不能包含斜杠或控制字符。");
  }
  return name;
}
export function parentValue(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 150) throw new HttpError(400, "文件夹无效。");
  return value;
}
export function writable(ctx: Context) {
  if (ctx.workspace.role === "viewer") throw new HttpError(403, "你拥有查看权限，编辑需要管理员授权。");
}
export function owner(ctx: Context) {
  if (ctx.workspace.role !== "owner") throw new HttpError(403, "只有空间管理员可以执行此操作。");
}
export async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
export function activity(ctx: Context, action: string, target: string) {
  return ctx.db.prepare("INSERT INTO activities (id, workspace_id, user_id, action, target, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), ctx.workspace.id, ctx.user.id, action, target, new Date().toISOString());
}
export function requireDb(): D1Database {
  if (!env.DB) throw new HttpError(503, "存储服务正在准备，请稍后重试。");
  return env.DB;
}
export async function context(fileId?: string): Promise<Context> {
  const identity = await getChatGPTUser();
  if (!identity) throw new HttpError(401, "请先登录云合账号，再访问你的协作空间。");
  const bucket = env.BUCKET ? (env.BUCKET as unknown as ObjectStore) : env.KV ? createKvObjectStore(env.KV) : null;
  if (!env.DB || !bucket) throw new HttpError(503, "存储服务正在准备，请稍后重试。");
  const db = env.DB;
  const now = new Date().toISOString();
  const user = { id: identity.userId, name: identity.displayName, email: identity.email };
  const personalId = `ws_${(await hash(user.id)).slice(0, 32)}`;
  await db.prepare("INSERT INTO users (id, name, email, active_workspace_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email")
    .bind(user.id, user.name, user.email, personalId, now).run();
  const results = await db.batch([
    db.prepare("INSERT OR IGNORE INTO workspaces (id, name, created_at) VALUES (?, ?, ?)").bind(personalId, "我的协作空间", now),
    db.prepare("INSERT OR IGNORE INTO memberships (workspace_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(personalId, user.id, now),
  ]);
  if (results[0].meta.changes > 0) await seedWorkspace(db, bucket, personalId, user.id, now);
  if (fileId !== undefined) {
    // A direct file link belongs to its own workspace, regardless of the space selected on the home page.
    // 文件级授权只做“提升”：空间里的查看者被单独授权某篇文档后，按编辑者处理。
    const workspace = await db.prepare("SELECT w.id, w.name, CASE WHEN m.role = 'viewer' AND EXISTS (SELECT 1 FROM file_grants g WHERE g.file_id = f.id AND g.user_id = m.user_id) THEN 'editor' ELSE m.role END AS role FROM files f JOIN memberships m ON m.workspace_id = f.workspace_id AND m.user_id = ? JOIN workspaces w ON w.id = f.workspace_id WHERE f.id = ?")
      .bind(user.id, fileId).first<Context["workspace"]>();
    if (!workspace) throw new HttpError(404, "文件不存在或你没有访问权限。");
    return { db, bucket, user, workspace };
  }
  let workspace = await db.prepare("SELECT w.id, w.name, m.role FROM users u JOIN memberships m ON m.workspace_id = u.active_workspace_id AND m.user_id = u.id JOIN workspaces w ON w.id = m.workspace_id WHERE u.id = ?")
    .bind(user.id).first<Context["workspace"]>();
  if (!workspace) {
    await db.prepare("UPDATE users SET active_workspace_id = ? WHERE id = ?").bind(personalId, user.id).run();
    workspace = { id: personalId, name: "我的协作空间", role: "owner" };
  }
  return { db, bucket, user, workspace };
}

async function seedWorkspace(db: D1Database, bucket: ObjectStore, workspaceId: string, userId: string, now: string) {
  const welcome = "# 欢迎来到云合\n\n这是属于你的真实在线协作空间。文件与操作记录存储在云端。\n\n## 开始协作\n\n1. 点击「上传文件」，上传你的第一个文件（单个不超过 20 MB）。\n2. 创建文件夹，整理项目资料。\n3. 先为指定同事开放站点访问权限，再点击「邀请成员」复制邀请链接。\n4. 对方使用 ChatGPT 登录后打开链接，即可加入这个空间。\n\n管理员可以管理成员；编辑者可以上传、整理和评论；查看者可以浏览、下载和收藏。\n\n文件删除后会进入回收站，恢复后可继续使用。只有管理员可以永久删除回收站内容。\n";
  const guide = "# 团队文件约定\n\n这是一份可以下载使用的示例说明文档。\n\n- 项目资料：保存正在进行的项目文件。\n- 团队文档：保存规范、会议记录与共享资料。\n- 设计素材：保存图片、演示文稿等资源。\n\n建议在文件名中包含清晰主题与日期，例如：产品讨论_2026-10-23.md。\n\n上传的文件仅对空间成员可见。请根据工作需要分配编辑或查看权限。\n";
  const folders = ["项目资料", "团队文档", "设计素材"];
  const statements: D1PreparedStatement[] = folders.map((name, i) => db.prepare("INSERT OR IGNORE INTO files (id, workspace_id, parent_id, name, kind, mime, size, owner_id, trashed, version, created_at, updated_at) VALUES (?, ?, NULL, ?, 'folder', '', 0, ?, 0, 1, ?, ?)")
    .bind(`${workspaceId}_folder_${i}`, workspaceId, name, userId, now, now));
  const docs = [{ name: "欢迎使用云合.md", text: welcome, parent: null }, { name: "团队文件约定.md", text: guide, parent: `${workspaceId}_folder_1` }];
  try {
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const key = `${workspaceId}/onboarding-${i}.md`;
      const data = new TextEncoder().encode(doc.text);
      await bucket.put(key, data, { httpMetadata: { contentType: "text/markdown; charset=utf-8" } });
      statements.push(db.prepare("INSERT OR IGNORE INTO files (id, workspace_id, parent_id, name, kind, mime, size, object_key, owner_id, trashed, version, created_at, updated_at) VALUES (?, ?, ?, ?, 'file', 'text/markdown', ?, ?, ?, 0, 1, ?, ?)")
        .bind(`${workspaceId}_doc_${i}`, workspaceId, doc.parent, doc.name, data.byteLength, key, userId, now, now));
    }
    await db.batch(statements);
  } catch (error) { console.error("Could not create onboarding documents", error instanceof Error ? error.message : "unknown"); }
}

export async function getFile(ctx: Context, id: string, allowTrashed = false) {
  const file = await ctx.db.prepare("SELECT * FROM files WHERE id = ? AND workspace_id = ?").bind(id, ctx.workspace.id).first<FileRow>();
  if (!file || (!allowTrashed && file.trashed)) throw new HttpError(404, "文件不存在或你没有访问权限。");
  return file;
}
export async function checkParent(ctx: Context, parentId: string | null) {
  if (!parentId) return;
  const parent = await getFile(ctx, parentId);
  if (parent.kind !== "folder") throw new HttpError(400, "目标必须是文件夹。");
}
export async function uniqueName(ctx: Context, name: string, parentId: string | null, exceptId = "") {
  const existing = await ctx.db.prepare("SELECT id FROM files WHERE workspace_id = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND trashed = 0 AND id != ? LIMIT 1")
    .bind(ctx.workspace.id, parentId, name, exceptId).first();
  if (existing) throw new HttpError(409, "此位置已存在同名文件或文件夹，请换个名称。");
}
export const treeSql = "WITH RECURSIVE tree(id) AS (SELECT id FROM files WHERE id = ? AND workspace_id = ? UNION ALL SELECT f.id FROM files f JOIN tree t ON f.parent_id = t.id WHERE f.workspace_id = ?)";
export type RouteParams = { params: Promise<{ id: string }> };



