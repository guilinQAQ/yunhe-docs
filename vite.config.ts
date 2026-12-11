import { readFileSync } from "node:fs";
import vinext from "vinext";
import { defineConfig } from "vite";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";
import { sites } from "./scripts/vite/sites-vite-plugin";
import { connectorPreview } from "./scripts/vite/connector-preview-plugin.mjs";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

type HostingConfig = { d1?: string; r2?: string };

// .openai/ 是托管工具生成的本地脚手架，默认被 .gitignore 忽略，干净克隆里并不存在。
// 读不到时回退到部署配置里实际使用的绑定名，保证全新克隆也能 build。
function readHostingConfig(): HostingConfig {
  try {
    return JSON.parse(readFileSync(new URL("./.openai/hosting.json", import.meta.url), "utf8")) as HostingConfig;
  } catch {
    return { d1: "DB", r2: "BUCKET" };
  }
}

const { d1, r2 } = readHostingConfig();

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
  durable_objects: {
    bindings: [{ name: "REALTIME", class_name: "RealtimeHub" }, { name: "PDF_QUEUE", class_name: "PdfQueue" }],
  },
  migrations: [{ tag: "realtime-v1", new_sqlite_classes: ["RealtimeHub"] }, { tag: "pdf-queue-v1", new_sqlite_classes: ["PdfQueue"] }],
};

export default defineConfig(async ({ command }) => {
  configureToolEnvironment(process.cwd());

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      strictPort: true,
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : {}),
      // 演示用：允许通过 cloudflared 快速隧道（*.trycloudflare.com）访问开发服务器。
      ...(!managedLinux ? { allowedHosts: [".trycloudflare.com"] } : {}),
      watch: {
        ...(isCodexSeatbeltSandbox
          ? { useFsEvents: false, usePolling: true }
          : {}),
        // 编辑器的原子写入会短暂生成 *.tmpdir 临时目录，Windows 文件监听会以 EBUSY 崩溃。
        ignored: ["**/*.tmpdir/**", "**/*.tmp"],
      },
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      connectorPreview(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          ...localBindingConfig,
          ...(command === "serve"
            ? {
                services: [
                  {
                    binding: "CONNECTORS",
                    service: "sites-connector-preview",
                    entrypoint: "ConnectorPreview",
                  },
                ],
              }
            : {}),
        },
        ...(command === "serve"
          ? {
              auxiliaryWorkers: [
                {
                  config: {
                    name: "sites-connector-preview",
                    main: "./scripts/connector-preview/worker.mjs",
                    compatibility_date: "2026-05-15",
                  },
                },
              ],
            }
          : {}),
      }),
    ],
  };
});
