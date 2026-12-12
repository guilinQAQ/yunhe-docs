import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 公开只读链接的访问密码与自定义有效期。
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "pwd_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);
async function call(path, { method = "GET", cookie, data } = {}) {
  const headers = { origin: base };
  if (cookie) headers.cookie = cookie;
  let body;
  if (data !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(data); }
  const response = await fetch(base + path, { method, headers, body, redirect: "manual" });
  const text = await response.text();
  let parsed = text; try { parsed = JSON.parse(text); } catch {}
  const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  return { status: response.status, body: parsed, cookie: cookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 160));
const email = run + "@example.test";
const registered = await call("/api/auth/register", { method: "POST", data: { name: "密码验收", email, password: "pwd-pass-123" } });
expect(registered, 201, "注册");
const cookie = registered.cookie;
const doc = await call("/api/documents", { method: "POST", cookie, data: { name: "密码分享验收 " + run, template: "blank" } });
expect(doc, 201, "创建文档");
const docId = doc.body.id;

const created = await call("/api/files/" + docId + "/share-links", { method: "POST", cookie, data: { expiresDays: 3, password: "test1234" } });
expect(created, 201, "带密码创建");
assert.equal(created.body.link.hasPassword, true);
const token = created.body.link.url.split("/").pop();
const locked = await fetch(base + created.body.link.url);
assert.equal(locked.headers.get("referrer-policy"), "no-referrer");
const lockedHtml = await locked.text();
assert.ok(lockedHtml.includes("share-password-form"), "未解锁时应显示密码表单");
assert.ok(lockedHtml.includes("访问密码"));
assert.ok(!lockedHtml.includes("密码分享验收 " + run + " 的正文"), "不应泄露正文");
pass("设置密码后公开页先要求输入密码");

const form = new URLSearchParams({ token, password: "wrong" });
const wrong = await fetch(base + "/api/share-access", { method: "POST", headers: { origin: base, "content-type": "application/x-www-form-urlencoded" }, body: form, redirect: "manual" });
assert.equal(wrong.status, 303);
assert.ok(String(wrong.headers.get("location")).includes("error=1"));
pass("错误密码返回错误提示");

form.set("password", "test1234");
const correct = await fetch(base + "/api/share-access", { method: "POST", headers: { origin: base, "content-type": "application/x-www-form-urlencoded" }, body: form, redirect: "manual" });
assert.equal(correct.status, 303);
const setCookie = (correct.headers.getSetCookie?.() || []).find(value => value.startsWith("yunhe_share_"));
assert.ok(setCookie, "正确密码应写入分享 Cookie");
assert.ok(setCookie.includes("HttpOnly"));
assert.ok(setCookie.includes("Path=/share/" + token));
const unlocked = await fetch(base + created.body.link.url, { headers: { cookie: setCookie.split(";")[0] } });
const unlockedHtml = await unlocked.text();
assert.ok(unlockedHtml.includes("密码分享验收 " + run));
assert.ok(!unlockedHtml.includes("share-password-form"));
pass("正确密码解锁且 Cookie 只作用于该分享路径");

const list = await call("/api/files/" + docId + "/share-links", { cookie });
expect(list, 200, "列表");
assert.ok(list.body.links[0].hasPassword);
assert.ok(!("url" in list.body.links[0]));
pass("链接列表标记需要密码且不泄露 token");

await call("/api/files/" + docId, { method: "PATCH", cookie, data: { trashed: true } });
expect(await call("/api/files/" + docId, { method: "DELETE", cookie }), 200, "清理");
const afterDelete = await fetch(base + created.body.link.url);
assert.equal(afterDelete.status, 404);
pass("删除文档后密码链接失效");

console.log("\n公开链接密码验收全部通过（" + checks + " 组）");
