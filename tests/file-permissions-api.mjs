import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { registerCookieUser } from "./_api-auth.mjs";

// 文件级编辑授权：针对本地生产 Worker 执行，使用真实注册会话 Cookie。
// 用法：node tests/file-permissions-api.mjs http://127.0.0.1:<worker-port>
const address = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:8787");
assert.equal(address.protocol, "http:");
assert.ok(["127.0.0.1", "localhost"].includes(address.hostname), "Run only against a local Worker");
const base = address.origin;
const run = "perm_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
const alice = await registerCookieUser(base, { name: "Alice", email: run + "_alice@example.test" });
const editor = await registerCookieUser(base, { name: "Editor", email: run + "_editor@example.test" });
const viewer = await registerCookieUser(base, { name: "Viewer", email: run + "_viewer@example.test" });
const outsider = await registerCookieUser(base, { name: "Outsider", email: run + "_outsider@example.test" });
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

async function sendOnce(user, path, { method = "GET", data, origin = base, expected = 200 } = {}) {
  const h = new Headers();
  h.set("connection", "close");
  if (user) { h.set("cookie", user.cookie); }
  if (method !== "GET" && origin) h.set("origin", origin);
  if (data !== undefined) h.set("content-type", "application/json");
  const payload = data !== undefined ? Buffer.from(JSON.stringify(data)) : undefined;
  if (payload) h.set("content-length", String(payload.length));
  const result = await new Promise((resolve, reject) => {
    const req = http.request(base + path, { method, headers: Object.fromEntries(h), agent: false }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.setTimeout(30000, () => req.destroy(new Error("Timeout: " + method + " " + path)));
    req.on("error", reject);
    req.end(payload);
  });
  if (result.status === 503 && /worker restarted/i.test(result.text)) {
    const failure = new Error("wrangler dev restarted the worker"); failure.code = "ESTALE"; throw failure;
  }
  assert.ok([expected].flat().includes(result.status), method + " " + path + ": expected " + expected + ", got " + result.status + ": " + result.text.slice(0, 400));
  try { result.body = JSON.parse(result.text); } catch { result.body = result.text; }
  return result;
}
async function request(user, path, options = {}, attempt = 1) {
  try { return await sendOnce(user, path, options); }
  catch (error) {
    const retryable = error && (error.code === "ETIMEDOUT" || error.code === "ECONNRESET" || error.code === "ESTALE" || /Timeout/.test(error.message || ""));
    if (!retryable || attempt >= 3) throw error;
    await new Promise(resolve => setTimeout(resolve, 250 * attempt));
    return request(user, path, options, attempt + 1);
  }
}

function sampleUpdate() {
  const doc = new Y.Doc();
  doc.getText("probe").insert(0, "权限测试");
  const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
  doc.destroy();
  return update;
}
const submitUpdate = (user, id, expected = 200) => request(user, "/api/documents/" + id + "/updates", { method: "POST", data: { updateId: randomUUID(), update: sampleUpdate() }, expected });
const permissions = (user, id, expected = 200) => request(user, "/api/files/" + id + "/permissions", { expected });
const setGrant = (user, id, userId, canEdit, expected = 200) => request(user, "/api/files/" + id + "/permissions", { method: "PUT", data: { userId, canEdit }, expected });

await request(alice, "/api/state");
await request(outsider, "/api/state");
const created = await request(alice, "/api/documents", { method: "POST", data: { name: "权限测试文档", template: "blank" }, expected: 201 });
const docId = created.body.id;
await request(alice, "/api/documents", { method: "POST", data: { name: "另一篇文档", template: "blank" }, expected: 201 });
const otherDoc = (await request(alice, "/api/state")).body.files.find(file => file.name === "另一篇文档").id;

const invite = async (user, role) => {
  const invitation = (await request(alice, "/api/invites", { method: "POST", data: { role }, expected: [200, 201] })).body;
  await request(user, "/api/join", { method: "POST", data: { token: invitation.token }, expected: [200, 201] });
};
await invite(editor, "editor");
await invite(viewer, "viewer");

const before = await request(viewer, "/api/documents/" + docId + "?after=0&limit=1");
assert.equal(before.body.role, "viewer", "查看者默认只读");
await submitUpdate(viewer, docId, 403);
await request(viewer, "/api/files/" + docId + "/permissions", { method: "PUT", data: { userId: viewer.id, canEdit: true }, expected: 403 });
pass("查看者默认只读，且不能自行授权");

const overview = (await permissions(alice, docId)).body;
assert.equal(overview.canManage, true);
assert.equal(overview.role, "owner");
assert.equal(overview.members.length, 3, "成员列表应包含管理员、编辑者与查看者");
const viewerRow = overview.members.find(member => member.userId === viewer.id);
assert.equal(viewerRow.role, "viewer");
assert.equal(viewerRow.granted, false);
pass("管理员可以读取成员权限列表");

await setGrant(alice, docId, viewer.id, true);
const elevated = (await request(viewer, "/api/documents/" + docId + "?after=0&limit=1")).body;
assert.equal(elevated.role, "editor", "被单独授权的查看者应获得编辑角色");
await submitUpdate(viewer, docId, 200);
await request(viewer, "/api/files/" + docId, { method: "PATCH", data: { name: "权限测试文档-改名" }, expected: 200 });
await request(viewer, "/api/files/" + docId + "/comments", { method: "POST", data: { body: "单独授权后的评论" }, expected: 201 });
await request(viewer, "/api/documents/" + docId + "/versions", { method: "POST", data: { content: JSON.stringify({ type: "doc", content: [] }) }, expected: 201 });
pass("单独授权后查看者可以编辑正文、重命名、评论并保存历史版本");

await submitUpdate(viewer, otherDoc, 403);
await request(viewer, "/api/files/" + otherDoc, { method: "PATCH", data: { name: "另一篇文档-改名" }, expected: 403 });
pass("授权只对这一篇文档生效，其他文档仍是只读");

await setGrant(alice, docId, viewer.id, false);
const restored = (await request(viewer, "/api/documents/" + docId + "?after=0&limit=1")).body;
assert.equal(restored.role, "viewer");
await submitUpdate(viewer, docId, 403);
pass("收回授权后恢复只读");

await setGrant(alice, docId, editor.id, true, 400);
await setGrant(alice, docId, "not-a-member", true, 404);
await request(outsider, "/api/files/" + docId + "/permissions", { expected: 404 });
await request(outsider, "/api/files/" + docId + "/permissions", { method: "PUT", data: { userId: outsider.id, canEdit: true }, expected: 404 });
pass("编辑者无需单独授权，非成员与其他空间都会被拒绝");

const finalOverview = (await permissions(alice, docId)).body;
assert.equal(finalOverview.members.find(member => member.userId === viewer.id).granted, false);
pass("成员列表正确反映授权状态");

// 移除成员后，单独授权不应留下可见影响（再邀请回来也仍然是只读）。
await setGrant(alice, docId, viewer.id, true);
await request(alice, "/api/members/" + viewer.id, { method: "DELETE", expected: 200 });
await invite(viewer, "viewer");
const afterRejoin = (await request(viewer, "/api/documents/" + docId + "?after=0&limit=1")).body;
assert.equal(afterRejoin.role, "viewer", "重新加入后不应保留旧授权");
pass("移除成员会清理该成员的文档级授权");

console.log("\n文件级授权 API 集成测试全部通过：" + checks + " 组");
