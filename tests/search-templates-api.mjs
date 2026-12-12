import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerCookieUser } from "./_api-auth.mjs";

// 模板库与全文搜索（使用真实注册会话 Cookie）。
const base = new URL(process.argv[2] || "http://127.0.0.1:8787").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const user = await registerCookieUser(base, { name: "搜索验收", email: `search_${Date.now()}_${randomUUID().slice(0, 8)}@example.test` });
let checks = 0;
const pass = name => console.log("PASS " + (++checks) + ": " + name);
async function call(path, { method = "GET", data, cookie = user.cookie } = {}) {
  const headers = { origin: base, cookie };
  let body;
  if (data !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(data); }
  const response = await fetch(base + path, { method, headers, body, redirect: "manual" });
  const text = await response.text();
  let parsed = text; try { parsed = JSON.parse(text); } catch {}
  return { status: response.status, body: parsed };
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 160));
const created = [];
try {
  for (const [template, name] of [["weekly", "周报模板"], ["okr", "OKR 模板"], ["review", "复盘模板"]]) {
    const doc = await call("/api/documents", { method: "POST", data: { name: name + "-" + Date.now(), template } });
    expect(doc, 201, "创建" + name);
    assert.ok(doc.body.id);
    created.push(doc.body.id);
  }
  const invalid = await call("/api/documents", { method: "POST", data: { name: "无效模板", template: "unknown" } });
  expect(invalid, 400, "无效模板被拒绝");
  pass("三种新模板可创建，非法模板 400");

  const doc = await call("/api/documents", { method: "POST", data: { name: "搜索验收文档-" + Date.now(), template: "blank" } });
  expect(doc, 201, "创建搜索文档");
  created.push(doc.body.id);
  const content = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "这是一段全文搜索专用锚点内容。" }] }] });
  expect(await call("/api/documents/" + doc.body.id + "/versions", { method: "POST", data: { content, kind: "manual" } }), 201, "保存版本");
  const docSearch = await call("/api/search?q=" + encodeURIComponent("全文搜索专用锚点"));
  expect(docSearch, 200, "搜索文档");
  assert.ok(docSearch.body.results.some(item => item.id === doc.body.id), "文档搜索结果应包含验收文档");
  assert.ok(docSearch.body.results.find(item => item.id === doc.body.id).snippet.includes("锚点"));
  pass("全文搜索能命中文档正文并返回摘要");

  const sheet = await call("/api/sheets", { method: "POST", data: { name: "搜索验收表格-" + Date.now() } });
  expect(sheet, 201, "创建表格");
  created.push(sheet.body.id);
  expect(await call("/api/sheets/" + sheet.body.id + "/cells/A1", { method: "PUT", data: { value: "表格搜索专用锚点" } }), 200, "写入表格");
  const sheetSearch = await call("/api/search?q=" + encodeURIComponent("表格搜索专用锚点"));
  expect(sheetSearch, 200, "搜索表格");
  assert.ok(sheetSearch.body.results.some(item => item.id === sheet.body.id && item.location === "Sheet1 · A1"));
  pass("全文搜索能命中表格单元格并标注位置");

  const empty = await call("/api/search?q=");
  expect(empty, 200, "空关键词");
  assert.equal(empty.body.results.length, 0);
  pass("空关键词返回空结果");

  for (const id of created) {
    await call("/api/files/" + id, { method: "PATCH", data: { trashed: true } });
    await call("/api/files/" + id, { method: "DELETE" });
  }
  pass("清理验收数据");
  console.log("\n模板库与全文搜索验收全部通过（" + checks + " 组）");
} catch (error) {
  for (const id of created) {
    await call("/api/files/" + id, { method: "PATCH", data: { trashed: true } });
    await call("/api/files/" + id, { method: "DELETE" });
  }
  throw error;
}
