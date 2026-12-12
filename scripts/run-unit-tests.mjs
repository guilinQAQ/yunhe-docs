import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const testDir = join(root, "tests");
const files = readdirSync(testDir)
  .filter((name) => name.endsWith(".test.mjs"))
  .sort((a, b) => a.localeCompare(b));

for (const file of files) {
  console.log("=== " + file + " ===");
  const result = spawnSync(process.execPath, ["--import", "./tests/_ts-loader.mjs", join(testDir, file)], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("\n全部 " + files.length + " 个离线单元测试套件均已通过。");
