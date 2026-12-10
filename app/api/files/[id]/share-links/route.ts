import { api, body, context, getFile, HttpError, json, mutation, RouteParams, writable } from "@/app/server/store";
import { DOCUMENT_MIME } from "@/app/server/documents";
import { hashSharePassword, hashShareToken, randomShareToken, SHARE_TOKEN_PATTERN } from "@/app/server/share";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, route: RouteParams) {
  return api(async () => {
    const { id } = await route.params;
    const ctx = await context(id);
    await getFile(ctx, id);
    const rows = await ctx.db.prepare("SELECT s.token_hash AS id, s.expires_at AS expiresAt, s.created_at AS createdAt, s.password_hash IS NOT NULL AS hasPassword, u.name AS creatorName FROM share_links s JOIN users u ON u.id = s.created_by WHERE s.file_id = ? ORDER BY s.created_at DESC").bind(id).all();
    return json({ links: rows.results });
  });
}

export async function POST(request: Request, route: RouteParams) {
  return api(async () => {
    mutation(request);
    const { id } = await route.params;
    const ctx = await context(id);
    const file = await getFile(ctx, id);
    writable(ctx);
    if (file.mime !== DOCUMENT_MIME) throw new HttpError(400, "只有在线文档可以创建公开分享链接。");
    const input = await body(request);
    let expiresDays: number | null = null;
    if (input.expiresDays !== undefined && input.expiresDays !== null) {
      const value = Number(input.expiresDays);
      if (!Number.isInteger(value) || value < 1 || value > 90) throw new HttpError(400, "有效期须为 1–90 天，或留空表示永久。");
      expiresDays = value;
    }
    let passwordHash: string | null = null;
    if (input.password !== undefined && input.password !== null && input.password !== "") {
      if (typeof input.password !== "string" || input.password.length < 4 || input.password.length > 64) throw new HttpError(400, "访问密码须为 4–64 个字符。");
      passwordHash = await hashSharePassword(input.password);
    }
    const token = randomShareToken();
    const tokenHash = await hashShareToken(token);
    const createdAt = new Date().toISOString();
    const expiresAt = expiresDays ? new Date(Date.now() + expiresDays * 86400_000).toISOString() : null;
    await ctx.db.prepare("INSERT INTO share_links (token_hash, file_id, workspace_id, role, created_by, expires_at, password_hash, created_at) VALUES (?, ?, ?, 'viewer', ?, ?, ?, ?)")
      .bind(tokenHash, id, ctx.workspace.id, ctx.user.id, expiresAt, passwordHash, createdAt).run();
    return json({ link: { id: tokenHash, url: "/share/" + token, expiresAt, createdAt, hasPassword: Boolean(passwordHash), creatorName: ctx.user.name } }, 201);
  });
}
