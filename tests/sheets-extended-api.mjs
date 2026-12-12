import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerCookieUser } from "./_api-auth.mjs";

// 覆盖表格多工作表/规则/图表/透视、PDF 任务只读轮询与权限收口、以及目录授权与公开链接边界校验。
const base = new URL(process.argv[2] || "http://127.0.0.1:8787").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "ext_" + Date.now() + "_" + randomUUID().slice(0, 8);
const owner = await registerCookieUser(base, { name: "Owner", email: run + "_owner@example.test" });
const viewer = await registerCookieUser(base, { name: "Viewer", email: run + "_viewer@example.test" });

let checks = 0;
const pass = (name) => console.log("PASS " + (++checks) + ": " + name);

async function call(user, path, { method = "GET", data } = {}) {
  const headers = { origin: base };
  if (user) headers.cookie = user.cookie;
  let body;
  if (data !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(data);
  }
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await fetch(base + path, { method, headers, body, redirect: "manual" });
    const text = await response.text();
    if (response.status === 503 && /worker restarted/i.test(text) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 350 * attempt));
      continue;
    }
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-json
    }
    return { status: response.status, body: parsed, headers: response.headers };
  }
  throw new Error("call failed after retries: " + method + " " + path);
}

const expect = (res, status, label) =>
  assert.equal(res.status, status, `${label}: expected ${status}, got ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);

// 1. 表格多工作表、条件格式、数据验证、图表与数据透视
const createdSheet = await call(owner, "/api/sheets", { method: "POST", data: { name: "扩展能力验收 " + run } });
expect(createdSheet, 201, "创建表格");
const sheetId = createdSheet.body.id;

const addPage = await call(owner, `/api/sheets/${sheetId}/pages`, { method: "POST", data: { name: "第二页" } });
expect(addPage, 201, "新建工作表");
const page2 = addPage.body.page.id;
assert.ok(addPage.body.pages.length === 2);

const renamePage = await call(owner, `/api/sheets/${sheetId}/pages`, { method: "PATCH", data: { id: page2, name: "预算页" } });
expect(renamePage, 200, "重命名工作表");
assert.equal(renamePage.body.page.name, "预算页");
pass("表格多工作表创建与重命名正常");

// 写入数据并保存条件格式与数字验证规则
expect(
  await call(owner, `/api/sheets/${sheetId}/rules?page=${encodeURIComponent(page2)}`, {
    method: "POST",
    data: {
      type: "conditional",
      rules: [{ id: "r1", range: "B2:B10", operator: "gt", value1: "100", style: { background: "#ffe4e6", bold: true } }],
    },
  }),
  200,
  "保存条件格式",
);
expect(
  await call(owner, `/api/sheets/${sheetId}/rules?page=${encodeURIComponent(page2)}`, {
    method: "POST",
    data: {
      type: "validations",
      rules: [{ id: "v1", range: "B2:B10", type: "number", min: 0, max: 1000, message: "请输入 0-1000" }],
    },
  }),
  200,
  "保存数据验证",
);
expect(
  await call(owner, `/api/sheets/${sheetId}/cells/B2?page=${encodeURIComponent(page2)}`, {
    method: "PUT",
    data: { value: "2500" },
  }),
  400,
  "超出验证范围的值被服务端拒绝",
);
expect(
  await call(owner, `/api/sheets/${sheetId}/cells/B2?page=${encodeURIComponent(page2)}`, {
    method: "PUT",
    data: { value: "300" },
  }),
  200,
  "合法值允许写入",
);
pass("工作表条件格式与服务端数据验证生效");

expect(
  await call(owner, `/api/sheets/${sheetId}/charts?page=${encodeURIComponent(page2)}`, {
    method: "POST",
    data: { charts: [{ id: "c1", type: "bar", title: "季度对比", range: "A1:B4" }] },
  }),
  200,
  "保存图表",
);
expect(
  await call(owner, `/api/sheets/${sheetId}/pivot?page=${encodeURIComponent(page2)}`, {
    method: "POST",
    data: { rowIndex: 0, valueIndex: 1, aggregation: "average" },
  }),
  200,
  "保存透视配置",
);
const pageSnap = await call(owner, `/api/sheets/${sheetId}?page=${encodeURIComponent(page2)}`);
expect(pageSnap, 200, "读取工作表快照");
assert.equal(pageSnap.body.conditional.length, 1);
assert.equal(pageSnap.body.validations.length, 1);
assert.equal(pageSnap.body.charts.length, 1);
assert.equal(pageSnap.body.pivot?.aggregation, "average");
pass("图表与数据透视配置按工作表持久化并正确回显");

// 删除工作表后，对其旧 pageId 的写操作必须返回 404
expect(await call(owner, `/api/sheets/${sheetId}/pages?id=${encodeURIComponent(page2)}`, { method: "DELETE" }), 200, "删除工作表");
expect(
  await call(owner, `/api/sheets/${sheetId}/cells/B2?page=${encodeURIComponent(page2)}`, {
    method: "PUT",
    data: { value: "100" },
  }),
  404,
  "向已删除工作表写入返回 404",
);
pass("删除工作表后拒绝向失效 pageId 静默回退写入");

// 2. 文件夹不可设置单文件权限；仅拥有单文档授权的 viewer 不可创建公开分享链接；公开链接密码至少 6 位
const folder = await call(owner, "/api/files", { method: "POST", data: { kind: "folder", name: "目录权限验收 " + run } });
expect(folder, 201, "创建文件夹");
const invite = await call(owner, "/api/invites", { method: "POST", data: { role: "viewer" } });
expect(invite, 201, "创建查看者邀请");
expect(await call(viewer, "/api/join", { method: "POST", data: { token: invite.body.token } }), 200, "查看者加入空间");

expect(
  await call(owner, `/api/files/${folder.body.id}/permissions`, {
    method: "PUT",
    data: { userId: viewer.id, canEdit: true },
  }),
  400,
  "禁止对文件夹设置单文件编辑授权",
);
const doc = await call(owner, "/api/documents", { method: "POST", data: { name: "权限与PDF验收 " + run, template: "blank" } });
expect(doc, 201, "创建文档");
expect(
  await call(owner, `/api/files/${doc.body.id}/permissions`, {
    method: "PUT",
    data: { userId: viewer.id, canEdit: true },
  }),
  200,
  "授予单文档编辑权限",
);
expect(
  await call(viewer, `/api/files/${doc.body.id}/share-links`, {
    method: "POST",
    data: { expiresDays: 7 },
  }),
  403,
  "仅获单文档授权的 viewer 不得创建公开外链",
);
expect(
  await call(owner, `/api/files/${doc.body.id}/share-links`, {
    method: "POST",
    data: { expiresDays: 7, password: "12345" },
  }),
  400,
  "少于 6 位的公开分享密码必须被拒绝",
);
pass("文件夹授权拒绝、viewer 外链越权拦截与 6 位分享密码下限生效");

// 3. PDF 异步任务：r2_key 隐藏、GET 只读、POST 推进、文件进回收站后任务立即返回 404
const createdJob = await call(owner, "/api/pdf/jobs", {
  method: "POST",
  data: { kind: "document", fileId: doc.body.id },
});
expect(createdJob, 202, "创建 PDF 任务");
const jobId = createdJob.body.job.id;
assert.ok(!("r2_key" in createdJob.body.job), "创建响应不得暴露 r2_key");
assert.equal(createdJob.body.job.status, "queued");

const getJob = await call(owner, `/api/pdf/jobs/${jobId}`);
expect(getJob, 200, "GET 只读查询任务状态");
assert.equal(getJob.body.job.status, "queued", "GET 不得推进任务状态机");
assert.ok(!("r2_key" in getJob.body.job), "GET 响应不得暴露 r2_key");

const postJob = await call(owner, `/api/pdf/jobs/${jobId}`, { method: "POST" });
expect(postJob, 200, "POST 推进任务处理");
assert.ok(["queued", "processing", "done", "error"].includes(postJob.body.job.status));
assert.ok(!("r2_key" in postJob.body.job), "POST 响应不得暴露 r2_key");

// 把文件移入回收站后，读取/推进该 PDF 任务必须返回 404
expect(await call(owner, `/api/files/${doc.body.id}`, { method: "PATCH", data: { trashed: true } }), 200, "文档移入回收站");
expect(await call(owner, `/api/pdf/jobs/${jobId}`), 404, "回收站文档的 PDF 任务 GET 返回 404");
expect(await call(owner, `/api/pdf/jobs/${jobId}`, { method: "POST" }), 404, "回收站文档的 PDF 任务 POST 返回 404");
pass("PDF 任务 GET 只读、隐藏 r2_key，且文档进回收站后立即失效");

// 清理测试数据
for (const fileId of [sheetId, folder.body.id, doc.body.id]) {
  await call(owner, `/api/files/${fileId}`, { method: "PATCH", data: { trashed: true } });
  await call(owner, `/api/files/${fileId}`, { method: "DELETE" });
}
pass("清理扩展集成测试数据");

console.log("\n扩展功能与安全收口 API 集成测试全部通过：" + checks + " 组");
