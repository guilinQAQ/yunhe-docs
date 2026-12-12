import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { registerCookieUser } from "./_api-auth.mjs";

// Word 导入接口：针对本地生产 Worker 执行，使用真实注册会话 Cookie。
// 用法：node tests/document-import-api.mjs http://127.0.0.1:<worker-port>
const address = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:8787");
assert.equal(address.protocol, "http:", "Use a local HTTP Worker");
assert.ok(["127.0.0.1", "localhost"].includes(address.hostname), "Run only against a local Worker");
const base = address.origin;
const run = "import_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
const alice = await registerCookieUser(base, { name: "Alice", email: run + "_alice@example.test" });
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
      res.on("end", () => resolve({ status: res.statusCode, headers: new Headers(res.headers), text: Buffer.concat(chunks).toString("utf8") }));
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

const importDocument = (user, data, options = {}) => request(user, "/api/documents/import", { method: "POST", data, expected: 201, ...options });
const goodContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "导入的小节" }] },
    { type: "paragraph", content: [{ type: "text", text: "来自 Word 的正文" }, { type: "text", text: "（加粗）", marks: [{ type: "bold" }] }] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "要点一" }] }] }] },
    { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "引用内容" }] }] },
  ],
};

const render = node => {
  if (node instanceof Y.XmlText) return node.toDelta().map(delta => delta.insert).join("");
  if (node instanceof Y.XmlElement) return node.toArray().map(render).join("") + (["paragraph", "heading", "listItem", "blockquote"].includes(node.nodeName) ? "\n" : "");
  if (node instanceof Y.XmlFragment) return node.toArray().map(render).join("");
  return "";
};

await request(alice, "/api/state");
await request(outsider, "/api/state");

const created = await importDocument(alice, { name: "导入测试文档", content: goodContent });
assert.ok(created.body.id, "Import must return the new document id");
assert.equal(created.body.name, "导入测试文档");
pass("导入 Word 内容并创建在线文档");

const state = (await request(alice, "/api/state")).body;
const listed = state.files.find(file => file.id === created.body.id);
assert.ok(listed, "Imported document must appear in the file list");
assert.equal(listed.mime, "application/vnd.yunhe.document");
pass("导入的文档以在线文档出现在文件列表");

const detail = (await request(alice, "/api/documents/" + created.body.id + "?after=0&limit=100")).body;
assert.ok(Array.isArray(detail.updates) && detail.updates.length >= 1, "Imported document must have an initial Yjs update");
const document = new Y.Doc();
for (const row of detail.updates) Y.applyUpdate(document, Uint8Array.from(Buffer.from(row.update, "base64")));
const text = render(document.getXmlFragment("default"));
assert.ok(text.includes("导入的小节"), "Imported heading must exist");
assert.ok(text.includes("来自 Word 的正文"), "Imported paragraph must exist");
assert.ok(text.includes("要点一"), "Imported list item must exist");
assert.ok(text.includes("引用内容"), "Imported blockquote must exist");
const heading = document.getXmlFragment("default").get(0);
assert.equal(heading.nodeName, "heading");
assert.equal(heading.getAttribute("level"), "2");
document.destroy();
pass("导入后的 Yjs 内容包含标题、段落、列表与引用");

await request(alice, "/api/documents/import", { method: "POST", data: { name: "导入测试文档", content: goodContent }, expected: 409 });
pass("同名文档会被拒绝");

const invitation = (await request(alice, "/api/invites", { method: "POST", data: { role: "viewer" }, expected: [200, 201] })).body;
await request(viewer, "/api/join", { method: "POST", data: { token: invitation.token }, expected: [200, 201] });
await request(viewer, "/api/documents/import", { method: "POST", data: { name: "只读导入", content: goodContent }, expected: 403 });
pass("只读成员不能导入文档");

await request(outsider, "/api/documents/" + created.body.id, { expected: 404 });
pass("其他空间无法读取导入的文档");

await request(alice, "/api/documents/import", { method: "POST", data: { name: "来源不明", content: goodContent }, origin: null, expected: 403 });
await request(alice, "/api/documents/import", { method: "POST", data: { name: "", content: goodContent }, expected: 400 });
await request(alice, "/api/documents/import", { method: "POST", data: { name: "无效文档", content: { type: "paragraph" } }, expected: 400 });
await request(alice, "/api/documents/import", { method: "POST", data: { name: "不支持节点", content: { type: "doc", content: [{ type: "iframe", content: [] }] } }, expected: 400 });
pass("缺失来源、空名称与不支持的节点都会被拒绝");

const huge = { type: "doc", content: Array.from({ length: 4000 }, () => ({ type: "paragraph", content: [{ type: "text", text: "很长的段落内容".repeat(4) }] })) };
await request(alice, "/api/documents/import", { method: "POST", data: { name: "超大文档", content: huge }, expected: 413 });
pass("超出请求大小限制的导入被拒绝");

console.log("\nWord 导入 API 集成测试全部通过：" + checks + " 组");
