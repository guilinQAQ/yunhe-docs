import { env } from "cloudflare:workers";
import { api, json } from "@/app/server/store";
import { parseCookies, resolveSessionUser, SESSION_COOKIE } from "@/app/server/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const db = env.DB;
    if (!db) return json({ user: null });
    const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE] ?? "";
    const user = token ? await resolveSessionUser(db, token) : null;
    return json({ user });
  });
}
