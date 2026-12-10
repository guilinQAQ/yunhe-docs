import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 评论引用锚点 + 远程光标 presence + 通知列表 limit。
// 用法：node tests/anchors-presence-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "anch_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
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
  const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  return { status: response.status, body: parsed, cookie: setCookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));

async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "锚点验收-" + tag, email, password: "anchor-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { cookie: result.cookie, id: result.body.user.id };
}

const owner = await register("owner");
const member = await register("member");
const created = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "锚点验收文档 " + run, template: "blank" } });
expect(created, 201, "创建文档");
const docId = created.body.id;
const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "editor" } });
expect(await call("/api/join", { method: "POST", cookie: member.cookie, data: { token: invite.body.token } }), [200, 201].includes(invite.status) ? 200 : 201, "成员加入");

const anchorComment = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "这段需要补充数据", anchorText: "需要补充数据的段落" } });
expect(anchorComment, 201, "带引用锚点评论");
assert.equal(anchorComment.body.anchorText, "需要补充数据的段落");
const list = await call("/api/files/" + docId + "/comments", { cookie: owner.cookie });
assert.equal(list.body.comments[0].anchorText, "需要补充数据的段落");
pass("评论可以保存引用文字，列表返回 anchorText");

const longAnchor = "很长".repeat(200);
const clipped = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "长锚点", anchorText: longAnchor } });
expect(clipped, 201, "超长引用");
assert.equal(clipped.body.anchorText.length, 200);
pass("引用文字超过 200 字会截断");

const clientId = randomUUID();
const presence = await call("/api/documents/" + docId + "/presence", { method: "POST", cookie: member.cookie, data: { clientId, selection: { from: 1, to: 5 } } });
expect(presence, 200, "上报远程光标");
const doc = await call("/api/documents/" + docId, { cookie: owner.cookie });
expect(doc, 200, "读取文档");
const person = doc.body.presence.find(item => item.userId === member.id);
assert.ok(person, "presence 应包含成员");
assert.equal(person.selectionFrom, 1);
assert.equal(person.selectionTo, 5);
pass("文档 presence 返回选中位置，可用于绘制远程光标");

const badPresence = await call("/api/documents/" + docId + "/presence", { method: "POST", cookie: member.cookie, data: { clientId, selection: { from: 9, to: 2 } } });
expect(badPresence, 200, "非法选区不报错");
const after = await call("/api/documents/" + docId, { cookie: owner.cookie });
const personAfter = after.body.presence.find(item => item.userId === member.id);
assert.ok(personAfter);
assert.equal(personAfter.selectionFrom, null);
pass("非法选区被忽略，不写入坐标");

const notices = await call("/api/notifications?limit=1", { cookie: owner.cookie });
expect(notices, 200, "通知列表 limit");
assert.ok(notices.body.notifications.length <= 1);
pass("通知列表支持 limit 参数（详情页用）");

await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie });
pass("清理验收文档");

console.log("\n引用锚点、远程光标与通知列表验收全部通过（" + checks + " 组）");
