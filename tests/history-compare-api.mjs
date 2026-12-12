import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 历史版本命名与版本对比：针对本地开发/生产服务运行。
// 用法：node tests/history-compare-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "version_label_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

async function call(path, { method = "GET", cookie, data, origin = base } = {}) {
  const headers = {};
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  let body;
  if (data !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(data); }
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(base + path, { method, headers, body, redirect: "manual" });
    const text = await response.text();
    if (response.status === 503 && /worker restarted/i.test(text) && attempt < 4) {
      await new Promise(r => setTimeout(r, 350 * attempt));
      continue;
    }
    let parsed = text;
    try { parsed = JSON.parse(text); } catch {}
    const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    return { status: response.status, body: parsed, cookie: setCookies.map(value => value.split(";")[0]).find(value => value.startsWith("yunhe_session=")) || "" };
  }
  throw new Error("call failed after retries: " + method + " " + path);
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(JSON.stringify(result.body)).slice(0, 240));

async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "版本命名验收-" + tag, email, password: "version-pass-123" } });
  expect(result, 201, "注册 " + tag);
  assert.ok(result.cookie, "注册后应返回会话 cookie");
  return { email, cookie: result.cookie };
}

const document = text => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

const owner = await register("owner");
const viewer = await register("viewer");
const outsider = await register("outsider");

const created = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "版本命名与对比验收 " + run, template: "blank" } });
expect(created, 201, "创建文档");
const docId = created.body.id;
const versionsPath = "/api/documents/" + docId + "/versions";
const saveVersion = (data, cookie = owner.cookie) => call(versionsPath, { method: "POST", cookie, data });

const first = await saveVersion({ content: document("第一版正文\n保留的行"), kind: "manual", label: "初稿" });
expect(first, 201, "新建版本时可直接命名");
assert.equal(first.body.version.label, "初稿");
pass("POST 创建版本可携带名称，并随版本返回");

const second = await saveVersion({ content: document("第二版正文\n新增的行"), kind: "manual" });
expect(second, 201, "未命名版本");
assert.equal(second.body.version.label, null);
pass("未命名版本的 label 为 null");

const list = await call(versionsPath, { cookie: owner.cookie });
expect(list, 200, "读取版本列表");
assert.equal(list.body.versions.length, 2);
const newest = list.body.versions[0], oldest = list.body.versions[1];
assert.equal(newest.id, second.body.version.id);
assert.equal(newest.label, null);
assert.equal(oldest.label, "初稿");
pass("版本列表返回 label，未命名版本为 null");

const detail = await call(versionsPath + "/" + first.body.version.id, { cookie: owner.cookie });
expect(detail, 200, "读取版本详情");
assert.equal(detail.body.version.label, "初稿");
assert.ok(detail.body.version.content.includes("第一版正文"));
pass("版本详情返回 label 与完整正文");

const renamed = await call(versionsPath + "/" + second.body.version.id, { method: "PATCH", cookie: owner.cookie, data: { label: "  第二版  " } });
expect(renamed, 200, "PATCH 设置版本名称");
assert.equal(renamed.body.version.label, "第二版");
const renamedDetail = await call(versionsPath + "/" + second.body.version.id, { cookie: owner.cookie });
assert.equal(renamedDetail.body.version.label, "第二版");
const renamedList = await call(versionsPath, { cookie: owner.cookie });
assert.equal(renamedList.body.versions[0].label, "第二版");
pass("PATCH 设置名称会去除首尾空白，并同步到列表与详情");

const cleared = await call(versionsPath + "/" + first.body.version.id, { method: "PATCH", cookie: owner.cookie, data: { label: "" } });
expect(cleared, 200, "PATCH 空字符串清除名称");
assert.equal(cleared.body.version.label, null);
const nullCleared = await call(versionsPath + "/" + second.body.version.id, { method: "PATCH", cookie: owner.cookie, data: { label: null } });
expect(nullCleared, 200, "PATCH null 清除名称");
assert.equal(nullCleared.body.version.label, null);
const clearedList = await call(versionsPath, { cookie: owner.cookie });
assert.deepEqual(clearedList.body.versions.map(item => item.label), [null, null]);
pass("空字符串与 null 都能清除名称，列表恢复显示时间");

const tooLong = "版".repeat(81);
await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: tooLong } }), 400, "超长名称");
const exact = "版".repeat(80);
const boundary = await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: exact } });
expect(boundary, 200, "80 字名称");
assert.equal(boundary.body.version.label, exact);
pass("名称超过 80 字被拒绝，恰好 80 字可以保存");

const createdLongLabel = await saveVersion({ content: document("超长新建名称"), label: tooLong });
expect(createdLongLabel, 400, "POST 超长名称");
await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { title: "没有 label 字段" } }), 400, "缺少 label 字段");
await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: 42 } }), 400, "label 类型错误");
await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: "含换行\n的名称" } }), 400, "label 含控制字符");
pass("缺少名称、类型错误、控制字符与超长名称都被拒绝");

await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: "初稿" } });
const byViewer = await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: viewer.cookie, data: { label: "查看者尝试改名" } });
assert.ok([401, 403, 404].includes(byViewer.status), "未加入空间前不能改名: " + byViewer.status);

const invitation = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "viewer" } });
assert.ok([200, 201].includes(invitation.status), "创建邀请: " + invitation.status);
const joined = await call("/api/join", { method: "POST", cookie: viewer.cookie, data: { token: invitation.body.token } });
assert.ok([200, 201].includes(joined.status), "接受邀请: " + joined.status);
await expect(await call(versionsPath, { cookie: viewer.cookie }), 200, "只读成员可读版本列表");
await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: viewer.cookie, data: { label: "查看者改名" } }), 403, "只读成员改名");
await expect(await call(versionsPath + "/" + oldest.id, { cookie: viewer.cookie }), 200, "只读成员可读详情");
pass("只读成员可以查看版本，但重命名会被拒绝");

await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: outsider.cookie, data: { label: "局外人改名" } }), 404, "其他空间成员改名");
await expect(await call(versionsPath + "/" + oldest.id, { cookie: outsider.cookie }), 404, "其他空间成员读取");
pass("其他空间的成员无法读取或重命名版本");

await expect(await call(versionsPath + "/" + oldest.id, { method: "PATCH", cookie: owner.cookie, data: { label: "缺来源" }, origin: null }), 403, "缺少 Origin");
await expect(await call(versionsPath + "/not-a-version-id", { method: "PATCH", cookie: owner.cookie, data: { label: "无效标识" } }), 400, "非法版本标识");
await expect(await call(versionsPath + "/" + randomUUID(), { method: "PATCH", cookie: owner.cookie, data: { label: "不存在" } }), 404, "不存在的版本");
pass("缺失同源来源、非法标识与不存在的版本都被拒绝");

const lastList = await call(versionsPath, { cookie: owner.cookie });
assert.equal(lastList.body.versions.find(item => item.id === oldest.id).label, "初稿", "被拒绝的改名不能写入");
pass("被拒绝的重命名不会改动已保存的名称");

await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
await expect(await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie }), 200, "删除验收文档");
await expect(await call(versionsPath, { cookie: owner.cookie }), 404, "删除后版本列表不可读");
pass("清理验收文档及其版本记录");

console.log("\n历史版本命名与对比 API 验收全部通过（" + checks + " 组）");
