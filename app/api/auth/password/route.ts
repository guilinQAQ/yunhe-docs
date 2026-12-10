import { api, body, HttpError, json, mutation, requireDb } from "@/app/server/store";
import { hashPassword, validatePassword, verifyPassword } from "@/app/server/password";
import { hashToken, parseCookies, resolveSessionUser, SESSION_COOKIE } from "@/app/server/session";

export const dynamic = "force-dynamic";

// 修改当前账号的密码：校验当前密码，更新 PBKDF2 哈希，并让其他设备上的会话立即失效。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE] ?? "";
    const user = await resolveSessionUser(db, token);
    if (!user) throw new HttpError(401, "请先登录。");

    const input = await body(request);
    const currentPassword = typeof input.currentPassword === "string" ? input.currentPassword : "";
    if (!currentPassword) throw new HttpError(400, "请输入当前密码。");

    const credentials = await db.prepare("SELECT password_hash AS hash, salt AS salt FROM user_credentials WHERE user_id = ? LIMIT 1")
      .bind(user.id).first<{ hash: string; salt: string }>();
    if (!credentials) throw new HttpError(400, "当前账号尚未设置密码。");

    const valid = await verifyPassword(currentPassword, credentials.salt, credentials.hash);
    if (!valid) throw new HttpError(400, "当前密码不正确。");

    let newPassword: string;
    try { newPassword = validatePassword(input.newPassword); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "密码无效。"); }

    const { salt, hash } = await hashPassword(newPassword);
    const tokenHash = await hashToken(token);
    await db.batch([
      db.prepare("UPDATE user_credentials SET password_hash = ?, salt = ? WHERE user_id = ?").bind(hash, salt, user.id),
      // 当前设备的会话保留，其余设备需要重新登录。
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(user.id, tokenHash),
    ]);

    return json({ ok: true });
  });
}
