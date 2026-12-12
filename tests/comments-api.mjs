import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 评论回复与解决：针对本地开发/生产服务运行。
// 用法：node tests/comments-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || process.env.DOCS_TEST_BASE_URL || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "cmt_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);

async function call(path, { method = "GET", cookie, data } = {}) {
  const headers = { origin: base };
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
    return { status: response.status, body: parsed, cookie: setCookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
  }
  throw new Error("call failed after retries: " + method + " " + path);
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));

async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "评论验收-" + tag, email, password: "comment-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { email, cookie: result.cookie };
}

const owner = await register("owner");
const viewer = await register("viewer");
const created = await call("/api/documents", { method: "POST", cookie: owner.cookie, data: { name: "评论验收文档 " + run, template: "blank" } });
expect(created, 201, "创建文档");
const docId = created.body.id;

const first = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "这里的排版还可以再紧凑一点吗？" } });
expect(first, 201, "发表主评论");
assert.equal(first.body.parentId, null);
pass("主评论创建成功且 parentId 为空");

const reply = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "可以，我把段落间距调小。", parentId: first.body.id } });
expect(reply, 201, "回复主评论");
assert.equal(reply.body.parentId, first.body.id);
pass("可以回复主评论，回复记录 parentId");

const nested = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "回复的回复", parentId: reply.body.id } });
expect(nested, 400, "禁止二级嵌套回复");
pass("不允许回复一条回复");

const empty = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "   " } });
expect(empty, 400, "空评论校验");
pass("空评论被拒绝");

const stranger = await call("/api/files/" + docId + "/comments", { method: "GET" });
assert.ok([401, 404].includes(stranger.status), "未登录不能读取评论");
pass("未登录不能读取评论");

const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "viewer" } });
assert.ok([200, 201].includes(invite.status), "创建邀请: " + invite.status + " " + String(invite.body).slice(0, 120));
const joined = await call("/api/join", { method: "POST", cookie: viewer.cookie, data: { token: invite.body.token } });
assert.ok([200, 201].includes(joined.status), "接受邀请: " + joined.status);
const viewerComment = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: viewer.cookie, data: { body: "只读成员不能评论" } });
expect(viewerComment, 403, "只读成员不能评论");
const viewerResolve = await call("/api/files/" + docId + "/comments/" + first.body.id, { method: "PATCH", cookie: viewer.cookie, data: { resolved: true } });
expect(viewerResolve, 403, "只读成员不能解决讨论");
pass("只读成员不能评论或解决讨论");

const resolved = await call("/api/files/" + docId + "/comments/" + first.body.id, { method: "PATCH", cookie: owner.cookie, data: { resolved: true } });
expect(resolved, 200, "标记讨论已解决");
assert.ok(resolved.body.resolvedAt, "解决后应有 resolvedAt");
const replyResolved = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "解决后还能回复吗", parentId: first.body.id } });
expect(replyResolved, 400, "已解决讨论不能继续回复");
pass("讨论解决后拒绝继续回复");

const reopened = await call("/api/files/" + docId + "/comments/" + first.body.id, { method: "PATCH", cookie: owner.cookie, data: { resolved: false } });
expect(reopened, 200, "重新打开讨论");
assert.equal(reopened.body.resolvedAt, null);
const replyAgain = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "重新打开后继续讨论。", parentId: first.body.id } });
expect(replyAgain, 201, "重新打开后可回复");
pass("重新打开讨论后恢复回复");

const list = await call("/api/files/" + docId + "/comments", { cookie: owner.cookie });
expect(list, 200, "读取评论列表");
assert.equal(list.body.comments.length, 3);
assert.ok("parentId" in list.body.comments[0] && "resolvedAt" in list.body.comments[0], "列表应包含回复与解决字段");
pass("评论列表返回回复关系与解决状态");

const invalidParent = await call("/api/files/" + docId + "/comments", { method: "POST", cookie: owner.cookie, data: { body: "回复不存在的讨论", parentId: randomUUID() } });
expect(invalidParent, 400, "无效 parentId");
pass("回复不存在的讨论被拒绝");

const edited = await call("/api/files/" + docId + "/comments/" + replyAgain.body.id, { method: "PATCH", cookie: owner.cookie, data: { body: "编辑后的回复内容" } });
expect(edited, 200, "编辑自己的回复");
assert.equal(edited.body.body, "编辑后的回复内容");
const emptyEdit = await call("/api/files/" + docId + "/comments/" + replyAgain.body.id, { method: "PATCH", cookie: owner.cookie, data: { body: "   " } });
expect(emptyEdit, 400, "空内容编辑被拒绝");
pass("评论支持编辑（仅自己的评论，空内容拒绝）");

const viewerEdit = await call("/api/files/" + docId + "/comments/" + replyAgain.body.id, { method: "PATCH", cookie: viewer.cookie, data: { body: "查看者尝试编辑" } });
expect(viewerEdit, 403, "查看者不能编辑");
const viewerDelete = await call("/api/files/" + docId + "/comments/" + replyAgain.body.id, { method: "DELETE", cookie: viewer.cookie });
expect(viewerDelete, 403, "查看者不能删除");
pass("查看者不能编辑或删除他人的评论");

const deletedReply = await call("/api/files/" + docId + "/comments/" + replyAgain.body.id, { method: "DELETE", cookie: owner.cookie });
expect(deletedReply, 200, "删除自己的回复");
const afterReply = await call("/api/files/" + docId + "/comments", { cookie: owner.cookie });
assert.equal(afterReply.body.comments.length, 2);
pass("删除自己的回复后列表同步");

await call("/api/files/" + docId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
await call("/api/files/" + docId, { method: "DELETE", cookie: owner.cookie });
pass("清理验收文档");

console.log("\n评论回复与解决验收全部通过（" + checks + " 组）");
