import { api, body, HttpError, mutation, requireDb } from "@/app/server/store";
import { hashPassword, validatePassword } from "@/app/server/password";
import { createSession, pruneSessions } from "@/app/server/session";
import { clearMockAuthCookie, displayName, jsonWithCookies, normalizeEmail } from "@/app/server/auth";
import { isSecureRequest } from "@/app/server/auth-guard";

export const dynamic = "force-dynamic";

// 本地账号注册：邮箱 + 密码。若邮箱对应一个还没有密码的既有账号（例如演示账号），则把密码补到该账号上，保留原有数据。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    const input = await body(request);
    const email = normalizeEmail(input.email);
    let password: string;
    try { password = validatePassword(input.password); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "密码无效。"); }
    const name = displayName(input.name, email);
    const now = new Date().toISOString();

    const existing = await db.prepare("SELECT u.id, c.user_id AS credential FROM users u LEFT JOIN user_credentials c ON c.user_id = u.id WHERE lower(u.email) = ? LIMIT 1")
      .bind(email).first<{ id: string; credential: string | null }>();

    let userId: string;
    const { salt, hash } = await hashPassword(password);
    if (existing) {
      if (existing.credential) throw new HttpError(409, "这个邮箱已经注册过了，请直接登录。");
      userId = existing.id;
      await db.batch([
        db.prepare("INSERT INTO user_credentials (user_id, password_hash, salt, created_at) VALUES (?, ?, ?, ?)").bind(userId, hash, salt, now),
        db.prepare("UPDATE users SET name = ?, email = ? WHERE id = ?").bind(name, email, userId),
      ]);
    } else {
      userId = crypto.randomUUID();
      await db.batch([
        db.prepare("INSERT INTO users (id, name, email, active_workspace_id, created_at) VALUES (?, ?, ?, NULL, ?)").bind(userId, name, email, now),
        db.prepare("INSERT INTO user_credentials (user_id, password_hash, salt, created_at) VALUES (?, ?, ?, ?)").bind(userId, hash, salt, now),
      ]);
    }

    await pruneSessions(db);
    const session = await createSession(db, userId, isSecureRequest(request));
    return jsonWithCookies({ user: { id: userId, name, email } }, 201, [session.cookie, clearMockAuthCookie()]);
  });
}
