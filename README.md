# 云合文档 · 团队协作空间

一个中文文件管理、在线协作文档与在线表格应用。前端基于 React 19 / Vinext (Vite + Cloudflare Workers)，在线文档基于 Tiptap / Yjs，在线表格支持公式求值、多工作表、条件格式、数据验证、图表与数据透视；元数据、协作更新与限流计数存于 Cloudflare D1，附件与图片存于 Cloudflare R2（支持 KV 回退），实时变更广播与 PDF 任务互斥锁由 Durable Objects（`RealtimeHub` / `PdfQueue`）承担。

线上地址：https://docs.yunhe.workers.dev （同时支持本地开发与局域网部署）。

## 桌面版（Windows / macOS / Linux）

可以用 Electron 把云合文档作为独立桌面软件运行，数据保存在本机，无需浏览器或常驻开发服务器。Windows 安装包输出到 `release/YunheDocs-Setup-0.3.0-x64.exe`；macOS（Apple Silicon / Intel）与 Linux 的打包配置和 GitHub Actions 工作流见 [DESKTOP.md](DESKTOP.md)。

```sh
npm ci
npm run desktop          # 构建并启动桌面版
npm run desktop:build    # 构建当前系统的安装包
```

桌面版的架构、本机数据位置、逐平台构建命令与签名/排障说明见 [DESKTOP.md](DESKTOP.md)。

## 手机端（iOS / Android）

手机端使用 Capacitor 9 原生工程封装同一套云合文档 Web 应用，自带离线可用的服务器选择首页，可连接官方在线版、自部署 Cloudflare Worker，或通过桌面版「文件 → 开启手机访问（局域网）」连接同一 Wi-Fi 下的电脑。网页端同时提供 PWA manifest 与手机主屏幕图标，可在手机浏览器中「添加到主屏幕」。

```sh
npm ci
npm run mobile:sync:android   # 同步到 Android 工程
npm run mobile:sync:ios       # 在 macOS 上同步 iOS Swift Package 依赖
```

原生工程位于 `android/` 与 `ios/`，Android 调试 APK、Xcode 工程及 CI 构建说明见 [MOBILE.md](MOBILE.md)。

## 核心功能

- **云合账号与安全体系**：邮箱 + 密码注册/登录（PBKDF2-SHA256 10 万次迭代加盐哈希，兼容本地旧 15 万哈希），会话仅在 D1 存 SHA-256 摘要，浏览器使用 `HttpOnly` + `SameSite=Lax`（HTTPS 自动带 `Secure`）Cookie；登录/注册/改密/分享密码接口内置 D1 速率限制，修改密码立即轮换会话并吊销其他设备登录态；全站响应统一附带 CSP、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`（公开分享页为 `no-referrer`）与 HTTPS HSTS。
- **文件空间与预览**：支持拖拽整批上传、进度提示、下载（附件模式 + 200 MB 空间配额）、文件夹管理、星标、回收站恢复与永久删除；支持站内鉴权预览图片 / PDF / Markdown / 文本 / CSV / JSON / 日志 / 代码文件。
- **团队协作与权限控制**：空间级 `owner` / `editor` / `viewer` 角色隔离、邀请链接、单文档级编辑授权（仅对文件生效，移除成员或降级角色时自动撤销并断开活跃 WebSocket）；支持评论回复、已解决状态、@ 提及通知中心（`/notifications`）、正文引用锚点与远程协作光标。
- **在线协作文档**：内置 6 套模板（空白文档、会议纪要、项目计划、周报、OKR、项目复盘）；支持中文字体/字号/行距/文字颜色/高亮、加粗斜体等富文本样式、任务清单、行内代码、代码块、分割线与文档内表格、魔数校验正文插图（PNG / JPEG / WebP / GIF / AVIF，单张 ≤ 8 MB、单文档 ≤ 200 张）、查找替换（`Ctrl/⌘+F`）、链接编辑（`Ctrl/⌘+K`）、历史版本快照（手动保存 + 每 4 分钟自动留档 + 命名与并排差异对比）；支持 Word（`.docx`）、Markdown（`.md` / `.markdown`）与纯文本（`.txt`）导入，以及 HTML / Word / Markdown / TXT / PDF 导出（含任务清单、字体和安全链接；桌面版由 Electron 本机引擎直接生成 PDF）。
- **在线表格**：支持多工作表 Tabs、公式求值（`=SUM / AVERAGE / MAX / MIN / COUNT`，带图级别求值缓存与节点预算）、单元格样式/边框/数字格式、合并单元格、冻结首行、筛选与排序、条件格式、数据验证、柱状/折线/饼图、数据透视汇总、区域 TSV 复制粘贴、`.xlsx` / `.csv` 按需导入导出（无漏洞 `read-excel-file` / `write-excel-file` + 纯 JS CSV 导出），以及服务端 PDF 导出与浏览器打印回退。
- **公开只读分享**：仅空间管理员/编辑者可创建 7 天 / 30 天 / 自定义 1–90 天 / 永久只读链接，可选 ≥ 6 位访问密码；正文图片通过分享 token 直接渲染，撤销或删除文档后立即失效。
- **实时通知与服务端 PDF**：`RealtimeHub` Durable Object 校验会话和文件权限并广播变更（按连接限速、只读成员禁发、权限变更立即踢线），断线与后台标签页自动降频/暂停并回退轮询；服务端 PDF 采用异步任务表 + `PdfQueue` 并发互斥锁 + Cloudflare Browser Rendering（禁用 JS 与外网子资源请求防 SSRF）+ R2 暂存，24 小时过期自动清理。

## 本地开发与部署

环境要求：Node.js `>= 22.18.0`（仓库内置 `.nvmrc` 推荐 `24`）。可选环境变量见 `.env.example`，Cloudflare 部署配置结构见 `wrangler.example.jsonc`（真实环境 `.cloudflare-deploy.jsonc` 由部署脚本在本地生成，已加入 `.gitignore` 不会提交入库）。

### 首次初始化与本地启动

```sh
npm ci
npm run build
npm run db:migrate:local
npm run dev
```

- `npm run db:migrate:local`（`scripts/migrate-local.mjs`）基于 `schema_migrations` 表**幂等执行** `drizzle/0000_*.sql` 至最新迁移（含 `0023_security_indexes_and_rate_limits.sql`）：对旧库会自动基线登记已存在的历史迁移，重复执行零副作用。
- 本地开发服务默认运行在 `http://127.0.0.1:5173`，登录页为 `/login`。本机便捷入口：双击 `启动云合.cmd`（仅本机）、`启动云合-局域网.cmd`（同局域网演示）或 `启动云合-公网.cmd`（基于生产构建 + Cloudflare Quick Tunnel 临时演示，演示结束关闭窗口即断开）。
- 若本机 Miniflare 元数据异常，关闭服务后运行 `修复本地数据库.cmd` 即可重建元数据而不影响业务 SQLite。

