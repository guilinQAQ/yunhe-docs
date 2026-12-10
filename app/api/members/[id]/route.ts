import { activity, api, body, context, HttpError, json, mutation, owner, RouteParams } from "@/app/server/store";
export const dynamic = "force-dynamic";
export async function PATCH(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request); const ctx = await context(); owner(ctx); const { id } = await route.params; const input = await body(request);
    if (input.role !== "editor" && input.role !== "viewer") throw new HttpError(400, "成员权限只能设为编辑者或查看者。");
    const member = await ctx.db.prepare("SELECT u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?").bind(ctx.workspace.id, id).first<{name: string; role: string}>();
    if (!member) throw new HttpError(404, "该成员不在此空间。");
    if (member.role === "owner") throw new HttpError(403, "不能修改空间管理员的权限。");
    await ctx.db.batch([ctx.db.prepare("UPDATE memberships SET role = ? WHERE workspace_id = ? AND user_id = ? AND role != 'owner'").bind(input.role, ctx.workspace.id, id), activity(ctx, "更新了成员权限", `${member.name} · ${input.role === "editor" ? "编辑者" : "查看者"}`)]);
    return json({ ok: true });
  });
}
export async function DELETE(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request); const ctx = await context(); owner(ctx); const { id } = await route.params;
    const member = await ctx.db.prepare("SELECT u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?").bind(ctx.workspace.id, id).first<{name: string; role: string}>();
    if (!member) throw new HttpError(404, "该成员不在此空间。");
    if (member.role === "owner") throw new HttpError(403, "不能移除空间管理员。");
    const clearGrants = ctx.db.prepare("DELETE FROM file_grants WHERE user_id = ? AND file_id IN (SELECT id FROM files WHERE workspace_id = ?)").bind(id, ctx.workspace.id);
    await ctx.db.batch([ctx.db.prepare("DELETE FROM memberships WHERE workspace_id = ? AND user_id = ? AND role != 'owner'").bind(ctx.workspace.id, id), ctx.db.prepare("DELETE FROM invites WHERE workspace_id = ?").bind(ctx.workspace.id), clearGrants, activity(ctx, "移除了成员", member.name)]);
    return json({ ok: true, invitesRevoked: true });
  });
}
