import { api, HttpError, mutation, requireDb } from "@/app/server/store";
import { formatShareAccessCookie, isSecureRequest } from "@/app/server/auth-guard";
import { hashShareToken, shareAccessCookie, SHARE_TOKEN_PATTERN, verifySharePassword } from "@/app/server/share";

export const dynamic = "force-dynamic";

// 公开分享密码校验：成功后在 /share/<token> 路径下写入一个由密码哈希派生的 HttpOnly Cookie。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const form = await request.formData();
    const token = String(form.get("token") || "");
    const password = String(form.get("password") || "");
    if (!SHARE_TOKEN_PATTERN.test(token)) throw new HttpError(400, "分享链接无效。");
    const tokenHash = await hashShareToken(token);
    const db = requireDb();
    const row = await db
      .prepare("SELECT s.password_hash AS passwordHash, s.expires_at AS expiresAt, f.trashed FROM share_links s JOIN files f ON f.id = s.file_id WHERE s.token_hash = ?")
      .bind(tokenHash)
      .first<{ passwordHash: string | null; expiresAt: string | null; trashed: number }>();
    if (!row || row.trashed || (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now())) {
      throw new HttpError(404, "分享链接不存在或已失效。");
    }
    if (row.passwordHash && !(await verifySharePassword(password, row.passwordHash))) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return Response.redirect(new URL("/share/" + token + "?error=1", request.url), 303);
    }
    const cookie = await shareAccessCookie(tokenHash, row.passwordHash || "");
    const response = new Response(null, { status: 303, headers: { Location: "/share/" + token, "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", formatShareAccessCookie(cookie, token, isSecureRequest(request)));
    return response;
  });
}
