import { api, body, HttpError, mutation, requireDb } from "@/app/server/store";
import { dummyVerifyPassword, verifyPassword } from "@/app/server/password";
import { createSession, pruneSessions } from "@/app/server/session";
import { clearMockAuthCookie, jsonWithCookies, normalizeEmail } from "@/app/server/auth";
import { isSecureRequest } from "@/app/server/auth-guard";
import { clearRateLimit, clientIp, enforceRateLimit } from "@/app/server/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    const input = await body(request);
    const email = normalizeEmail(input.email);
    const password = typeof input.password === "string" ? input.password : "";
    const ipKey = "login:ip:" + clientIp(request);
    const acctKey = "login:acct:" + email;
    await enforceRateLimit(db, ipKey, { limit: 60, windowMs: 15 * 60 * 1000, message: "登录尝试过于频繁，请 15 分钟后再试。" });
    await enforceRateLimit(db, acctKey, { limit: 10, windowMs: 15 * 60 * 1000, message: "该账号登录失败次数过多，请稍后再试。" });

    const row = await db.prepare("SELECT u.id, u.name, u.email, c.password_hash AS hash, c.salt AS salt FROM users u JOIN user_credentials c ON c.user_id = u.id WHERE lower(u.email) = ? LIMIT 1")
      .bind(email).first<{ id: string; name: string; email: string; hash: string; salt: string }>();
    let valid = false;
    if (row) {
      valid = await verifyPassword(password, row.salt, row.hash);
    } else {
      await dummyVerifyPassword(password);
    }
    if (!row || !valid) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      throw new HttpError(401, "邮箱或密码不正确。");
    }
    await clearRateLimit(db, acctKey);
    await pruneSessions(db);
    const session = await createSession(db, row.id, isSecureRequest(request));
    return jsonWithCookies({ user: { id: row.id, name: row.name, email: row.email } }, 200, [session.cookie, clearMockAuthCookie()]);
  });
}
