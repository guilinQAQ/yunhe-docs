import { api, body, context, HttpError, json, mutation } from "@/app/server/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const ctx = await context();
    const input = await body(request);
    const now = new Date().toISOString();
    if (input.all === true) {
      await ctx.db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(now, ctx.user.id).run();
    } else {
      const ids = Array.isArray(input.ids) ? input.ids.filter((value): value is string => typeof value === "string" && value.length > 0).slice(0, 100) : [];
      if (!ids.length) throw new HttpError(400, "请选择要标记的通知。");
      const placeholders = ids.map(() => "?").join(",");
      await ctx.db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND id IN (" + placeholders + ")").bind(now, ctx.user.id, ...ids).run();
    }
    const unread = await ctx.db.prepare("SELECT count(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(ctx.user.id).first<{ total: number }>();
    return json({ ok: true, unreadCount: Number(unread?.total || 0) });
  });
}
