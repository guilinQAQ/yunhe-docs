import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 公开只读分享链接。
// 用法：node tests/share-links-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "share_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

async function call(path, options = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const result = await callOnce(path, options);
    if (result.status === 503 && /worker restarted/i.test(String(result.body)) && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      continue;
    }
    return result;
  }
}
async function callOnce(path, { method = "GET", cookie, data } = {}) {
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
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));
async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "分享验收-" + tag, email, password: "share-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { cookie: result.cookie, id: result.body.user.id };
}

const owner = await register("owner");
const viewer = await register("viewer");
const doc = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "公开分享验收 " + run, template: "blank" } });
expect(doc, 201, "创建文档");
const docId = doc.body.id;
const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "viewer" } });
expect(await call("/api/join", { method: "POST", cookie: viewer.cookie, data: { token: invite.body.token } }), [200, 201].includes(invite.status) ? 200 : 201, "查看者加入");

const folder = await call("/api/files", { method: "POST", cookie: owner.cookie, data: { kind: "folder", name: "分享文件夹 " + run } });
expect(folder, 201, "创建文件夹");
const notDoc = await call("/api/files/" + folder.body.id + "/share-links", { method: "POST", cookie: owner.cookie, data: {} });
expect(notDoc, 400, "文件夹不能创建分享链接");
const viewerCreate = await call("/api/files/" + docId + "/share-links", { method: "POST", cookie: viewer.cookie, data: {} });
expect(viewerCreate, 403, "查看者不能创建公开链接");
pass("只有可写成员能给在线文档创建公开链接");

const badExpiry = await call("/api/files/" + docId + "/share-links", { method: "POST", cookie: owner.cookie, data: { expiresDays: 91 } });
expect(badExpiry, 400, "有效期超范围");
const created = await call("/api/files/" + docId + "/share-links", { method: "POST", cookie: owner.cookie, data: { expiresDays: 7 } });
expect(created, 201, "创建公开链接");
assert.match(created.body.link.url, /^\/share\/[0-9a-f]{64}$/);
assert.ok(created.body.link.expiresAt);
pass("创建公开链接返回 /share/<64位 token> 与过期时间");

const publicPage = await fetch(base + created.body.link.url);
assert.equal(publicPage.status, 200);
const html = await publicPage.text();
assert.ok(html.includes("公开分享验收"), "公开页应包含文档标题");
assert.ok(html.includes("只读"), "公开页应标识只读");
assert.ok(!html.includes(created.body.link.id), "公开页不应包含 token 哈希");
pass("公开页无需登录即可访问，包含标题与只读标识");

const list = await call("/api/files/" + docId + "/share-links", { cookie: owner.cookie });
expect(list, 200, "列出分享链接");
assert.equal(list.body.links.length, 1);
assert.ok(!("url" in list.body.links[0]) && !("token" in list.body.links[0]), "列表不能返回 url/token");
pass("链接列表不泄露 token");

const viewerRevoke = await call("/api/files/" + docId + "/share-links/" + created.body.link.id, { method: "DELETE", cookie: viewer.cookie });
expect(viewerRevoke, 403, "查看者不能撤销");
const revoked = await call("/api/files/" + docId + "/share-links/" + created.body.link.id, { method: "DELETE", cookie: owner.cookie });
expect(revoked, 200, "撤销公开链接");
const afterRevoke = await fetch(base + created.body.link.url);
assert.equal(afterRevoke.status, 404);
pass("撤销后公开页返回 404");

const second = await call("/api/files/" + docId + "/share-links", { method: "POST", cookie: owner.cookie, data: {} });
expect(second, 201, "创建永久链接");
assert.equal(second.body.link.expiresAt, null);
pass("永久链接 expiresAt 为空");

await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie });
const afterDelete = await fetch(base + second.body.link.url);
assert.equal(afterDelete.status, 404);
pass("删除文档后公开链接失效");

console.log("\n公开只读分享链接验收全部通过（" + checks + " 组）");
