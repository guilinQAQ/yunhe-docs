import assert from "node:assert/strict";
import {
  isLoopbackHost,
  hasProxyHeaders,
  resolveFallbackHeaderIdentity,
  isTrustedOrigin,
  isSecureRequest,
  formatShareAccessCookie,
} from "../app/server/auth-guard.ts";

let passed = 0;
async function check(name, run) {
  await run();
  console.log("PASS " + (++passed) + ": " + name);
}

await check("生产与未显式开启测试开关时一律拒绝 oai-authenticated-user-* 伪造头", () => {
  const headers = new Headers({
    host: "127.0.0.1:8787",
    "oai-authenticated-user-id": "local_seedy",
    "oai-authenticated-user-email": "attacker@evil.example",
  });
  assert.equal(resolveFallbackHeaderIdentity(headers, { isDev: false, allowTestAuthHeaders: false }), null);
  assert.equal(resolveFallbackHeaderIdentity(headers, { isDev: false }), null);
});

await check("公网域名、局域网地址或带反向代理转发头时一律拒绝身份头回退", () => {
  const baseHeaders = {
    "oai-authenticated-user-id": "user_1",
    "oai-authenticated-user-email": "u1@example.com",
  };
  // 公网 Workers 域名
  assert.equal(
    resolveFallbackHeaderIdentity(new Headers({ ...baseHeaders, host: "docs.yunhe.workers.dev" }), { isDev: true, allowTestAuthHeaders: true }),
    null,
  );
  // 局域网 IP
  assert.equal(
    resolveFallbackHeaderIdentity(new Headers({ ...baseHeaders, host: "192.168.1.20:5173" }), { isDev: true, allowTestAuthHeaders: true }),
    null,
  );
  // Cloudflare Quick Tunnel / 代理转发头（即便 host 被改写为 127.0.0.1）
  for (const proxyHeader of ["cf-connecting-ip", "x-forwarded-for", "x-forwarded-host", "true-client-ip", "forwarded"]) {
    const proxied = new Headers({ ...baseHeaders, host: "127.0.0.1:8787", [proxyHeader]: "203.0.113.9" });
    assert.equal(hasProxyHeaders(proxied), true);
    assert.equal(resolveFallbackHeaderIdentity(proxied, { isDev: true, allowTestAuthHeaders: true }), null);
  }
});

await check("仅本机回环且显式处于 DEV 或 ALLOW_TEST_AUTH_HEADERS 时允许本地模拟身份头", () => {
  assert.equal(isLoopbackHost("127.0.0.1:5173"), true);
  assert.equal(isLoopbackHost("localhost:8787"), true);
  assert.equal(isLoopbackHost("[::1]:5173"), true);
  assert.equal(isLoopbackHost("0.0.0.0:5173"), false);
  assert.equal(isLoopbackHost("demo.trycloudflare.com"), false);

  const headers = new Headers({
    host: "127.0.0.1:5173",
    "oai-authenticated-user-id": "local_seedy",
    "oai-authenticated-user-email": "seedy@sites.test",
    "oai-authenticated-user-full-name": encodeURIComponent("云合演示"),
    "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
  });
  const identity = resolveFallbackHeaderIdentity(headers, { isDev: true });
  assert.deepEqual(identity, {
    userId: "local_seedy",
    displayName: "云合演示",
    email: "seedy@sites.test",
    fullName: "云合演示",
  });
});

await check("Origin 同源校验覆盖 HTTP 修改请求与 WebSocket 握手", () => {
  const missingOrigin = new Request("https://docs.yunhe.workers.dev/api/realtime/11111111-1111-1111-1111-111111111111");
  assert.equal(isTrustedOrigin(missingOrigin), false);

  const evilOrigin = new Request("https://docs.yunhe.workers.dev/api/realtime/11111111-1111-1111-1111-111111111111", {
    headers: { origin: "https://evil.example" },
  });
  assert.equal(isTrustedOrigin(evilOrigin), false);

  const validDirect = new Request("https://docs.yunhe.workers.dev/api/realtime/11111111-1111-1111-1111-111111111111", {
    headers: { origin: "https://docs.yunhe.workers.dev" },
  });
  assert.equal(isTrustedOrigin(validDirect), true);

  const validTunnel = new Request("http://127.0.0.1:8787/api/files", {
    method: "POST",
    headers: {
      host: "demo.trycloudflare.com",
      "x-forwarded-proto": "https",
      origin: "https://demo.trycloudflare.com",
    },
  });
  assert.equal(isTrustedOrigin(validTunnel), true);
});

await check("HTTPS 检测与分享密码解锁 Cookie 的 Secure 属性", () => {
  assert.equal(isSecureRequest(new Request("https://docs.yunhe.workers.dev/api/share-access")), true);
  assert.equal(isSecureRequest(new Request("http://127.0.0.1:8787/api/share-access", { headers: { "x-forwarded-proto": "https" } })), true);
  assert.equal(isSecureRequest(new Request("http://127.0.0.1:5173/api/share-access")), false);

  const secureCookie = formatShareAccessCookie({ name: "yunhe_share_abcd", value: "1234" }, "a".repeat(64), true);
  assert.match(secureCookie, /HttpOnly/);
  assert.match(secureCookie, /SameSite=Lax/);
  assert.match(secureCookie, /; Secure$/);

  const localCookie = formatShareAccessCookie({ name: "yunhe_share_abcd", value: "1234" }, "a".repeat(64), false);
  assert.doesNotMatch(localCookie, /Secure/);
});

console.log("\n安全鉴权与来源校验测试全部通过：" + passed + " 组");
