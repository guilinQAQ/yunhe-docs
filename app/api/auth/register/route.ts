import { api, body, HttpError, mutation, requireDb } from "@/app/server/store";
import { hashPassword, validatePassword } from "@/app/server/password";
import { createSession, pruneSessions } from "@/app/server/session";
import { clearMockAuthCookie, displayName, jsonWithCookies, normalizeEmail } from "@/app/server/auth";
import { isSecureRequest } from "@/app/server/auth-guard";
import { clientIp, enforceRateLimit } from "@/app/server/rate-limit";

export const dynamic = "force-dynamic";

// 本地账号注册：邮箱 + 密码。禁止公开接口直接接管已有账号，并发冲突统一返回 409。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    await enforceRateLimit(db, "register:ip:" + clientIp(request), {
      limit: 25,
      windowMs: 15 * 60 * 1000,
      message: "注册请求过于频繁，请稍后再试。",
    });
    const input = await body(request);
    const email = normalizeEmail(input.email);
    let password: string;
    try { password = validatePassword(input.password); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "密码无效。"); }
    const name = displayName(input.name, email);
    const now = new Date().toISOString();

    const existing = await db.prepare("SELECT id FROM users WHERE lower(email) = ? LIMIT 1")
      .bind(email).first<{ id: string }>();
    if (existing) throw new HttpError(409, "这个邮箱已经注册过了，请直接登录。");

    const userId = crypto.randomUUID();
    const { salt, hash } = await hashPassword(password);
    try {
      await db.batch([
        db.prepare("INSERT INTO users (id, name, email, active_workspace_id, created_at) VALUES (?, ?, ?, NULL, ?)").bind(userId, name, email, now),
        db.prepare("INSERT INTO user_credentials (user_id, password_hash, salt, created_at) VALUES (?, ?, ?, ?)").bind(userId, hash, salt, now),
      ]);
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed.*users|users_email_lower_idx/i.test(error.message)) {
        throw new HttpError(409, "这个邮箱已经注册过了，请直接登录。");
      }
      throw error;
    }

    await pruneSessions(db);
    const session = await createSession(db, userId, isSecureRequest(request));
    return jsonWithCookies({ user: { id: userId, name, email } }, 201, [session.cookie, clearMockAuthCookie()]);
  });
}
