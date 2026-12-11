import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listMigrationFiles } from "./deploy-cloudflare.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const sitesEnv = "./scripts/sites-env.mjs";
const config = join(root, "dist", "server", "wrangler.json");
function readFlag(name) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name && args[i + 1]) return args[i + 1];
    if (args[i].startsWith(name + "=")) return args[i].slice(name.length + 1);
  }
  return "";
}

const persistTo = readFlag("--persist-to") || process.env.YUNHE_PERSIST_TO || ".wrangler/state";
const migrationStart = readFlag("--from") || process.env.YUNHE_MIGRATION_START || "";

if (!existsSync(config)) {
  console.error("未找到 dist/server/wrangler.json，请先运行 npm run build。");
  process.exit(1);
}

const files = listMigrationFiles(join(root, "drizzle"));
for (const file of files) {
  if (migrationStart && file.slice(0, 4) < migrationStart) continue;
  console.log("应用本地迁移 " + file + " …");
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      sitesEnv,
      wrangler,
      "d1",
      "execute",
      "DB",
      "--local",
      "--config",
      config,
      "--persist-to",
      persistTo,
      "--file",
      join("drizzle", file),
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("本地 D1 数据库迁移已全部完成（共 " + files.length + " 个迁移文件）。");
