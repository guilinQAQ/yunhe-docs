import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "cloudflare:workers";
import { parseCookies, resolveSessionUser, SESSION_COOKIE } from "./server/session";
import { resolveFallbackHeaderIdentity } from "./server/auth-guard";

export type ChatGPTUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

const SIGN_IN_PATH = "/login";
const LEGACY_SIGN_IN_PATH = "/signin-with-chatgpt";
const SIGN_OUT_PATH = "/signout-with-chatgpt";
const CALLBACK_PATH = "/callback";

export async function getChatGPTUser(): Promise<ChatGPTUser | null> {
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

export async function requireChatGPTUser(
  returnTo: string,
): Promise<ChatGPTUser> {
  const user = await getChatGPTUser();
  if (user) return user;

  redirect(chatGPTSignInPath(returnTo));
}

export function chatGPTSignInPath(returnTo: string): string {
  const safeReturnTo = safeRelativeReturnPath(returnTo);
  return `${SIGN_IN_PATH}?return_to=${encodeURIComponent(safeReturnTo)}`;
}

export function chatGPTSignOutPath(returnTo = "/"): string {
  const safeReturnTo = safeRelativeReturnPath(returnTo);
  return `${SIGN_OUT_PATH}?return_to=${encodeURIComponent(safeReturnTo)}`;
}

function safeRelativeReturnPath(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/";

  let url: URL;
  try {
    url = new URL(value, "https://app.local");
  } catch {
    return "/";
  }
  if (url.origin !== "https://app.local") return "/";
  if (isReservedAuthPath(url.pathname)) return "/";

  return `${url.pathname}${url.search}${url.hash}`;
}

function isReservedAuthPath(pathname: string): boolean {
  return (
    pathname === SIGN_IN_PATH ||
    pathname === LEGACY_SIGN_IN_PATH ||
    pathname === SIGN_OUT_PATH ||
    pathname === CALLBACK_PATH
  );
}
