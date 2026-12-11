import { api, context, json } from "@/app/server/store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const ctx = await context();
    const url = new URL(request.url);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20) || 20));
    const [list, unread] = await Promise.all([
      ctx.db.prepare("SELECT n.id, n.kind, n.file_id AS fileId, f.name AS fileName, f.mime AS fileMime, n.comment_id AS commentId, u.name AS actorName, n.preview, n.read_at AS readAt, n.created_at AS createdAt FROM notifications n JOIN users u ON u.id = n.actor_id LEFT JOIN files f ON f.id = n.file_id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT ?").bind(ctx.user.id, limit).all(),
      ctx.db.prepare("SELECT count(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(ctx.user.id).first<{ total: number }>(),
    ]);
    return json({ notifications: list.results, unreadCount: Number(unread?.total || 0) });
  });
}
