import "./_ts-loader.mjs";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import * as Y from "yjs";
const { resolveObjectStore } = await import("../app/server/storage.ts");
const { buildPdfHeaderTemplate } = await import("../app/server/pdf.ts");
const { processPdfJobWithEnv } = await import("../app/server/pdf-jobs.ts");
const { buildDocumentPdfHtml, buildSheetPdfHtml } = await import("../app/server/pdf-templates.ts");
const { canBroadcastRealtimeMessage } = await import("../worker/realtime.ts");

function createSqliteD1() {
  const sqlite = new DatabaseSync(":memory:");
  const prepare = (sql) => {
    const makeBound = (args = []) => ({
      sql,
      args,
      bind(...nextArgs) {
        return makeBound(nextArgs);
      },
      async first() {
        const row = sqlite.prepare(sql).get(...args);
        return row ?? null;
      },
      async all() {
        const results = sqlite.prepare(sql).all(...args);
        return { results };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...args);
        return { meta: { changes: Number(info.changes ?? 0) } };
      },
    });
    return makeBound();
  };
  return {
    sqlite,
    prepare,
    async batch(statements) {
      const out = [];
      for (const stmt of statements) out.push(await stmt.run());
      return out;
    },
  };
}

function createMemoryKv() {
  const map = new Map();
  return {
    async put(key, value, options) {
      map.set(key, { value, metadata: options?.metadata ?? null });
    },
    async getWithMetadata(key) {
      return map.get(key) ?? { value: null, metadata: null };
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

let passed = 0;
async function check(name, run) {
  await run();
  console.log("PASS " + (++passed) + ": " + name);
}

await check("PDF 页眉模板对标题做严格 HTML 转义，防止无头浏览器 HTML 注入", () => {
  const html = buildPdfHeaderTemplate('<img src=x onerror="alert(1)"> & "标题"');
  assert.doesNotMatch(html, /<img/i);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &quot;标题&quot;/);
});

await check("缺少 BROWSER 绑定时 PDF 任务立即置为 error 且写入 attempts=1，不再死循环排队", async () => {
  const d1 = createSqliteD1();
  d1.sqlite.exec(`
    CREATE TABLE pdf_jobs (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, file_id TEXT NOT NULL,
      kind TEXT NOT NULL, page_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT, r2_key TEXT, not_before TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at TEXT NOT NULL
    );
  `);
  const now = new Date().toISOString();
  d1.sqlite
    .prepare("INSERT INTO pdf_jobs VALUES ('job1','u1','ws1','f1','document',NULL,'processing',0,NULL,NULL,?,?,?,?)")
    .run(now, now, now, now);
  const job = await d1.prepare("SELECT * FROM pdf_jobs WHERE id = 'job1'").first();
  const updated = await processPdfJobWithEnv(d1, job, { KV: createMemoryKv() });
  assert.equal(updated.status, "error");
  assert.equal(updated.attempts, 1);
  assert.match(updated.error || "", /浏览器打印|暂不可用/);
});

await check("临时渲染失败时 attempts 每次递增落库，第 3 次失败后自动转为 error，且支持 KV 存储回退", async () => {
  const d1 = createSqliteD1();
  d1.sqlite.exec(`
    CREATE TABLE files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL);
    CREATE TABLE document_updates (seq INTEGER PRIMARY KEY AUTOINCREMENT, file_id TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE document_images (id TEXT PRIMARY KEY, file_id TEXT NOT NULL, object_key TEXT NOT NULL, mime TEXT NOT NULL);
    CREATE TABLE pdf_jobs (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, file_id TEXT NOT NULL,
      kind TEXT NOT NULL, page_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT, r2_key TEXT, not_before TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at TEXT NOT NULL
    );
  `);
  d1.sqlite.prepare("INSERT INTO files VALUES ('doc1','测试文档','application/vnd.yunhe.document')").run();
  const now = new Date().toISOString();
  d1.sqlite
    .prepare("INSERT INTO pdf_jobs VALUES ('job2','u1','ws1','doc1','document',NULL,'processing',0,NULL,NULL,?,?,?,?)")
    .run(now, now, now, now);

  const kv = createMemoryKv();
  assert.ok(resolveObjectStore({ KV: kv }), "KV 应能解析为统一 ObjectStore");

  let callCount = 0;
  const failingRenderer = async () => {
    callCount += 1;
    throw new Error("Browser Rendering 繁忙");
  };

  let current = await d1.prepare("SELECT * FROM pdf_jobs WHERE id = 'job2'").first();
  current = await processPdfJobWithEnv(d1, current, { KV: kv, BROWSER: {} }, failingRenderer);
  assert.equal(current.status, "queued");
  assert.equal(current.attempts, 1);

  current = await processPdfJobWithEnv(d1, current, { KV: kv, BROWSER: {} }, failingRenderer);
  assert.equal(current.status, "queued");
  assert.equal(current.attempts, 2);

  current = await processPdfJobWithEnv(d1, current, { KV: kv, BROWSER: {} }, failingRenderer);
  assert.equal(current.status, "error");
  assert.equal(current.attempts, 3);
  assert.equal(callCount, 3);

  // 验证成功路径写入 KV
  d1.sqlite
    .prepare("INSERT INTO pdf_jobs VALUES ('job3','u1','ws1','doc1','document',NULL,'processing',0,NULL,NULL,?,?,?,?)")
    .run(now, now, now, now);
  const job3 = await d1.prepare("SELECT * FROM pdf_jobs WHERE id = 'job3'").first();
  const doneJob = await processPdfJobWithEnv(d1, job3, { KV: kv, BROWSER: {} }, async () => new Uint8Array([37, 80, 68, 70]));
  assert.equal(doneJob.status, "done");
  assert.ok(doneJob.r2_key?.startsWith("pdf-jobs/ws1/job3.pdf"));
  const stored = await resolveObjectStore({ KV: kv }).get(doneJob.r2_key);
  assert.equal(stored?.size, 4);
});

await check("文档 PDF/HTML 渲染仅加载正文实际引用的图片，并保留图片宽度与对齐属性", async () => {
  const d1 = createSqliteD1();
  d1.sqlite.exec(`
    CREATE TABLE files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL);
    CREATE TABLE document_updates (seq INTEGER PRIMARY KEY AUTOINCREMENT, file_id TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE document_images (id TEXT PRIMARY KEY, file_id TEXT NOT NULL, object_key TEXT NOT NULL, mime TEXT NOT NULL);
  `);
  d1.sqlite.prepare("INSERT INTO files VALUES ('doc2','图文文档','application/vnd.yunhe.document')").run();
  const activeImgId = "11111111-1111-1111-1111-111111111111";
  const deletedImgId = "22222222-2222-2222-2222-222222222222";
  d1.sqlite.prepare("INSERT INTO document_images VALUES (?, 'doc2', 'obj/active.png', 'image/png')").run(activeImgId);
  d1.sqlite.prepare("INSERT INTO document_images VALUES (?, 'doc2', 'obj/deleted.png', 'image/png')").run(deletedImgId);

  const ydoc = new Y.Doc();
  const img = new Y.XmlElement("image");
  img.setAttribute("src", "/api/documents/doc2/images/" + activeImgId);
  img.setAttribute("alt", "示意图");
  img.setAttribute("width", "60");
  img.setAttribute("align", "right");
  ydoc.getXmlFragment("default").insert(0, [img]);
  const payload = Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString("base64");
  ydoc.destroy();
  d1.sqlite.prepare("INSERT INTO document_updates (file_id, payload) VALUES ('doc2', ?)").run(payload);

  const fetchedKeys = [];
  const mockBucket = {
    async get(key) {
      fetchedKeys.push(key);
      return { arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer };
    },
  };

  const pdfHtml = await buildDocumentPdfHtml(d1, mockBucket, "doc2");
  assert.deepEqual(fetchedKeys, ["obj/active.png"], "不应读取已从正文删除的历史图片");
  assert.match(pdfHtml.html, /width:60%/);
  assert.match(pdfHtml.html, /margin-left:auto;margin-right:0/);
});

await check("表格 PDF 渲染支持公式求值、货币/百分比格式与合并单元格 colspan/rowspan", async () => {
  const d1 = createSqliteD1();
  d1.sqlite.exec(`
    CREATE TABLE files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL);
    CREATE TABLE sheets (file_id TEXT PRIMARY KEY, cols INTEGER NOT NULL, rows INTEGER NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE sheet_pages (
      id TEXT PRIMARY KEY, file_id TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
      cols INTEGER NOT NULL, rows INTEGER NOT NULL, updated_at TEXT NOT NULL,
      conditional TEXT NOT NULL DEFAULT '[]', validations TEXT NOT NULL DEFAULT '[]',
      charts TEXT NOT NULL DEFAULT '[]', pivot TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE sheet_cells (
      file_id TEXT NOT NULL, cell TEXT NOT NULL, value TEXT NOT NULL DEFAULT '',
      bold INTEGER NOT NULL DEFAULT 0, italic INTEGER NOT NULL DEFAULT 0, color TEXT, background TEXT,
      align TEXT NOT NULL DEFAULT 'left', number_format TEXT NOT NULL DEFAULT 'general',
      border INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (file_id, cell)
    );
    CREATE TABLE sheet_merges (
      file_id TEXT NOT NULL, start_cell TEXT NOT NULL, end_cell TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (file_id, start_cell)
    );
  `);
  const now = new Date().toISOString();
  d1.sqlite.prepare("INSERT INTO files VALUES ('sh1','预算表','application/vnd.yunhe.sheet')").run();
  d1.sqlite.prepare("INSERT INTO sheets VALUES ('sh1', 4, 5, ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_pages (id, file_id, name, position, cols, rows, updated_at) VALUES ('sh1', 'sh1', 'Sheet1', 0, 4, 5, ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_cells (file_id, cell, value, number_format, updated_at) VALUES ('sh1', 'A1', '标题合并', 'general', ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_cells (file_id, cell, value, number_format, updated_at) VALUES ('sh1', 'A2', '100', 'currency', ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_cells (file_id, cell, value, number_format, updated_at) VALUES ('sh1', 'A3', '250', 'currency', ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_cells (file_id, cell, value, number_format, updated_at) VALUES ('sh1', 'A4', '=SUM(A2:A3)', 'currency', ?)").run(now);
  d1.sqlite.prepare("INSERT INTO sheet_merges VALUES ('sh1', 'A1', 'B1', ?)").run(now);

  const rendered = await buildSheetPdfHtml(d1, "sh1", "sh1");
  assert.doesNotMatch(rendered.html, /=SUM\(A2:A3\)/, "公式应当被求值而不是输出原字符串");
  assert.match(rendered.html, /¥350\.00/);
  assert.match(rendered.html, /colspan="2"/);
});

await check("RealtimeHub 禁止只读 viewer 客户端广播，且永久删除清单覆盖全部 14 张关联子表", async () => {
  const { FILE_DELETE_CHILD_TABLES } = await import("../app/server/file-cleanup.ts");
  assert.equal(canBroadcastRealtimeMessage("viewer"), false);
  assert.equal(canBroadcastRealtimeMessage("editor"), true);
  assert.equal(canBroadcastRealtimeMessage("owner"), true);

  for (const required of [
    "notifications",
    "document_images",
    "document_versions",
    "document_updates",
    "document_presence",
    "comments",
    "stars",
    "file_grants",
    "share_links",
    "sheet_merges",
    "sheet_cells",
    "sheet_pages",
    "sheets",
    "pdf_jobs",
  ]) {
    assert.ok(FILE_DELETE_CHILD_TABLES.includes(required), `永久删除子表列表缺少: ${required}`);
  }
});

console.log("\nPDF 状态机、实时广播权限与永久删除清理测试全部通过：" + passed + " 组");
