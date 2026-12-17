import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builderCli = path.join(root, "node_modules", "electron-builder", "cli.js");
const args = process.argv.slice(2);
let stagingDir = null;
const outputDir = path.join(root, "release");
const mobileDir = path.join(outputDir, "mobile");
const preservedMobileDir = path.join(root, ".mobile-release-preserve");

// The NSIS uninstaller stub used by electron-builder cannot execute from a
// Unicode path on some Windows installations. Build in an ASCII staging folder
// and copy the final artifacts back to the repository's release/ directory.
if (process.platform === "win32" && /[^\x00-\x7f]/.test(root)) {
  const publicDir = process.env.PUBLIC || "C:\\Users\\Public";
  let candidate = path.join(publicDir, "YunheDocsBuild");
  if (/[^\x00-\x7f]/.test(candidate)) {
    candidate = path.join(path.parse(root).root, "YunheDocsBuild");
  }
  stagingDir = candidate;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  args.push(`--config.directories.output=${stagingDir.replaceAll("\\", "/")}`);
  console.log(`Windows Unicode project path detected; packaging in ${stagingDir}`);
}

// Desktop packaging owns release/ but must not delete Android APKs produced by
// the mobile pipeline. Move that directory aside and restore it after building.
let preservedMobile = false;
if (fs.existsSync(mobileDir)) {
  fs.rmSync(preservedMobileDir, { recursive: true, force: true });
  fs.renameSync(mobileDir, preservedMobileDir);
  preservedMobile = true;
}

let exitCode = 0;
try {
  const result = spawnSync(process.execPath, [builderCli, ...args], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0 || result.signal) {
    exitCode = result.status ?? 1;
  } else if (stagingDir) {
    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.cpSync(stagingDir, outputDir, { recursive: true });
    fs.rmSync(stagingDir, { recursive: true, force: true });
    console.log(`桌面版产物已复制到 ${outputDir}`);
    // On these Windows hosts NSIS installers launched straight from a Unicode
    // directory can exit with code 2, while the identical file runs when opened
    // from an ASCII path. Keep a runnable copy next to the staging directory.
    for (const name of fs.readdirSync(outputDir).filter((file) => /^YunheDocs-Setup-.*\.exe$/i.test(file))) {
      const portableCopy = path.join(path.dirname(stagingDir), name);
      fs.copyFileSync(path.join(outputDir, name), portableCopy);
      console.log(`可直接运行的安装程序副本：${portableCopy}`);
    }
  }
} finally {
  if (preservedMobile) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.rmSync(mobileDir, { recursive: true, force: true });
    fs.renameSync(preservedMobileDir, mobileDir);
    console.log(`已保留移动端产物：${mobileDir}`);
  }
}
if (exitCode !== 0) process.exit(exitCode);
