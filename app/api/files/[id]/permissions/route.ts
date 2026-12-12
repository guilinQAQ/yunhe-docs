import { env } from "cloudflare:workers";
import { activity, api, body, context, getFile, HttpError, json, mutation, owner, RouteParams } from "@/app/server/store";
import { kickRealtimeUser } from "@/worker/realtime";

export const dynamic = "force-dynamic";

// 文件级编辑授权：空间里的查看者可以被单独允许编辑某篇文档；管理员始终拥有全部权限。
export async function GET(_request: Request, route: RouteParams) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    const rows = await ctx.db.prepare("SELECT u.id AS userId, u.name, u.email, m.role, CASE WHEN g.user_id IS NULL THEN 0 ELSE 1 END AS granted FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN file_grants g ON g.file_id = ? AND g.user_id = m.user_id WHERE m.workspace_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, u.name LIMIT 200").bind(id, ctx.workspace.id).all<{ userId: string; name: string; email: string; role: string; granted: number }>();
    return json({
      file: { id, name: file.name },
      currentUserId: ctx.user.id,
      role: ctx.workspace.role,
      canManage: ctx.workspace.role === "owner",
      members: rows.results.map((row) => ({
        userId: row.userId, name: row.name, email: row.email,
        role: row.role, granted: row.granted === 1,
        effectiveRole: row.role === "viewer" && row.granted === 1 ? "editor" : row.role,
      })),
    });
  });
}

export async function PUT(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    owner(ctx);
    const file = await getFile(ctx, id);
    if (file.kind !== "file") throw new HttpError(400, "只能对单个文件开放编辑权限，不能对文件夹单独授权。");
    const input = await body(request);
    const userId = typeof input.userId === "string" ? input.userId : "";
    const canEdit = input.canEdit === true;
    if (!userId) throw new HttpError(400, "请选择成员。");
    const member = await ctx.db.prepare("SELECT u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?").bind(ctx.workspace.id, userId).first<{ name: string; role: string }>();
    if (!member) throw new HttpError(404, "该成员不在此空间。");
    if (member.role === "owner") throw new HttpError(400, "管理员始终可以编辑文档。");
    if (canEdit && member.role !== "viewer") throw new HttpError(400, "该成员已经是编辑者，无需单独授权。");
    const statements: D1PreparedStatement[] = canEdit
      ? [ctx.db.prepare("INSERT OR REPLACE INTO file_grants (file_id, user_id, role, created_at) VALUES (?, ?, 'editor', ?)").bind(id, userId, new Date().toISOString())]
      : [ctx.db.prepare("DELETE FROM file_grants WHERE file_id = ? AND user_id = ?").bind(id, userId)];
    statements.push(activity(ctx, canEdit ? "单独开放了文档编辑权限" : "收回了单独的文档编辑权限", member.name + " · " + file.name));
    await ctx.db.batch(statements);
    if (!canEdit) await kickRealtimeUser(env.REALTIME, id, userId, true);
    return json({ ok: true, canEdit });
  });
}
