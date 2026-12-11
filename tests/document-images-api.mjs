import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 文档插图接口：上传、鉴权读取、类型校验、删除清理。
// 用法：node tests/document-images-api.mjs http://127.0.0.1:<port>
const base = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "img_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
// 自包含 1×1 PNG 位图，不依赖仓库外部路径
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
let checks = 0;
const pass = (name) => console.log("PASS " + (++checks) + ": " + name);

async function call(path, { method = "GET", cookie, data, form } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const result = await callOnce(path, { method, cookie, data, form });
    if (result.status === 503 && /worker restarted/i.test(String(result.body)) && attempt < 4) {
      await new Promise(resolve => setTimeout(resolve, 400 * attempt));
      continue;
    }
    return result;
  }
}
async function callOnce(path, { method = "GET", cookie, data, form } = {}) {
  const headers = { origin: base };
  if (cookie) headers.cookie = cookie;
  let body;
  if (form) body = form;
  else if (data !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(data); }
  const response = await fetch(base + path, { method, headers, body, redirect: "manual" });
  const text = await response.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch {}
  const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  return { status: response.status, headers: response.headers, body: parsed, cookie: setCookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));

async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "插图验收-" + tag, email, password: "image-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { email, cookie: result.cookie };
}

const anonymous = { cookie: "" };
expect(await call("/api/documents/00000000-0000-4000-8000-000000000000/images", { method: "POST", cookie: anonymous.cookie }), 401, "未登录上传");
pass("未登录不能上传图片");

const owner = await register("owner");
const outsider = await register("outsider");

const created = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "插图验收文档 " + run, template: "blank" } });
expect(created, 201, "创建文档");
const docId = created.body.id;

const form = new FormData();
form.append("file", new Blob([png], { type: "image/png" }), "doc-image.png");
const uploaded = await call("/api/documents/" + docId + "/images", { method: "POST", cookie: owner.cookie, form });
expect(uploaded, 201, "上传图片");
assert.match(uploaded.body.url, new RegExp("^/api/documents/" + docId + "/images/[0-9a-f-]{36}$"));
pass("文档所有者可以上传 PNG 图片并拿到鉴权地址");

const served = await fetch(base + uploaded.body.url, { headers: { cookie: owner.cookie } });
assert.equal(served.status, 200);
assert.match(served.headers.get("content-type") || "", /^image\/png/);
assert.match(served.headers.get("content-disposition") || "", /inline/);
assert.equal((await served.arrayBuffer()).byteLength, png.length);
pass("所有者读取图片返回 image/png 内联内容");

const outsiderRead = await fetch(base + uploaded.body.url, { headers: { cookie: outsider.cookie } });
assert.notEqual(outsiderRead.status, 200);
assert.ok([401, 403, 404].includes(outsiderRead.status), "外部账号不能读取图片");
pass("非成员读取图片被拒绝");

const outsiderForm = new FormData();
outsiderForm.append("file", new Blob([png], { type: "image/png" }), "x.png");
const outsiderUpload = await call("/api/documents/" + docId + "/images", { method: "POST", cookie: outsider.cookie, form: outsiderForm });
assert.notEqual(outsiderUpload.status, 201);
pass("非成员不能往文档里上传图片");

const textForm = new FormData();
textForm.append("file", new Blob(["hello"], { type: "text/plain" }), "note.txt");
expect(await call("/api/documents/" + docId + "/images", { method: "POST", cookie: owner.cookie, form: textForm }), 400, "非图片类型");
const svgForm = new FormData();
svgForm.append("file", new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: "image/svg+xml" }), "x.svg");
expect(await call("/api/documents/" + docId + "/images", { method: "POST", cookie: owner.cookie, form: svgForm }), 400, "SVG 类型");
pass("只接受位图格式，文本与 SVG 被拒绝");

expect(await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } }), 200, "移入回收站");
expect(await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie }), 200, "永久删除");
const afterDelete = await fetch(base + uploaded.body.url, { headers: { cookie: owner.cookie } });
assert.equal(afterDelete.status, 404);
pass("删除文档后图片地址返回 404，数据和文件一起清理");

console.log("\n文档插图接口验收全部通过（" + checks + " 组）");
