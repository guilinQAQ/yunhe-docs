import { api, context, getFile, HttpError, json, mutation, RouteParams, writable } from "@/app/server/store";
import { SHARE_TOKEN_PATTERN } from "@/app/server/share";

export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, route: RouteParams & { params: Promise<{ id: string; tokenHash: string }> }) {
  return api(async () => {
    mutation(_request);
    const { id, tokenHash } = await route.params;
    if (!SHARE_TOKEN_PATTERN.test(tokenHash) && !/^[0-9a-f-]{36}$/i.test(tokenHash)) throw new HttpError(400, "分享链接标识无效。");
    const ctx = await context(id);
    await getFile(ctx, id);
    writable(ctx);
    const result = await ctx.db.prepare("DELETE FROM share_links WHERE file_id = ? AND token_hash = ?").bind(id, tokenHash).run();
    if (!result.meta.changes) throw new HttpError(404, "分享链接不存在或已被撤销。");
    return json({ ok: true });
  });
}
