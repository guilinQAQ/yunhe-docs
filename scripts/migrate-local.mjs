import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseWranglerJsonRows, runIdempotentMigrations } from "./d1-migrations.mjs";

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

function runWrangler(extraArgs, capture = false) {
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
      ...extraArgs,
    ],
    { cwd: root, stdio: capture ? "pipe" : "inherit", encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture) console.error((result.stderr || result.stdout || "").trim());
    process.exit(result.status ?? 1);
  }
  return result.stdout || "";
}

runIdempotentMigrations({
  drizzleDir: join(root, "drizzle"),
  migrationStart,
  queryJson: (sql) => parseWranglerJsonRows(runWrangler(["--command", sql, "--json"], true)),
  executeSql: (sql) => {
    runWrangler(["--command", sql, "--json"], true);
  },
  executeFile: (_absPath, fileName) => {
    runWrangler(["--file", join("drizzle", fileName)], false);
  },
});
