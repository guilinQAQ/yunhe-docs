import assert from "node:assert/strict";
import http from "node:http";

// 统一的本地 Worker 会话注册辅助，替代历史 oai-authenticated-user-* 模拟头。
export async function registerCookieUser(base, { name, email, password = "yunhe-test-pass-123" }) {
  const payload = Buffer.from(JSON.stringify({ name, email, password }));
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const result = await new Promise((resolve, reject) => {
      const req = http.request(
        base + "/api/auth/register",
        {
          method: "POST",
          headers: {
            connection: "close",
            origin: base,
            "content-type": "application/json",
            "content-length": String(payload.length),
          },
          agent: false,
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              text: Buffer.concat(chunks).toString("utf8"),
            }),
          );
          res.on("error", reject);
        },
      );
      req.setTimeout(30_000, () => req.destroy(new Error("Timeout registering " + email)));
      req.on("error", reject);
      req.end(payload);
    });
    if (result.status === 503 && /worker restarted/i.test(result.text) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 350 * attempt));
      continue;
    }
    assert.equal(result.status, 201, `register ${email} failed: ${result.status} ${result.text.slice(0, 200)}`);
    const body = JSON.parse(result.text);
    const setCookies = result.headers["set-cookie"] ?? [];
    const cookie = setCookies
      .map((item) => item.split(";")[0])
      .find((item) => item.startsWith("yunhe_session="));
    assert.ok(cookie, `register ${email} did not return yunhe_session cookie`);
    return {
      id: body.user.id,
      email: body.user.email,
      name: body.user.name,
      cookie,
    };
  }
  throw new Error("Failed to register test user " + email);
}
