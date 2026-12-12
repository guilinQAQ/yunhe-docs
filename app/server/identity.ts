import { headers } from "next/headers";
import { env } from "cloudflare:workers";
import { parseCookies, resolveSessionUser, SESSION_COOKIE } from "./session";
import { resolveFallbackHeaderIdentity } from "./auth-guard";

export type AuthenticatedUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const requestHeaders = await headers();
  const sessionToken = parseCookies(requestHeaders.get("cookie"))[SESSION_COOKIE];
  if (sessionToken && env.DB) {
    const sessionUser = await resolveSessionUser(env.DB, sessionToken);
    if (sessionUser) {
      return {
        userId: sessionUser.id,
        displayName: sessionUser.name || sessionUser.email,
        email: sessionUser.email,
        fullName: sessionUser.name || null,
      };
    }
  }
  return resolveFallbackHeaderIdentity(requestHeaders, {
    isDev: Boolean(import.meta.env.DEV),
    allowTestAuthHeaders: env.ALLOW_TEST_AUTH_HEADERS === "1",
  });
}
