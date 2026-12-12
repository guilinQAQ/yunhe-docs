import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { registerCookieUser } from "./_api-auth.mjs";

// 历史版本 API：针对本地生产 Worker 执行，使用真实注册会话 Cookie。
// 用法：node tests/document-versions-api.mjs http://127.0.0.1:<worker-port>
const address = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:8787");
assert.equal(address.protocol, "http:", "Use a local HTTP Worker");
assert.ok(["127.0.0.1", "localhost"].includes(address.hostname), "Run only against a local Worker");
assert.equal(address.pathname, "/", "Base URL must not contain a path");
assert.ok(!address.username && !address.password && !address.search && !address.hash, "Use an unadorned local URL");
const base = address.origin;
const run = "versions_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
const alice = await registerCookieUser(base, { name: "Alice", email: run + "_alice@example.test" });
const viewer = await registerCookieUser(base, { name: "Viewer", email: run + "_viewer@example.test" });
const outsider = await registerCookieUser(base, { name: "Outsider", email: run + "_outsider@example.test" });
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

// Windows 上的 wrangler dev 偶尔会把单个请求挂在本地运行时里 40 秒以上；重试会重新建连，
// 功能断言本身不受影响，因此对超时和连接错误做有限重试，而不放宽对响应内容的检查。
async function send(user, path, options, attempt) {
  try { return await sendOnce(user, path, options); }
  catch (error) {
    const retryable = error && (error.code === "ETIMEDOUT" || error.code === "ECONNRESET" || error.code === "ESTALE" || /Timeout/.test(error.message || ""));
    if (!retryable || attempt >= 3) throw error;
    await new Promise(resolve => setTimeout(resolve, 250 * attempt));
    return send(user, path, options, attempt + 1);
  }
}

async function sendOnce(user, path, { method = "GET", data, origin = base, headers = {}, expected = 200 } = {}) {
  const h = new Headers(headers);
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
      res.on("end", () => resolve({ status: res.statusCode, headers: new Headers(res.headers), text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.setTimeout(30000, () => req.destroy(new Error("Timeout: " + method + " " + path)));
    req.on("error", reject);
    req.end(payload);
  });
  if (result.status === 503 && /worker restarted/i.test(result.text)) {
    // wrangler dev 在 Windows 上偶尔重启 Worker，这条响应说明应用没有处理请求，可以安全重试。
    const failure = new Error("wrangler dev restarted the worker");
    failure.code = "ESTALE";
    throw failure;
  }
  assert.ok([expected].flat().includes(result.status), method + " " + path + ": expected " + expected + ", got " + result.status + ": " + result.text.slice(0, 400));
  try { result.body = JSON.parse(result.text); } catch { result.body = result.text; }
  return result;
}

const request = (user, path, options = {}) => send(user, path, options, 1);

const document = label => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: label }] }, { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "小节" }] }] });

await request(alice, "/api/state");
await request(outsider, "/api/state");
const created = await request(alice, "/api/documents", { method: "POST", data: { name: "版本测试文档", template: "blank" }, expected: 201 });
const docId = created.body.id;
const versionsPath = "/api/documents/" + docId + "/versions";
const saveVersion = (user, data, options = {}) => request(user, versionsPath, { method: "POST", data, expected: 201, ...options });

const empty = await request(alice, versionsPath);
assert.deepEqual(empty.body.versions, []);
assert.equal(empty.body.keep, 40);
pass("新文档的历史版本列表为空，并返回保留上限");

const saved = await saveVersion(alice, { content: document("版本一"), kind: "manual" });
assert.ok(saved.body.version.id, "POST must return the new version id");
assert.equal(saved.body.version.chars, 5);
assert.equal(saved.body.version.kind, "manual");
assert.equal(saved.body.version.preview, "版本一 小节");
assert.equal(saved.body.version.title, "版本测试文档");
pass("保存版本返回标识、字数、预览与文档标题");

