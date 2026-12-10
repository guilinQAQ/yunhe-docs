import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// 一键部署到 Cloudflare Workers（D1 + R2），部署后得到固定的 https://<worker>.<子域>.workers.dev 地址。
// 前置条件：已在本机执行过 wrangler login（或用 CLOUDFLARE_API_TOKEN 环境变量）。用法：node scripts/deploy-cloudflare.mjs
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const configPath = join(root, ".cloudflare-deploy.jsonc");
const workerName = process.env.YUNHE_WORKER_NAME || "yunhe-docs";
const d1Name = process.env.YUNHE_D1_NAME || "yunhe-docs-db";
const bucketName = process.env.YUNHE_R2_NAME || "yunhe-docs-files";
const kvName = process.env.YUNHE_KV_NAME || "YUNHE_FILES";
const storageMode = process.env.YUNHE_STORAGE || "auto"; // auto / r2 / kv
// 首次部署需要跑全部迁移；之后重新部署请设置 YUNHE_SKIP_MIGRATIONS=1，避免重复建表报错。
const skipMigrations = process.env.YUNHE_SKIP_MIGRATIONS === "1";
// 断点续跑：例如 0003 表示从 0003 开始（之前的迁移已成功应用）。
const migrationStart = process.env.YUNHE_MIGRATION_START || "";

const sleep = (ms) => spawnSync(process.execPath, ["-e", "setTimeout(()=>{}, " + ms + ")"]);

const runOnce = (args) => {
  console.log("\n$ wrangler " + args.join(" "));
  const result = spawnSync(process.execPath, [wrangler, ...args], { cwd: root, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || "wrangler 执行失败").trim());
  return result.stdout || "";
};

const run = (args, attempts = 4) => {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try { return runOnce(args); }
    catch (error) {
      const message = String(error?.message || error);
      if (!/fetch failed|connectivity|ECONNRESET|ETIMEDOUT|network/i.test(message) || attempt === attempts) throw error;
      console.log("网络请求失败，3 秒后重试（" + attempt + "/" + attempts + "）…");
      sleep(3000);
    }
  }
};

function runWithRetry(args) {
  return run(args);
}

function ensureAuth() {
  try {
    const who = run(["whoami", "--json"]);
    const start = who.indexOf("{"), end = who.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("whoami 输出无法解析");
    const data = JSON.parse(who.slice(start, end + 1));
    if (!data.loggedIn) throw new Error("not logged in");
    console.log("Cloudflare 账号：", data.email || data.account?.name || "已登录");
    return data;
  } catch (error) {
    console.error("还没有登录 Cloudflare。请先在本机运行：");
    console.error("  npx wrangler login");
    console.error("登录完成（浏览器里授权）后，再执行本脚本。");
    process.exit(1);
  }
}

function databaseId() {
  const output = run(["d1", "list", "--json"]);
  const data = JSON.parse(output.slice(output.indexOf("[")));
  const existing = data.find((item) => item.name === d1Name);
  if (existing) return existing.uuid;
  console.log("创建 D1 数据库 " + d1Name + " …");
  const created = run(["d1", "create", d1Name]);
  const match = created.match(/"database_id"\s*:\s*"([0-9a-f-]{36})"/i);
  if (!match) {
    console.error(created);
    throw new Error("没有从 d1 create 的输出里解析到 database_id");
  }
  return match[1];
}

function bucket() {
  try {
    const buckets = run(["r2", "bucket", "list"]);
    if (buckets.includes(bucketName)) return bucketName;
  } catch {}
  console.log("创建 R2 存储桶 " + bucketName + " …");
  run(["r2", "bucket", "create", bucketName]);
  return bucketName;
}

function kvNamespace() {
  try {
    const listed = run(["kv", "namespace", "list"]);
    const data = JSON.parse(listed.slice(listed.indexOf("[")));
    const existing = data.find((item) => item.title === kvName);
    if (existing) return existing.id;
  } catch {}
  console.log("创建 KV 命名空间 " + kvName + " …");
  const created = run(["kv", "namespace", "create", kvName]);
  const match = created.match(/"id"\s*:\s*"([0-9a-f]{32})"/i) || created.match(/id\s*=\s*"([0-9a-f]{32})"/i);
  if (!match) {
    console.error(created);
    throw new Error("没有从 kv namespace create 的输出里解析到 id");
  }
  return match[1];
}

function chooseStorage() {
  if (storageMode === "kv") return { type: "kv", id: kvNamespace() };
  if (storageMode === "r2") return { type: "r2", bucket: bucket() };
  try {
    return { type: "r2", bucket: bucket() };
  } catch (error) {
    console.log("R2 不可用（通常是未开通 / 未绑卡），自动改用 Cloudflare KV 对象存储。");
    return { type: "kv", id: kvNamespace() };
  }
}

function writeConfig(d1Id, storage) {
  const config = {
    name: workerName,
    main: "dist/server/index.js",
    compatibility_date: "2026-05-15",
    compatibility_flags: ["nodejs_compat"],
    no_bundle: true,
    rules: [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }],
    assets: { directory: "dist/client" },
    d1_databases: [{ binding: "DB", database_name: d1Name, database_id: d1Id }],
    ...(storage.type === "r2"
      ? { r2_buckets: [{ binding: "BUCKET", bucket_name: storage.bucket }] }
      : { kv_namespaces: [{ binding: "KV", id: storage.id }] }),
    observability: { enabled: true },
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  console.log("部署配置写入 " + configPath + "（存储：" + (storage.type === "r2" ? "R2" : "KV") + "）");
}

function migrate(d1Id) {
  const files = ["0000_heavy_sebastian_shaw.sql","0001_boring_mentallo.sql","0002_shallow_the_hunter.sql","0003_plain_slapstick.sql","0004_same_chronomancer.sql","0005_broad_micromacro.sql","0006_brief_warhawk.sql","0007_illegal_lilandra.sql","0008_cuddly_doctor_faustus.sql","0009_sheets.sql","0010_comment_anchor.sql","0011_presence_selection.sql","0012_sheet_styles.sql","0013_sheet_merges.sql","0014_version_labels.sql","0015_share_links.sql","0016_share_password.sql","0017_sheet_number_format.sql"];
  for (const file of files) {
    if (migrationStart && file.slice(0, 4) < migrationStart) continue;
    console.log("应用远程迁移 " + file);
    runWithRetry(["d1", "execute", d1Name, "--remote", "--config", configPath, "--file", join("drizzle", file), "--yes"]);
  }
}

ensureAuth();
if (!existsSync(join(root, "dist", "server", "index.js"))) {
  console.error("缺少构建产物，请先运行：node scripts/run-framework.mjs build");
  process.exit(1);
}
const d1Id = databaseId();
const storage = chooseStorage();
writeConfig(d1Id, storage);
if (skipMigrations) console.log("已设置 YUNHE_SKIP_MIGRATIONS=1，跳过数据库迁移。");
else migrate(d1Id);
console.log("\n开始部署 Worker …");
const deployed = runWithRetry(["deploy", "--config", configPath]);
console.log(deployed);
const urlMatch = deployed.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i);
console.log("\n部署完成，固定地址：" + (urlMatch ? urlMatch[0] : "请在 Cloudflare 控制台查看 workers.dev 地址"));
console.log("以后改了代码重新部署：先 build，再运行本脚本，并设置 YUNHE_SKIP_MIGRATIONS=1 跳过已有迁移。");
