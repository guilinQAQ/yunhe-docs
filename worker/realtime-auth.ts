const SESSION_COOKIE = "yunhe_session";
function cookieValue(header: string | null, name: string): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const raw = part.slice(index + 1).trim();
    try { return decodeURIComponent(raw); } catch { return raw; }
  }
  return "";
}
export async function hasRealtimeAccess(request: Request, env: Cloudflare.Env, fileId: string): Promise<boolean> {
  if (!env.DB) return false;
  const token = cookieValue(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const row = await env.DB.prepare("SELECT 1 AS ok FROM sessions s JOIN memberships m ON m.user_id = s.user_id JOIN files f ON f.workspace_id = m.workspace_id WHERE s.token_hash = ? AND s.expires_at > ? AND f.id = ? LIMIT 1")
    .bind(tokenHash, new Date().toISOString(), fileId).first<{ ok: number }>();
  return Boolean(row?.ok);
}
