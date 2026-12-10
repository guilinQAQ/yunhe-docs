import { activity, api, body, context, hash, HttpError, json, mutation, Role } from "@/app/server/store";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return api(async () => {
    mutation(request); const ctx = await context(); const input = await body(request);
    if (typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) throw new HttpError(400, "邀请链接无效。");
    const invite = await ctx.db.prepare("SELECT i.workspace_id, i.role, w.name FROM invites i JOIN workspaces w ON w.id = i.workspace_id JOIN memberships creator ON creator.workspace_id = i.workspace_id AND creator.user_id = i.created_by AND creator.role = 'owner' WHERE i.token_hash = ? AND i.expires_at > ?").bind(await hash(input.token), new Date().toISOString()).first<{ workspace_id: string; role: Role; name: string }>();
    if (!invite) throw new HttpError(410, "邀请链接已失效，请联系管理员获取新链接。");
    const existing = await ctx.db.prepare("SELECT role FROM memberships WHERE workspace_id = ? AND user_id = ?").bind(invite.workspace_id, ctx.user.id).first<{role: Role}>();
    const workspace = { id: invite.workspace_id, name: invite.name, role: existing?.role || invite.role };
    const statements = [ctx.db.prepare("INSERT OR IGNORE INTO memberships (workspace_id, user_id, role, joined_at) SELECT i.workspace_id, ?, i.role, ? FROM invites i JOIN memberships creator ON creator.workspace_id = i.workspace_id AND creator.user_id = i.created_by AND creator.role = 'owner' WHERE i.token_hash = ? AND i.expires_at > ?").bind(ctx.user.id, new Date().toISOString(), await hash(input.token), new Date().toISOString()), ctx.db.prepare("UPDATE users SET active_workspace_id = ? WHERE id = ? AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ?)").bind(invite.workspace_id, ctx.user.id, invite.workspace_id, ctx.user.id)];
    if (!existing) statements.push(activity({ ...ctx, workspace }, "加入了协作空间", invite.name));
    await ctx.db.batch(statements);
    const current = await ctx.db.prepare("SELECT role FROM memberships WHERE workspace_id = ? AND user_id = ?").bind(invite.workspace_id, ctx.user.id).first<{role: Role}>();
    if (!current) throw new HttpError(410, "邀请链接已失效，请联系管理员获取新链接。");
    return json({ ok: true, workspace: { ...workspace, role: current.role } });
  });
}
