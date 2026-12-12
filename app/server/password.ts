// 本地账号的密码哈希：PBKDF2-SHA256 + 随机盐，只依赖 Web Crypto，可在 Workers 与 Node 中运行。
// Cloudflare 生产环境限制 PBKDF2 迭代次数不超过 100000；本地旧账号仍按 150000 校验。
const DEFAULT_ITERATIONS = 100_000;
const LEGACY_ITERATIONS = 150_000;
const HASH_PREFIX = /^(\d{5,7})\$(.+)$/;
const KEY_BYTES = 32;

function toBase64(bytes: Uint8Array): string {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function base64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function randomSalt(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(16)));
}

export async function derivePasswordHash(password: string, salt: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromBase64(salt), iterations, hash: "SHA-256" }, key, KEY_BYTES * 8);
  return toBase64(new Uint8Array(bits));
}

export async function hashPassword(password: string): Promise<{ salt: string; hash: string }> {
  const salt = randomSalt();
  return { salt, hash: DEFAULT_ITERATIONS + "$" + await derivePasswordHash(password, salt, DEFAULT_ITERATIONS) };
}

const DUMMY_SALT = "AAAAAAAAAAAAAAAAAAAAAA==";

export async function dummyVerifyPassword(password: string): Promise<void> {
  try {
    await derivePasswordHash(password || "dummy-password", DUMMY_SALT, DEFAULT_ITERATIONS);
  } catch {
    // ignore
  }
}

export async function verifyPassword(password: string, salt: string, expected: string): Promise<boolean> {
  if (typeof password !== "string" || !password || typeof salt !== "string" || !salt || typeof expected !== "string" || !expected) return false;
  const match = HASH_PREFIX.exec(expected);
  const iterations = match ? Number(match[1]) : LEGACY_ITERATIONS;
  const target = match ? match[2] : expected;
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) return false;
  try {
    const actual = await derivePasswordHash(password, salt, iterations);
    if (actual.length !== target.length) return false;
    let difference = 0;
    for (let index = 0; index < actual.length; index += 1) difference |= actual.charCodeAt(index) ^ target.charCodeAt(index);
    return difference === 0;
  } catch {
    return false;
  }
}

export function validatePassword(value: unknown): string {
  if (typeof value !== "string") throw new Error("请输入密码。");
  if (value.length < 8) throw new Error("密码至少需要 8 个字符。");
  if (value.length > 128) throw new Error("密码不能超过 128 个字符。");
  return value;
}
