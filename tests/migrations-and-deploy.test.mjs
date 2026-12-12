import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import * as schema from "../db/schema.ts";
import { buildDeployConfig, listMigrationFiles } from "../scripts/deploy-cloudflare.mjs";
import { runIdempotentMigrations } from "../scripts/d1-migrations.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
async function check(name, run) {
  await run();
  console.log("PASS " + (++passed) + ": " + name);
}

function execSqlFile(db, filePath) {
  const raw = readFileSync(filePath, "utf8");
  const chunks = raw.split(/-->\s*statement-breakpoint/gi);
  for (const chunk of chunks) {
    const sql = chunk.trim();
    if (sql) db.exec(sql);
  }
}

await check("自动按序识别 drizzle 目录下全部 24 个 SQL 迁移文件（含 0023 安全索引与限流表）", () => {
  const files = listMigrationFiles(join(root, "drizzle"));
  assert.ok(files.length >= 24, "迁移文件数量应不少于 24 个");
  assert.equal(files[0], "0000_heavy_sebastian_shaw.sql");
  assert.ok(files.includes("0018_sheet_pages.sql"));
  assert.ok(files.includes("0021_pdf_jobs.sql"));
  assert.ok(files.includes("0022_sheet_pivot.sql"));
  assert.equal(files[files.length - 1], "0023_security_indexes_and_rate_limits.sql");
  const sorted = [...files].sort();
  assert.deepEqual(files, sorted);
});

await check("drizzle/*.sql 创建的所有业务表均已在 db/schema.ts 中完整定义", () => {
  const files = listMigrationFiles(join(root, "drizzle"));
  const sqlTables = new Set();
  for (const file of files) {
    const content = readFileSync(join(root, "drizzle", file), "utf8");
    for (const match of content.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+[`"]?([a-z0-9_]+)[`"]?/gi)) {
      sqlTables.add(match[1]);
    }
  }
  const schemaSource = readFileSync(join(root, "db", "schema.ts"), "utf8");
  const definedTables = new Set(
    [...schemaSource.matchAll(/sqliteTable\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]),
  );
  assert.ok(Object.keys(schema).length >= 21, "schema 导出数量应覆盖全部业务表");
  for (const tableName of sqlTables) {
    assert.ok(definedTables.has(tableName), `db/schema.ts 缺少表定义: ${tableName}`);
  }
});

await check("全量 24 份 SQL 迁移在空 SQLite 上可执行，且幂等迁移支持旧库基线登记与重复执行零报错", () => {
  const drizzleDir = join(root, "drizzle");
  const files = listMigrationFiles(drizzleDir);

  // 场景 1：全新空库执行全部迁移 + 再次运行零重复执行
  const fresh = new DatabaseSync(":memory:");
  const firstRun = runIdempotentMigrations({
    drizzleDir,
    queryJson: (sql) => fresh.prepare(sql).all(),
    executeSql: (sql) => fresh.exec(sql),
    executeFile: (absPath) => execSqlFile(fresh, absPath),
    log: () => {},
  });
  assert.equal(firstRun.applied.length, files.length);
  assert.equal(firstRun.baselined.length, 0);

  const tables = new Set(
    fresh.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => String(r.name)),
  );
  const indexes = new Set(
    fresh.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((r) => String(r.name)),
  );
  assert.ok(tables.has("rate_limits"), "应包含 rate_limits 限流表");
  assert.ok(tables.has("schema_migrations"), "应包含 schema_migrations 追踪表");
  assert.ok(indexes.has("users_email_lower_idx"), "应包含大小写无关邮箱唯一索引");
  assert.ok(indexes.has("notifications_user_unread_idx"), "应包含通知未读复合索引");
  assert.ok(indexes.has("pdf_jobs_expires_idx"), "应包含 PDF 过期清理索引");
  assert.ok(indexes.has("files_workspace_trashed_updated_idx"), "应包含空间文件列表复合索引");

  const secondRun = runIdempotentMigrations({
    drizzleDir,
    queryJson: (sql) => fresh.prepare(sql).all(),
    executeSql: (sql) => fresh.exec(sql),
    executeFile: () => {
      throw new Error("第二次运行不应重复执行任何迁移文件");
    },
    log: () => {},
  });
  assert.equal(secondRun.applied.length, 0);
  assert.equal(secondRun.skipped, files.length);
  fresh.close();

  // 场景 2：旧库已手工跑过 0000..0022（无 schema_migrations 表），自动基线登记前 23 份并仅执行 0023
  const legacy = new DatabaseSync(":memory:");
  for (const file of files.slice(0, -1)) {
    execSqlFile(legacy, join(drizzleDir, file));
  }
  const upgradeRun = runIdempotentMigrations({
    drizzleDir,
    queryJson: (sql) => legacy.prepare(sql).all(),
    executeSql: (sql) => legacy.exec(sql),
    executeFile: (absPath) => execSqlFile(legacy, absPath),
    log: () => {},
  });
  assert.equal(upgradeRun.baselined.length, files.length - 1);
  assert.deepEqual(upgradeRun.applied, ["0023_security_indexes_and_rate_limits.sql"]);
  legacy.close();
});

await check("部署配置生成保留 Worker 名称、Durable Objects、迁移标签与 Browser 绑定", () => {
  const r2Config = buildDeployConfig({
    workerName: "docs",
    d1Name: "yunhe-docs-db",
    d1Id: "a9067e9a-0992-43b2-ba83-f6d8fd387280",
    storage: { type: "r2", bucket: "yunhe-docs-files" },
  });
  assert.equal(r2Config.name, "docs");
  assert.deepEqual(r2Config.r2_buckets, [{ binding: "BUCKET", bucket_name: "yunhe-docs-files" }]);
  assert.deepEqual(r2Config.browser, { binding: "BROWSER" });
  assert.deepEqual(r2Config.durable_objects, {
    bindings: [
      { name: "REALTIME", class_name: "RealtimeHub" },
      { name: "PDF_QUEUE", class_name: "PdfQueue" },
    ],
  });
  assert.equal(r2Config.migrations?.length, 2);

  const kvConfig = buildDeployConfig({
    workerName: "docs",
    d1Name: "yunhe-docs-db",
    d1Id: "a9067e9a-0992-43b2-ba83-f6d8fd387280",
    storage: { type: "kv", id: "0123456789abcdef0123456789abcdef" },
  });
  assert.deepEqual(kvConfig.kv_namespaces, [{ binding: "KV", id: "0123456789abcdef0123456789abcdef" }]);
  assert.ok(!("r2_buckets" in kvConfig));
  assert.deepEqual(kvConfig.browser, { binding: "BROWSER" });
});

await check("README 本地初始化迁移说明已覆盖幂等迁移与最新架构", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(readme.includes("db:migrate:local"), "README 应提供 db:migrate:local 一键迁移命令");
  assert.ok(readme.includes("schema_migrations"), "README 应说明 schema_migrations 幂等追踪机制");
});

console.log("\n数据库迁移与部署配置一致性测试全部通过：" + passed + " 组");
