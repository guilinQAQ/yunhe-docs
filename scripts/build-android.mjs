import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const isWindows = process.platform === "win32";
const gradleTask = process.argv.includes("--release") ? "assembleRelease" : "assembleDebug";
const apkName = gradleTask === "assembleDebug" ? "app-debug.apk" : "app-release-unsigned.apk";
const apkFolder = gradleTask === "assembleDebug" ? "debug" : "release";
const asciiRoot = /^[\x00-\x7F]+$/.test(root);
let staging = isWindows && !asciiRoot ? path.join(process.env.PUBLIC || "C:\\Users\\Public", "YunheDocsAndroidBuild") : null;

let projectDir = path.join(root, "android");
let cleanStaging = false;

if (staging) {
  const safeStaging = path.resolve(staging);
  if (!/^[\x00-\x7F]+$/.test(safeStaging)) throw new Error("Android staging path must be ASCII: " + safeStaging);
  // Only our dedicated staging folder is ever removed. It is recreated from
  // the synced android/ source before each build.
  const stageRoot = path.resolve(staging);
  fs.rmSync(stageRoot, { recursive: true, force: true });
  fs.mkdirSync(stageRoot, { recursive: true });
  fs.cpSync(path.join(root, "android"), path.join(stageRoot, "android"), {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source);
      return name !== "build" && name !== ".gradle" && name !== "local.properties";
    },
  });
  fs.symlinkSync(path.join(root, "node_modules"), path.join(stageRoot, "node_modules"), "junction");
  projectDir = path.join(stageRoot, "android");
  cleanStaging = true;
  console.log(`项目路径含非 ASCII 字符，正在 ${stageRoot} 中构建 Android 应用…`);
}

const gradle = path.join(projectDir, isWindows ? "gradlew.bat" : "gradlew");
const result = spawnSync(gradle, [gradleTask, "--no-daemon", ...process.argv.slice(2).filter((arg) => arg !== "--release")], {
  cwd: projectDir,
  env: process.env,
  shell: isWindows,
  stdio: "inherit",
});

try {
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`Android 构建失败，Gradle 退出码：${result.status ?? result.signal}`);
    process.exitCode = result.status || 1;
  } else {
    const apk = path.join(projectDir, "app", "build", "outputs", "apk", apkFolder, apkName);
    const outputDir = path.join(root, "release", "mobile");
    const output = path.join(outputDir, `YunheDocs-Android-${packageJson.version}-${gradleTask === "assembleDebug" ? "debug" : "release-unsigned"}.apk`);
    fs.mkdirSync(outputDir, { recursive: true });
    fs.copyFileSync(apk, output);
    console.log(`Android 安装包已输出到 ${output}`);
  }
} finally {
  if (cleanStaging) {
    try {
      // Remove the directory junction itself first; never recurse into the
      // repository's real node_modules through the link.
      fs.unlinkSync(path.join(path.resolve(staging), "node_modules"));
      fs.rmSync(path.resolve(staging), { recursive: true, force: true });
      console.log(`已清理 Android 构建暂存目录 ${path.resolve(staging)}`);
    } catch (error) {
      console.warn(`清理 Android 构建暂存目录失败：${error.message}`);
    }
  }
}
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
