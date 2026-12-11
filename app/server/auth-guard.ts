export type FallbackIdentity = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

const USER_ID_HEADER = "oai-authenticated-user-id";
const USER_EMAIL_HEADER = "oai-authenticated-user-email";
const USER_FULL_NAME_HEADER = "oai-authenticated-user-full-name";
const USER_FULL_NAME_ENCODING_HEADER = "oai-authenticated-user-full-name-encoding";
const PERCENT_ENCODED_UTF8 = "percent-encoded-utf-8";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const PROXY_HEADERS = [
  "cf-connecting-ip",
  "x-forwarded-for",
  "x-forwarded-host",
  "true-client-ip",
  "forwarded",
] as const;

export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const trimmed = hostHeader.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL("http://" + trimmed);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return LOOPBACK_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

export function hasProxyHeaders(headers: Headers): boolean {
  return PROXY_HEADERS.some((name) => Boolean(headers.get(name)?.trim()));
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function resolveFallbackHeaderIdentity(
  headers: Headers,
  options: { isDev: boolean; allowTestAuthHeaders?: boolean },
): FallbackIdentity | null {
  if (!options.isDev && !options.allowTestAuthHeaders) return null;
  if (hasProxyHeaders(headers)) return null;
  if (!isLoopbackHost(headers.get("host"))) return null;

  const userId = headers.get(USER_ID_HEADER)?.trim() || "";
  const email = headers.get(USER_EMAIL_HEADER)?.trim() || "";
  if (!userId || !email) return null;

  const encodedFullName = headers.get(USER_FULL_NAME_HEADER);
  const fullName =
    encodedFullName && headers.get(USER_FULL_NAME_ENCODING_HEADER) === PERCENT_ENCODED_UTF8
      ? safeDecodeURIComponent(encodedFullName)
      : null;

  return {
    userId,
    displayName: fullName ?? email,
    email,
    fullName,
  };
}

export function isTrustedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(request.url).origin);
  } catch {
    return false;
  }
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost) allowed.add(forwardedProto + "://" + forwardedHost);
  const host = request.headers.get("host")?.trim();
  if (host) {
    allowed.add("https://" + host);
    allowed.add("http://" + host);
  }
  return allowed.has(origin);
}

export function isSecureRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === "https:") return true;
  } catch {
    // ignore malformed URL
  }
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return proto === "https";
}

export function formatShareAccessCookie(
  cookie: { name: string; value: string },
  token: string,
  secure: boolean,
): string {
  return (
    cookie.name +
    "=" +
    cookie.value +
    "; Path=/share/" +
    token +
    "; HttpOnly; SameSite=Lax; Max-Age=604800" +
    (secure ? "; Secure" : "")
  );
}
