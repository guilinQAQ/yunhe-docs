import { api, context, json } from "@/app/server/store";

export const dynamic = "force-dynamic";

// 当前空间的成员列表，用于评论 @ 提及。
export async function GET() {
  return api(async () => {
    const ctx = await context();
    const rows = await ctx.db.prepare("SELECT u.id, u.name, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, m.joined_at LIMIT 200").bind(ctx.workspace.id).all();
    return json({ members: rows.results });
  });
}
