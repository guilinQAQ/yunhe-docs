import { api, context, json } from "@/app/server/store";
export const dynamic = "force-dynamic";
export async function GET() {
  return api(async () => {
    const ctx = await context();
    const [files, members, activities, spaces] = await Promise.all([
      ctx.db.prepare("SELECT f.id, f.name, f.kind, f.mime, f.size, f.parent_id AS parentId, f.updated_at AS updatedAt, f.created_at AS createdAt, f.version, f.trashed, f.owner_id AS ownerId, u.name AS ownerName, CASE WHEN s.file_id IS NULL THEN 0 ELSE 1 END AS starred FROM files f JOIN users u ON u.id = f.owner_id LEFT JOIN stars s ON s.file_id = f.id AND s.user_id = ? WHERE f.workspace_id = ? ORDER BY f.kind DESC, f.updated_at DESC LIMIT 1000").bind(ctx.user.id, ctx.workspace.id).all<Record<string, unknown>>(),
      ctx.db.prepare("SELECT u.id, u.name, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, m.joined_at LIMIT 200").bind(ctx.workspace.id).all(),
      ctx.db.prepare("SELECT a.id, u.name AS actor, a.action, a.target, a.created_at AS createdAt FROM activities a JOIN users u ON u.id = a.user_id WHERE a.workspace_id = ? ORDER BY a.created_at DESC LIMIT 80").bind(ctx.workspace.id).all(),
      ctx.db.prepare("SELECT w.id, w.name, m.role FROM memberships m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY m.joined_at LIMIT 100").bind(ctx.user.id).all(),
    ]);
    return json({ user: ctx.user, workspace: ctx.workspace, files: files.results.map((f) => ({ ...f, starred: !!f.starred, trashed: !!f.trashed })), members: members.results, activities: activities.results, workspaces: spaces.results, storageBytes: files.results.reduce((sum, f) => sum + Number(f.size), 0) });
  });
}
