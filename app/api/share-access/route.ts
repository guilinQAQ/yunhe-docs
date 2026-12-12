import { api, HttpError, mutation, requireDb } from "@/app/server/store";
import { formatShareAccessCookie, isSecureRequest } from "@/app/server/auth-guard";
import { hashShareToken, shareAccessCookie, SHARE_TOKEN_PATTERN, verifySharePassword } from "@/app/server/share";
import { clearRateLimit, clientIp, enforceRateLimit } from "@/app/server/rate-limit";

export const dynamic = "force-dynamic";

const MAX_SHARE_FORM_BYTES = 8_192;

async function readBoundedForm(request: Request): Promise<FormData> {
  if (Number(request.headers.get("content-length") || "0") > MAX_SHARE_FORM_BYTES) {
    throw new HttpError(413, "提交内容过大。");
  }
  if (!request.body) throw new HttpError(400, "请提交访问密码。");
  const contentType = request.headers.get("content-type") || "";
  let received = 0;
  const stream = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > MAX_SHARE_FORM_BYTES) throw new HttpError(413, "提交内容过大。");
        controller.enqueue(chunk);
      },
    }),
  );
  try {
    return await new Response(stream, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new HttpError(received > MAX_SHARE_FORM_BYTES ? 413 : 400, received > MAX_SHARE_FORM_BYTES ? "提交内容过大。" : "提交格式无效。");
  }
}

// 公开分享密码校验：成功后在 /share/<token> 路径下写入一个由密码哈希派生的 HttpOnly Cookie。
export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    await enforceRateLimit(db, "share:ip:" + clientIp(request), {
      limit: 40,
      windowMs: 15 * 60 * 1000,
      message: "验证请求过于频繁，请稍后再试。",
    });
    const form = await readBoundedForm(request);
    const token = String(form.get("token") || "");
    const password = String(form.get("password") || "");
    if (!SHARE_TOKEN_PATTERN.test(token)) throw new HttpError(400, "分享链接无效。");
    const tokenHash = await hashShareToken(token);
    const tokenKey = "share:token:" + tokenHash;
    await enforceRateLimit(db, tokenKey, {
      limit: 10,
      windowMs: 15 * 60 * 1000,
      message: "该链接密码尝试次数过多，请 15 分钟后再试。",
    });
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
    await clearRateLimit(db, tokenKey);
    const cookie = await shareAccessCookie(tokenHash, row.passwordHash || "");
    const response = new Response(null, { status: 303, headers: { Location: "/share/" + token, "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", formatShareAccessCookie(cookie, token, isSecureRequest(request)));
    return response;
  });
}