const list = await request(alice, versionsPath + "?limit=10");
assert.equal(list.body.versions.length, 1);
assert.equal(list.body.versions[0].id, saved.body.version.id);
assert.ok(!("content" in list.body.versions[0]), "Version list must not return full content");
assert.ok(list.body.versions[0].authorName, "Version list must include the author display name");
pass("版本列表返回摘要但不包含正文，避免首屏体积过大");

const detail = await request(alice, versionsPath + "/" + saved.body.version.id);
assert.equal(detail.body.version.content, document("版本一"));
assert.equal(detail.body.version.id, saved.body.version.id);
pass("版本详情返回完整正文，可用于恢复");

const auto = await saveVersion(alice, { content: document("自动版本"), kind: "auto" });
assert.equal(auto.body.version.kind, "auto");
const coerced = await saveVersion(alice, { content: document("未知类型"), kind: "weird" });
assert.equal(coerced.body.version.kind, "manual");
pass("自动保存与未知类型分别记录或回退为手动");

const afterList = await request(alice, versionsPath + "?limit=10");
assert.equal(afterList.body.versions[0].id, coerced.body.version.id, "Newest version must be listed first");
assert.equal(afterList.body.versions.length, 3);
pass("版本按时间倒序排列，最新的在最前");

await request(viewer, "/api/state", { expected: 200 });
const invitation = (await request(alice, "/api/invites", { method: "POST", data: { role: "viewer" }, expected: [200, 201] })).body;
await request(viewer, "/api/join", { method: "POST", data: { token: invitation.token }, expected: [200, 201] });
await request(viewer, versionsPath, { expected: 200 });
await request(viewer, versionsPath, { method: "POST", data: { content: document("只读尝试") }, expected: 403 });
pass("只读成员可以查看历史版本，但不能创建版本");

await request(outsider, versionsPath, { expected: 404 });
await request(outsider, "/api/documents/" + docId + "/versions/" + saved.body.version.id, { expected: 404 });
pass("其他空间的成员无法读取文档的历史版本");

await request(alice, versionsPath, { method: "POST", data: { content: document("来源不明") }, origin: null, expected: 403 });
await request(alice, versionsPath, { method: "POST", data: { content: "不是 JSON" }, expected: 400 });
await request(alice, versionsPath, { method: "POST", data: { content: JSON.stringify({ type: "paragraph" }) }, expected: 400 });
await request(alice, versionsPath, { method: "POST", data: { content: "" }, expected: 400 });
await request(alice, versionsPath, { method: "POST", data: { content: document("x".repeat(200000)) }, expected: 413 });
pass("缺失同源来源、非法内容与超大内容都被拒绝");

await request(alice, versionsPath + "/" + randomUUID(), { expected: 404 });
await request(alice, versionsPath + "/not-a-version-id", { expected: 400 });
pass("不存在的版本返回 404，非法标识返回 400");

const ids = [];
for (let index = 0; index < 42; index++) {
  const savedOne = await saveVersion(alice, { content: document("批量版本 " + index) });
  ids.push(savedOne.body.version.id);
}
const retained = await request(alice, versionsPath + "?limit=50");
assert.equal(retained.body.versions.length, 40, "Retention must keep exactly VERSION_KEEP versions");
assert.equal(retained.body.versions[0].id, ids[ids.length - 1], "Newest batch version must be retained first");
assert.ok(!retained.body.versions.some(item => item.id === ids[0]), "Oldest versions must be pruned");
await request(alice, versionsPath + "/" + ids[0], { expected: 404 });
pass("超出保留上限时自动清理最旧版本，手动与自动版本同样参与排序");

await request(alice, "/api/files/" + docId, { method: "PATCH", data: { trashed: true } });
await request(alice, "/api/files/" + docId, { method: "DELETE", expected: 200 });
await request(alice, versionsPath, { expected: 404 });
pass("带历史版本的文档可以永久删除，版本记录一并清理");

console.log("\n历史版本 API 集成测试全部通过：" + checks + " 组");
