import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readExecutionProfile } from "./execution-profile.mjs";

const [command, ...args] = process.argv.slice(2);
if (!["dev", "build"].includes(command)) throw new Error("Expected dev or build.");
const managedLinux = readExecutionProfile() === "managed-linux";

if (managedLinux && command === "build") {
  const result = spawnSync("bash", [
    fileURLToPath(new URL("./build-verified.sh", import.meta.url)), ...args,
  ], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

// Import in this process so the preview owner retains its PID and signals.
// Windows 非正常关闭窗口或进程终止后，遗留的 .vinext/dev/lock.json 在 PID 被系统复用时会误报已运行；
// 改由 Vite server.strictPort 的真实端口占用检查保证单实例。
if (!managedLinux && command === "dev") {
  process.env.VINEXT_NO_DEV_LOCK ??= "1";
}
const cli = new URL(managedLinux
  ? "../node_modules/vite/bin/vite.js"
  : "../node_modules/vinext/dist/cli.js", import.meta.url);
const hasPortArg = args.some((arg) => arg === "--port" || arg.startsWith("--port="));
process.argv = [process.execPath, fileURLToPath(cli), command,
  ...(!managedLinux && command === "dev" && !hasPortArg ? ["--port", "5173"] : []), ...args];
await import(cli.href);
