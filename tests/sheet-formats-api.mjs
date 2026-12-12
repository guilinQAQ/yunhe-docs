import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 在线表格格式（加粗/斜体/颜色/对齐）与合并单元格。
// 用法：node tests/sheet-formats-api.mjs http://127.0.0.1:5173
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "fmt_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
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
    let parsed = text; try { parsed = JSON.parse(text); } catch {}
    const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    return { status: response.status, body: parsed, cookie: setCookies.map(v => v.split(";")[0]).find(v => v.startsWith("yunhe_session=")) || "" };
  }
  throw new Error("call failed after retries: " + method + " " + path);
}
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 200));
async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "格式验收-" + tag, email, password: "format-pass-123" } });
  expect(result, 201, "注册 " + tag);
  return { cookie: result.cookie, id: result.body.user.id };
}

const owner = await register("owner");
const viewer = await register("viewer");
const created = await call("/api/sheets", { method: "POST", cookie: owner.cookie, data: { name: "格式验收表格 " + run } });
expect(created, 201, "创建表格");
const sheetId = created.body.id;
const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "viewer" } });
expect(await call("/api/join", { method: "POST", cookie: viewer.cookie, data: { token: invite.body.token } }), [200, 201].includes(invite.status) ? 200 : 201, "查看者加入");

for (const [cell, value] of [["A1", "10"], ["B1", "20"], ["A2", "30"]]) {
  expect(await call("/api/sheets/" + sheetId + "/cells/" + cell, { method: "PUT", cookie: owner.cookie, data: { value } }), 200, "写入 " + cell);
}
const styled = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", bold: true, color: "#d93025", align: "center" }, { cell: "B1", italic: true, background: "#fff2cc" }] } });
expect(styled, 200, "设置格式");
const snapshot = await call("/api/sheets/" + sheetId, { cookie: owner.cookie });
expect(snapshot, 200, "读取表格");
const a1 = snapshot.body.cells.find(cell => cell.cell === "A1");
assert.equal(a1.value, "10");
assert.equal(a1.bold, true);
assert.equal(a1.italic, false);
assert.equal(a1.color, "#d93025");
assert.equal(a1.align, "center");
const b1 = snapshot.body.cells.find(cell => cell.cell === "B1");
assert.equal(b1.italic, true);
assert.equal(b1.background, "#fff2cc");
pass("格式随单元格保存：加粗/斜体/文字颜色/填充/对齐");

const advancedStyle = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A2", numberFormat: "currency", border: true }, { cell: "B2", numberFormat: "percent" }] } });
expect(advancedStyle, 200, "设置数字格式与边框");
const styledSnap = await call("/api/sheets/" + sheetId, { cookie: owner.cookie });
const a2 = styledSnap.body.cells.find(cell => cell.cell === "A2");
const b2 = styledSnap.body.cells.find(cell => cell.cell === "B2");
assert.equal(a2.numberFormat, "currency");
assert.equal(a2.border, true);
assert.equal(b2.numberFormat, "percent");
assert.equal(b2.border, false);
pass("数字格式与边框随单元格保存");

const badFormat = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", numberFormat: "money" }] } });
expect(badFormat, 400, "非法数字格式被拒绝");
const badBorder = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", border: "yes" }] } });
expect(badBorder, 400, "非法边框值被拒绝");
pass("数字格式与边框参数校验");

const merged = await call("/api/sheets/" + sheetId + "/merges", { method: "POST", cookie: owner.cookie, data: { start: "A1", end: "B2", merge: true } });
expect(merged, 200, "合并单元格");
assert.equal(merged.body.merges.length, 1);
assert.deepEqual(merged.body.merges[0], { start: "A1", end: "B2" });
pass("合并矩形区域并持久化");

const overlap = await call("/api/sheets/" + sheetId + "/merges", { method: "POST", cookie: owner.cookie, data: { start: "B2", end: "C3", merge: true } });
expect(overlap, 409, "重叠合并被拒绝");
pass("与已有合并区域重叠时返回 409");

const tooBig = await call("/api/sheets/" + sheetId + "/merges", { method: "POST", cookie: owner.cookie, data: { start: "A1", end: "K20", merge: true } });
assert.ok([400, 409].includes(tooBig.status), "超大合并应被拒绝");
pass("超大/非法合并区域被拒绝");

const viewerStyle = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: viewer.cookie, data: { cells: [{ cell: "A1", bold: true }] } });
expect(viewerStyle, 403, "查看者不能改格式");
const viewerMerge = await call("/api/sheets/" + sheetId + "/merges", { method: "POST", cookie: viewer.cookie, data: { start: "A1", end: "B2", merge: false } });
expect(viewerMerge, 403, "查看者不能合并");
pass("查看者只能读取，不能修改格式或合并");

const badColor = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", color: "red" }] } });
expect(badColor, 400, "非法颜色被拒绝");
const badAlign = await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", align: "middle" }] } });
expect(badAlign, 400, "非法对齐被拒绝");
pass("颜色与对齐参数校验");

const unmerged = await call("/api/sheets/" + sheetId + "/merges", { method: "POST", cookie: owner.cookie, data: { start: "A1", end: "B2", merge: false } });
expect(unmerged, 200, "取消合并");
assert.equal(unmerged.body.merges.length, 0);
pass("取消合并");

await call("/api/files/" + sheetId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
expect(await call("/api/files/" + sheetId, { method: "DELETE", cookie: owner.cookie }), 200, "清理表格");
pass("清理验收表格");

console.log("\n表格格式与合并验收全部通过（" + checks + " 组）");
