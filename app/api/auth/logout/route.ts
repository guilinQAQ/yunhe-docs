import { api, mutation, requireDb } from "@/app/server/store";
import { clearMockAuthCookie, jsonWithCookies } from "@/app/server/auth";
import { clearSessionCookie, parseCookies, revokeSession, SESSION_COOKIE } from "@/app/server/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return api(async () => {
    mutation(request);
    const db = requireDb();
    const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE] ?? "";
    await revokeSession(db, token);
    return jsonWithCookies({ ok: true }, 200, [clearSessionCookie(), clearMockAuthCookie()]);
  });
}
