import { api, HttpError, json, type RouteParams } from "@/app/server/store";
import { documentContext, presence } from "@/app/server/documents";
export const dynamic = "force-dynamic";
export async function GET(request: Request, route: RouteParams) {
  return api(async () => {
    const { id } = await route.params; const {ctx,file} = await documentContext(id);
    const url = new URL(request.url), after = Number(url.searchParams.get("after") || 0), limit = Number(url.searchParams.get("limit") || 100);
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, "同步游标无效。");
    const result = await ctx.db.prepare('SELECT seq, update_id AS updateId, payload AS "update" FROM document_updates WHERE file_id = ? AND seq > ? ORDER BY seq LIMIT ?').bind(id, after, limit + 1).all<{seq:number;updateId:string;update:string}>();
    const updates = result.results.slice(0, limit);
    return json({ document: {id, name:file.name, mime:file.mime, updatedAt:file.updated_at, version:file.version}, user:ctx.user, workspace:ctx.workspace, role:ctx.workspace.role, updates, cursor:updates.at(-1)?.seq ?? after, hasMore:result.results.length > limit, presence:await presence(ctx,id) });
  });
}
