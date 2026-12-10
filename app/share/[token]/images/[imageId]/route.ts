import { cookies } from "next/headers";
import { env } from "cloudflare:workers";
import { api, HttpError, requireDb } from "@/app/server/store";
import { createKvObjectStore, type ObjectStore } from "@/app/server/storage";
import { hashShareToken, shareAccessCookie, SHARE_TOKEN_PATTERN } from "@/app/server/share";

export const dynamic = "force-dynamic";

type Row = { fileId: string; passwordHash: string | null; expiresAt: string | null; trashed: number };

// 公开只读分享中的图片：沿用分享 token 与可选访问密码，不要求登录。
export async function GET(_request: Request, route: { params: Promise<{ token: string; imageId: string }> }) {
  return api(async () => {
    const { token, imageId } = await route.params;
    if (!SHARE_TOKEN_PATTERN.test(token) || !/^[0-9a-f-]{36}$/i.test(imageId)) throw new HttpError(404, "图片不存在。");
    const tokenHash = await hashShareToken(token);
    const db = requireDb();
    const row = await db.prepare(
      "SELECT s.file_id AS fileId, s.password_hash AS passwordHash, s.expires_at AS expiresAt, f.trashed FROM share_links s JOIN files f ON f.id = s.file_id WHERE s.token_hash = ?"
    ).bind(tokenHash).first<Row>();
    if (!row || row.trashed || (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now())) throw new HttpError(404, "分享链接不存在或已失效。");
    if (row.passwordHash) {
      const expected = await shareAccessCookie(tokenHash, row.passwordHash);
      const provided = (await cookies()).get(expected.name)?.value;
      if (provided !== expected.value) throw new HttpError(403, "请先输入访问密码。");
    }
    const image = await db.prepare("SELECT object_key, mime FROM document_images WHERE id = ? AND file_id = ?")
      .bind(imageId, row.fileId).first<{ object_key: string; mime: string }>();
    if (!image) throw new HttpError(404, "图片不存在或已被删除。");
    const bucket: ObjectStore | null = env.BUCKET ? (env.BUCKET as unknown as ObjectStore) : env.KV ? createKvObjectStore(env.KV) : null;
    if (!bucket) throw new HttpError(503, "图片存储暂不可用。");
    const object = await bucket.get(image.object_key);
    if (!object) throw new HttpError(404, "图片内容暂时不可用。");
    return new Response(object.body, {
      headers: {
        "Content-Type": image.mime,
        "Content-Length": String(object.size),
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  });
}
