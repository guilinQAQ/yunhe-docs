import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 评论 @ 提及与通知中心。
// 用法：node tests/notifications-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "ntf_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

async function call(path, { method = "GET", cookie, data } = {}) {
  const headers = { origin: base };
  if (cookie) headers.cookie = cookie;
  let payload;
  if (data !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(data); }
  const response = await fetch(base + path, { method, headers, body: payload, redirect: "manual" });
  const text = await response.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch {}
  const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  return { status: response.status, body: parsed, cookie: setCookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));

async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "通知验收-" + tag, email, password: "notice-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { email, cookie: result.cookie, id: result.body.user.id };
}

const owner = await register("owner");
const member = await register("member");

const created = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "通知验收文档 " + run, template: "blank" } });
expect(created, 201, "创建文档");
const docId = created.body.id;

const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "editor" } });
assert.ok([200, 201].includes(invite.status), "创建邀请: " + invite.status);
expect(await call("/api/join", { method: "POST", cookie: member.cookie, data: { token: invite.body.token } }), [200, 201].includes(invite.status) ? 200 : 201, "加入空间");

const members = await call("/api/members", { cookie: owner.cookie });
expect(members, 200, "成员列表");
assert.ok(members.body.members.some(item => item.id === member.id && item.email === member.email), "成员列表应包含被邀请成员");
pass("成员列表提供 @ 提及候选");

const anonymous = await call("/api/notifications");
expect(anonymous, 401, "未登录读取通知");
pass("未登录不能读取通知");

const comment = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "@通知验收-member 请看一下这段", mentions: [member.id] } });
expect(comment, 201, "发表带 @ 的评论");
assert.deepEqual(comment.body.mentions, [member.id]);
pass("评论可以 @ 空间成员");

const memberNotices = await call("/api/notifications", { cookie: member.cookie });
expect(memberNotices, 200, "被提及成员读取通知");
assert.equal(memberNotices.body.unreadCount, 1);
const mentionNotice = memberNotices.body.notifications[0];
assert.equal(mentionNotice.kind, "mention");
assert.equal(mentionNotice.fileId, docId);
assert.match(mentionNotice.fileName, /通知验收文档/);
assert.ok(mentionNotice.preview.includes("请看一下这段"));
pass("@ 提及会生成一条未读通知");

await new Promise(resolve => setTimeout(resolve, 5));
const readOne = await call("/api/notifications/read", { method: "POST", cookie: member.cookie, data: { ids: [mentionNotice.id] } });
expect(readOne, 200, "标记单条已读");
assert.equal(readOne.body.unreadCount, 0);
const afterRead = await call("/api/notifications", { cookie: member.cookie });
assert.ok(afterRead.body.notifications[0].readAt, "已读通知应有 readAt");
pass("通知支持单条已读");

const reply = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: member.cookie, data: { body: "看到了，稍后修改。", parentId: comment.body.id } });
expect(reply, 201, "被提及成员回复");
const ownerNotices = await call("/api/notifications", { cookie: owner.cookie });
expect(ownerNotices, 200, "评论作者读取通知");
assert.equal(ownerNotices.body.unreadCount, 1);
assert.equal(ownerNotices.body.notifications[0].kind, "reply");
pass("回复会通知主评论作者");

const markAll = await call("/api/notifications/read", { method: "POST", cookie: owner.cookie, data: { all: true } });
expect(markAll, 200, "全部已读");
assert.equal(markAll.body.unreadCount, 0);
pass("支持全部已读");

const invalidMention = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "提及不存在的人", mentions: [randomUUID()] } });
expect(invalidMention, 400, "非空间成员不能被提及");
pass("不能 @ 非空间成员");

const readEmpty = await call("/api/notifications/read", { method: "POST", cookie: owner.cookie, data: {} });
expect(readEmpty, 400, "缺少通知 id");
pass("已读接口校验参数");

await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie });
const gone = await call("/api/notifications", { cookie: member.cookie });
assert.equal(gone.body.unreadCount, 0);
pass("删除文档后关联通知一并清理");

console.log("\n评论 @ 提及与通知中心验收全部通过（" + checks + " 组）");
