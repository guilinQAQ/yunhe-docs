import { activity, api, body, context, HttpError, json, mutation, owner, validName } from "@/app/server/store";
export const dynamic = "force-dynamic";
export async function PATCH(request: Request) {
  return api(async () => {
    mutation(request); const ctx = await context(); const input = await body(request);
    if (typeof input.id === "string") { const membership = await ctx.db.prepare("SELECT w.id, w.name, m.role FROM memberships m JOIN workspaces w ON w.id = m.workspace_id WHERE m.workspace_id = ? AND m.user_id = ?").bind(input.id, ctx.user.id).first(); if (!membership) throw new HttpError(403, "你不是此空间的成员。"); await ctx.db.prepare("UPDATE users SET active_workspace_id = ? WHERE id = ?").bind(input.id, ctx.user.id).run(); return json({ ok: true, workspace: membership }); }
    owner(ctx); const name = validName(input.name); if (name.length > 50) throw new HttpError(400, "空间名称不能超过 50 个字符。");
    await ctx.db.batch([ctx.db.prepare("UPDATE workspaces SET name = ? WHERE id = ?").bind(name, ctx.workspace.id), activity(ctx, "重命名了空间", name)]); return json({ ok: true });
  });
}
