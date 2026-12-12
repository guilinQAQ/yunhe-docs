import { HttpError } from "./store";

export function clientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  return "local";
}

export async function enforceRateLimit(
  db: D1Database,
  key: string,
  options: { limit: number; windowMs: number; message?: string },
): Promise<void> {
  const now = Date.now();
  const resetAt = now + options.windowMs;
  const row = await db
    .prepare(
      "INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END, reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END RETURNING count, reset_at",
    )
    .bind(key, resetAt, now, now)
    .first<{ count: number; reset_at: number }>();

  if (Math.random() < 0.05) {
    await db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(now).run().catch(() => undefined);
  }

  if (Number(row?.count || 0) > options.limit) {
    throw new HttpError(429, options.message || "操作过于频繁，请稍后再试。");
  }
}

export async function clearRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run().catch(() => undefined);
}