### 部署到 Cloudflare Workers

```sh
npx wrangler login
npm run build
node scripts/deploy-cloudflare.mjs
```

部署脚本会自动识别/创建 D1 与 R2（无 R2 时自动回退 KV），生成本地 `.cloudflare-deploy.jsonc`，通过 `schema_migrations` 幂等应用未执行的远程 D1 迁移，并执行 `wrangler deploy`。

## 质量保障与测试

```sh
# 静态类型检查与代码规范
node ./node_modules/typescript/bin/tsc --noEmit --incremental false
npm run lint

# 生产依赖漏洞扫描
npm audit --omit=dev

# 全部离线单元测试（无需启动服务）
npm test

# 生产构建
npm run build
```

本地生产 Worker 集成测试（需先构建并启动本地 Worker，所有测试均通过真实 `/api/auth/register` 会话 Cookie 鉴权，不再依赖伪造身份头）：

```sh
node tests/api-smoke.mjs http://127.0.0.1:8787
node tests/auth-api.mjs http://127.0.0.1:8787
node tests/document-collaboration.mjs http://127.0.0.1:8787
node tests/document-versions-api.mjs http://127.0.0.1:8787
node tests/document-import-api.mjs http://127.0.0.1:8787
node tests/document-images-api.mjs http://127.0.0.1:8787
node tests/file-permissions-api.mjs http://127.0.0.1:8787
node tests/comments-api.mjs http://127.0.0.1:8787
node tests/notifications-api.mjs http://127.0.0.1:8787
node tests/anchors-presence-api.mjs http://127.0.0.1:8787
node tests/share-links-api.mjs http://127.0.0.1:8787
node tests/share-password-api.mjs http://127.0.0.1:8787
node tests/search-templates-api.mjs http://127.0.0.1:8787
node tests/sheets-api.mjs http://127.0.0.1:8787
node tests/sheet-formats-api.mjs http://127.0.0.1:8787
node tests/sheet-import-api.mjs http://127.0.0.1:8787
node tests/sheet-advanced-api.mjs http://127.0.0.1:8787
```

CI 流水线（`.github/workflows/ci.yml`）会在每次推送与 PR 时自动执行 `tsc`、`eslint`、`npm audit --omit=dev --audit-level=high`、`npm test`、生产构建以及本地 D1 迁移 + 本地 Worker 核心 API 集成测试。
