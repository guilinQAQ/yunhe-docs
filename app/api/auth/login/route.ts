import { api, body, HttpError, mutation, requireDb } from "@/app/server/store";
import { verifyPassword } from "@/app/server/password";
import { createSession, pruneSessions } from "@/app/server/session";
import { clearMockAuthCookie, jsonWithCookies, normalizeEmail } from "@/app/server/auth";
import { isSecureRequest } from "@/app/server/auth-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    const input = await body(request);
    const email = normalizeEmail(input.email);
    const password = typeof input.password === "string" ? input.password : "";
    const row = await db.prepare("SELECT u.id, u.name, u.email, c.password_hash AS hash, c.salt AS salt FROM users u JOIN user_credentials c ON c.user_id = u.id WHERE lower(u.email) = ? LIMIT 1")
      .bind(email).first<{ id: string; name: string; email: string; hash: string; salt: string }>();
    const valid = row ? await verifyPassword(password, row.salt, row.hash) : false;
    if (!row || !valid) {
      // 稍作延迟，降低局域网内的暴力尝试速度。
      await new Promise((resolve) => setTimeout(resolve, 250));
      throw new HttpError(401, "邮箱或密码不正确。");
    }
    await pruneSessions(db);
    const session = await createSession(db, row.id, isSecureRequest(request));
    return jsonWithCookies({ user: { id: row.id, name: row.name, email: row.email } }, 200, [session.cookie, clearMockAuthCookie()]);
  });
}
