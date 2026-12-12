import { api, body, context, getFile, HttpError, json, mutation, RouteParams, writable } from "@/app/server/store";
import { chunkArray } from "@/app/server/sql-chunks";

export const dynamic = "force-dynamic";

// 解决 / 重新打开一条讨论。只有主评论可以标记解决，回复跟随所属讨论的状态。
export async function PATCH(request: Request, route: RouteParams & { params: Promise<{ id: string; commentId: string }> }) {
  return api(async () => {
    mutation(request);
    const { id, commentId } = await route.params;
    const ctx = await context(id);
    writable(ctx);
    await getFile(ctx, id);
    const input = await body(request);
    const row = await ctx.db.prepare("SELECT id, parent_id, user_id FROM comments WHERE id = ? AND file_id = ?").bind(commentId, id).first<{ id: string; parent_id: string | null; user_id: string }>();
    if (!row) throw new HttpError(404, "讨论不存在或已被删除。");
    if ("body" in input) {
      if (row.user_id !== ctx.user.id) throw new HttpError(403, "只能编辑自己的评论。");
      if (typeof input.body !== "string" || !input.body.trim() || input.body.trim().length > 4000) throw new HttpError(400, "评论须为 1–4000 个字符。");
      await ctx.db.prepare("UPDATE comments SET body = ? WHERE id = ?").bind(input.body.trim(), commentId).run();
      return json({ id: commentId, body: input.body.trim() });
    }
    if (typeof input.resolved !== "boolean") throw new HttpError(400, "请指定解决状态。");
    if (row.parent_id) throw new HttpError(400, "只能解决主评论。");
    const resolvedAt = input.resolved ? new Date().toISOString() : null;
    await ctx.db.prepare("UPDATE comments SET resolved_at = ? WHERE id = ?").bind(resolvedAt, commentId).run();
    return json({ id: commentId, resolvedAt });
  });
}

export async function DELETE(request: Request, route: RouteParams & { params: Promise<{ id: string; commentId: string }> }) {
  return api(async () => {
    mutation(request);
    const { id, commentId } = await route.params;
    const ctx = await context(id);
    await getFile(ctx, id);
    const row = await ctx.db.prepare("SELECT id, parent_id, user_id FROM comments WHERE id = ? AND file_id = ?").bind(commentId, id).first<{ id: string; parent_id: string | null; user_id: string }>();
    if (!row) throw new HttpError(404, "讨论不存在或已被删除。");
    const isOwner = ctx.workspace.role === "owner";
    if (row.user_id !== ctx.user.id && !isOwner) throw new HttpError(403, "只能删除自己的评论。");
    const ids = [commentId];
    if (!row.parent_id) {
      const replies = await ctx.db.prepare("SELECT id FROM comments WHERE file_id = ? AND parent_id = ?").bind(id, commentId).all<{ id: string }>();
      for (const reply of replies.results) ids.push(reply.id);
    }
    const statements: D1PreparedStatement[] = [];
    for (const batch of chunkArray(ids, 50)) {
      const placeholders = batch.map(() => "?").join(",");
      statements.push(ctx.db.prepare("DELETE FROM notifications WHERE comment_id IN (" + placeholders + ")").bind(...batch));
      statements.push(ctx.db.prepare("DELETE FROM comments WHERE file_id = ? AND id IN (" + placeholders + ")").bind(id, ...batch));
    }
    await ctx.db.batch(statements);
    return json({ ok: true, deleted: ids.length });
  });
}
