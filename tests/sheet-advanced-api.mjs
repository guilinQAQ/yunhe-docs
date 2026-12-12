import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// 表格批量写值（排序/粘贴）与格式保留。
const base = new URL(process.argv[2] || "http://127.0.0.1:5173").origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Run only against a local server");
const run = "adv_qa_" + Date.now() + "_" + randomUUID().slice(0, 8);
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
const expect = (result, status, label) => assert.equal(result.status, status, label + ": got " + result.status + " " + String(result.body).slice(0, 160));
async function register(tag) {
  const email = run + "_" + tag + "@example.test";
  const result = await call("/api/auth/register", { method: "POST", data: { name: "批量验收-" + tag, email, password: "adv-pass-123" } });
  expect(result, 201, "注册");
  return { cookie: result.cookie, id: result.body.user.id };
}
const owner = await register("owner");
const viewer = await register("viewer");
const created = await call("/api/sheets", { method: "POST", cookie: owner.cookie, data: { name: "批量写值 " + run } });
expect(created, 201, "创建表格");
const sheetId = created.body.id;
const invite = await call("/api/invites", { method: "POST", cookie: owner.cookie, data: { role: "viewer" } });
expect(await call("/api/join", { method: "POST", cookie: viewer.cookie, data: { token: invite.body.token } }), 200, "查看者加入");

for (const [cell, value] of [["A1", "3"], ["A2", "1"], ["A3", "2"]]) {
  expect(await call("/api/sheets/" + sheetId + "/cells/" + cell, { method: "PUT", cookie: owner.cookie, data: { value } }), 200, "写入 " + cell);
}
expect(await call("/api/sheets/" + sheetId + "/styles", { method: "POST", cookie: owner.cookie, data: { cells: [{ cell: "A1", bold: true, color: "#d93025" }] } }), 200, "设置格式");
const batch = await call("/api/sheets/" + sheetId + "/cells", { method: "PATCH", cookie: owner.cookie, data: { cells: [{ cell: "A1", value: "1" }, { cell: "A2", value: "2" }, { cell: "A3", value: "3" }] } });
expect(batch, 200, "批量写值");
const snapshot = await call("/api/sheets/" + sheetId, { cookie: owner.cookie });
const values = Object.fromEntries(snapshot.body.cells.map(cell => [cell.cell, cell.value]));
assert.deepEqual([values.A1, values.A2, values.A3], ["1", "2", "3"]);
const a1 = snapshot.body.cells.find(cell => cell.cell === "A1");
assert.equal(a1.bold, true);
assert.equal(a1.color, "#d93025");
pass("批量写值按顺序生效且保留单元格格式");

const viewerBatch = await call("/api/sheets/" + sheetId + "/cells", { method: "PATCH", cookie: viewer.cookie, data: { cells: [{ cell: "A1", value: "x" }] } });
expect(viewerBatch, 403, "查看者不能批量写值");
pass("查看者不能批量写值");

const tooMany = await call("/api/sheets/" + sheetId + "/cells", { method: "PATCH", cookie: owner.cookie, data: { cells: Array.from({ length: 501 }, (_, index) => ({ cell: "A" + ((index % 5) + 1), value: String(index) })) } });
expect(tooMany, 400, "超过 500 个单元格");
const outside = await call("/api/sheets/" + sheetId + "/cells", { method: "PATCH", cookie: owner.cookie, data: { cells: [{ cell: "Z99", value: "x" }] } });
expect(outside, 400, "越界单元格");
pass("批量写值数量与边界校验");

await call("/api/files/" + sheetId, { method: "PATCH", cookie: owner.cookie, data: { trashed: true } });
expect(await call("/api/files/" + sheetId, { method: "DELETE", cookie: owner.cookie }), 200, "清理");
pass("清理验收表格");
console.log("\n表格批量写值验收全部通过（" + checks + " 组）");
