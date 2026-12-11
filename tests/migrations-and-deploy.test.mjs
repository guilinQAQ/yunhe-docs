import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "../db/schema.ts";
import { buildDeployConfig, listMigrationFiles } from "../scripts/deploy-cloudflare.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
async function check(name, run) {
  await run();
  console.log("PASS " + (++passed) + ": " + name);
}

await check("自动按序识别 drizzle 目录下全部 SQL 迁移文件（含 0018–0022）", () => {
  const files = listMigrationFiles(join(root, "drizzle"));
  assert.ok(files.length >= 23, "迁移文件数量应不少于 23 个");
  assert.equal(files[0], "0000_heavy_sebastian_shaw.sql");
  assert.ok(files.includes("0018_sheet_pages.sql"));
  assert.ok(files.includes("0021_pdf_jobs.sql"));
  assert.equal(files[files.length - 1], "0022_sheet_pivot.sql");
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
  assert.ok(Object.keys(schema).length >= 20, "schema 导出数量应覆盖全部 20 张表");
  for (const tableName of sqlTables) {
    assert.ok(definedTables.has(tableName), `db/schema.ts 缺少表定义: ${tableName}`);
  }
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

await check("README 本地初始化迁移说明已覆盖完整迁移命令而不再停留在 0005", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(
    readme.includes("migrate-local.mjs") || readme.includes("db:migrate:local") || readme.includes("0022_sheet_pivot.sql"),
    "README 应提供覆盖全部迁移的一键迁移命令",
  );
});

console.log("\n数据库迁移与部署配置一致性测试全部通过：" + passed + " 组");
