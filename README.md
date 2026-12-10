# 云合文档 · 团队协作空间

一个中文文件管理与在线协作文档应用。界面使用 React / Vinext，文档使用 Tiptap / Yjs，元数据与协作更新存储于 Cloudflare D1，上传文件存储于 R2 或 Cloudflare KV。已部署到 Cloudflare Workers：https://docs.yunhe.workers.dev （同时保留本地版本）。

## 功能

- 本地账号：邮箱 + 密码注册/登录（PBKDF2 加盐哈希，会话存 HttpOnly cookie），每个账号有自己的空间；支持同一局域网多台设备访问。
- 文件上传（支持拖拽整批上传与进度提示）、下载、文件夹、搜索、类型筛选、重命名、星标。
- 文件在线预览：点击图片 / PDF / Markdown / TXT / CSV / JSON / 日志 / 代码等普通文件，可在站内预览并直接下载；其他类型提示下载。预览内容通过鉴权接口读取，关闭即释放临时链接。
- 回收站与恢复，管理员可永久删除。
- 团队共享空间，管理员 / 编辑者 / 只读成员权限。
- 文档级编辑授权：在文档“分享”面板里，管理员可以把某位查看者单独设为可编辑这一篇文档；收回后立即恢复只读，授权只对当前文档生效。
- 成员邀请链接、文件评论与操作记录。评论支持回复与解决：主评论下直接回复，编辑者/管理员可标记“已解决”（默认收起，可筛选显示）或重新打开，只读成员只能查看。
- 评论 @ 提及与通知中心：评论输入框可用“＠提及”选择空间成员；被 @ 的成员和收到回复的作者会在顶部铃铛收到未读通知，点通知直接跳到对应文档并展开评论；支持全部已读，铃铛底部可进入 `/notifications` 通知详情页。
- 评论引用锚点：在正文选中文字后点“引用选中文字”，评论会保存这段引用；点评论里的引用块会重新选中原文并滚动定位，文字被改过时给出提示。
- 远程光标：协作者的光标位置和选区随 presence 上报（约 2–5 秒刷新），页面在正文上显示带成员名字的彩色光标线；光标本身仍为轮询，正文/表格变更已通过 WebSocket 通知。
- 文档内表格与文字样式：工具栏可插入 3×3 表格（加行/加列、删除行列、合并/拆分、切换表头、删表），选中文字可设置字号、行距（1.0/1.3/1.5/1.8/2.0）、文字颜色、高亮颜色、左/中/右对齐；底部状态栏显示字数与段落数，导出 HTML / Word / Markdown 均保留表格与样式。
- 版本命名与对比：历史版本可命名；对比模式可选任意两个版本或“当前版本”，并排显示行级/词级差异（新增绿色、删除红色）与统计，恢复前仍自动备份。
- 评论管理：可以编辑或删除自己的评论（回复也可以），删除主评论会连同回复一起清理；仅作者可编辑，空间所有者可删除他人评论。
- 公开只读链接：分享面板可创建 7 天 / 30 天 / 自定义 1–90 天 / 永久的公开链接，可设置访问密码；拿到链接无需登录即可查看只读渲染页，正文图片也通过分享 token 直接显示，密码正确后写入仅对该链接路径生效的 HttpOnly Cookie；可随时撤销，撤销或删除文档后立即失效。
- 在线表格：首页“新建表格”创建 12×30 网格，支持**多工作表 tabs**（新建/切换/双击或按钮重命名/删除，每页独立单元格与合并区域，至少保留一页），支持条件格式（大于/小于/介于/包含等，自动着色）、数据验证（数字范围/文本长度/下拉列表，服务端拒绝非法值）、图表（柱状/折线/饼图，保存到工作表）、数据透视（按列分组求和/计数/平均，可复制结果）、单元格编辑（Ctrl+Z / Ctrl+Shift+Z 撤销重做）、顶部公式栏直接编辑当前单元格、选区计数/求和/平均、Ctrl+F 查找定位、加行加列、改名、加粗/斜体/文字颜色/填充颜色/对齐、数字格式（常规/数字/百分比/货币）、单元格边框、按选中列筛选、区域复制/粘贴与 Delete 清空、合并与取消合并单元格、冻结首行、按选区第一列升序/降序、Excel / CSV 导入导出（导入整体覆盖、支持 4–26 列 × 5–200 行），=SUM / AVERAGE / MAX / MIN / COUNT 公式，以及打印/另存为 PDF；每 1.5 秒轮询合并（按单元格 updatedAt，不覆盖正在编辑的单元格），查看者只读，文件走同一套分享/回收站权限。
- 全文搜索与模板库：首页搜索框回车进入全文搜索，检索文档最近版本正文与表格单元格；新建文档支持空白/会议纪要/项目计划/周报/OKR/项目复盘 6 种模板。
- 导出：网页 HTML、Word（保留表格、颜色、字号、对齐）、Markdown（.md，保留标题/列表/引用/代码/表格）、纯文本与打印。
- 实时协作：文档/表格通过 Durable Object 广播“有变更”通知，其他页面收到后立即拉取；WebSocket 连接会校验当前登录会话和文件所属空间，断开时保留原有轮询，不影响保存。
- PDF 导出：服务端 Browser Rendering + 7s/14s 退避重试；免费额度并发受限时自动重试并提示，表格失败会回退浏览器打印。
- 服务端 PDF：异步任务表 + Durable Object/Worker 后台处理 + R2 暂存 + 客户端轮询下载；失败自动退避重试，任务 24 小时过期清理；中文与图片可嵌入。
- 约每 12 秒自动同步空间数据；慢请求不会被轮询打断，连接超时可重试。
- 空白文档、会议纪要与项目计划模板，富文本编辑、标题目录、评论与近期在线成员。
- 正文约每秒拉取增量，使用 Yjs 合并并发编辑；本地草稿、合并发送、失败重试和刷新恢复。
- 查找替换（Ctrl/⌘+F）、链接编辑（正文中 Ctrl/⌘+K）、HTML/TXT 导出与浏览器打印入口。
- 历史版本：手动保存正文快照，编辑期间每 4 分钟自动留档；可预览任意版本并一键恢复，恢复前会先把当前正文备份为新版本。每个文档保留最近 40 个版本。
- Word 导入：在文件空间点“导入 Word”选择 .docx，浏览器端解析后先预览统计（标题 / 段落 / 列表 / 字数），确认即可创建一篇在线文档；保留标题层级、段落、列表、引用、表格与粗体等行内格式，图片会跳过并明确提示。
- 正文插图：编辑器工具栏点“插入图片”、直接粘贴剪贴板图片或拖入图片文件，支持 PNG / JPEG / WebP / GIF / AVIF（单张不超过 8 MB）；点击正文中的图片会弹出底部图片工具条，可调整宽度（20%–100% 滑杆）、左/中/右对齐、替换图片或删除，设置随协作同步并写入导出文件。导出 HTML 时会把图片内嵌进文件，删除文档时一并清理存储。
- 账号中心：`/account` 可查看昵称与邮箱、修改密码（校验当前密码，改完吊销其他设备会话）、一键退出其他设备；首页账号入口和窄屏侧栏都可进入。
- 阅读舒适度：正文默认 17px（缩放 85%–115%），顶部菜单、状态栏、目录与评论字号整体上调，长文阅读更省力。
- 导出 Word：`导出文档` 新增 Word（.docx）选项，保留标题层级、段落、粗体/斜体/下划线/删除线、行内代码、链接、嵌套列表、引用、代码块、分割线与图片（按宽度折算 600px 上限）；导出文件已用 python-docx 校验。

## 访问与协作

固定公网地址：https://docs.yunhe.workers.dev （Cloudflare Workers + D1 + R2，电脑/手机/任意网络可访问，不依赖本机开机）。线上图片和附件存储在 Cloudflare R2 存储桶 `yunhe-docs-files`；单张图片 8 MB、单个文件 20 MB 以内。

Word 导入依赖 `mammoth`，在浏览器里解析 .docx，文件不上传到第三方服务；转换出的 Tiptap JSON 再由服务端写入 Yjs 初始内容。

本地版使用自己的账号体系：在 `/login` 用邮箱和密码注册，每个账号第一次进入时会自动建立自己的空间。需要临时给外网访问时，双击 `启动云合-公网.cmd`：它用生产构建在 127.0.0.1:8787 启动服务，再通过 Cloudflare Quick Tunnel 生成临时的 `https://*.trycloudflare.com` 地址（无需账号，关闭窗口即失效；地址每次不同）。修改请求的同源校验会把代理转发头（`x-forwarded-host` / `host`）也算作合法来源，https 下会话 cookie 自动带 `Secure`。之前演示数据属于 `seedy@sites.test`，用这个邮箱注册一次（设置密码）即可继承原有内容。

默认启动只监听 `127.0.0.1`，只有本机能访问。想让同一 Wi-Fi 下的同学一起用，双击 `启动云合-局域网.cmd`（以 `0.0.0.0` 启动并打印局域网地址），第一次启动时在 Windows 防火墙弹窗里允许 Node.js 的专用网络访问即可；对方打开 `http://<你的局域网 IP>:5173` 就能注册自己的账号。校园网若开启设备隔离会连不通，可改用手机热点或 Tailscale。

> 局域网模式下同一个网络里的人都能打开地址并注册账号，仅适合课程演示；演示结束请关闭服务。

部署到托管平台后，登录也可以使用平台注入的身份头（代码已保留 `signin-with-chatgpt` 那套回退逻辑）；邀请链接只决定应用内的团队与角色，不能绕过站点访问限制，分享文档链接也不会自动授权。

新用户第一次登录时建立自己的空间。示例文件是真实的 Markdown 文件，示例文件夹可以正常使用和删除。系统不会创建虚假的团队成员。

文件共享以团队空间为单位；目前只支持给查看者单独开放某篇文档的编辑权限，还不能按文件限制可见范围或降低编辑者的权限。在线表格已支持多工作表、条件格式、数据验证、柱状/折线/饼图和数据透视；透视的分组/汇总配置按工作表页保存在 D1，换设备/浏览器或协作者打开同一页都能恢复。文档与表格已接入 WebSocket 变更广播，并校验登录会话，正文仍由 Yjs/HTTP 持久化，断线自动回退轮询。单文件上传上限 20 MB。上传的普通文件不会自动转换成在线文档，需要转换时用「导入 Word」把 .docx 变成在线文档。

## 本地开发

需要 Node.js 22.13 或更新版本。

本机依赖与数据库已经准备好时，直接双击项目中的 `启动云合.cmd`，保留终端窗口并打开 http://127.0.0.1:5173 ；想让同一局域网的同学一起用，双击 `启动云合-局域网.cmd`（以 `0.0.0.0` 启动并打印局域网地址）。下面的完整命令仅适用于新解压的源码与空数据库，已有数据库不要重复执行初始迁移。

如果页面能打开、但创建或保存提示“服务暂时不可用”，先关闭服务窗口，再运行 `修复本地数据库.cmd`：它会备份并移除 Miniflare 的 D1 元数据 `metadata.sqlite*`，下次启动自动重建；业务数据库 `faaf…sqlite` 不受影响。

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_heavy_sebastian_shaw.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_boring_mentallo.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_shallow_the_hunter.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_plain_slapstick.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_same_chronomancer.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0005_broad_micromacro.sql
node scripts/run-framework.mjs dev --hostname 127.0.0.1
```

仅首次初始化空数据库时执行初始迁移；后续依次执行新的迁移。开发服务默认位于 http://127.0.0.1:5173 ，登录页为 `/login`（本地邮箱 + 密码账号）；旧的 `/signin-with-chatgpt` 仅保留给本机开发模拟身份，局域网访问请使用 `/login`。

Windows 上若 npm 的命令包装器找不到 npm-cli.js，可直接用 Node 执行所安装 npm 的 `bin/npm-cli.js`。构建也可直接执行 `node scripts/run-framework.mjs build`。

## 权限设计

每个文件、文档和评论操作都在服务端检查实际所属空间的成员资格与角色，其他空间操作同样鉴权。修改请求校验同源 Origin。R2 文件通过鉴权下载接口交付，默认作为附件下载。邀请凭证仅以哈希形式存储。

本地账号的密码用 PBKDF2-SHA256（Cloudflare 生产限制 10 万次迭代，哈希带迭代版本号；本地旧 15 万哈希仍可校验）存储，会话 token 只在数据库里保存 SHA-256，浏览器侧是 HttpOnly + SameSite=Lax 的 cookie；登录失败会延迟 250ms 再返回。

本地业务数据位于 `.wrangler/state`，源码包不包含该目录。备份或升级时请保留它；仍有未同步修改时不要清理浏览器数据。HTML/TXT 导出包含当前本机正文，可用于草稿备份，但不包含评论、权限或协作历史。

## 测试

`tests/api-smoke.mjs` 面向本地生产 Worker，覆盖角色权限、空间隔离、文件操作和邀请。请勿对线上地址注入本地测试身份头。线上身份头必须由可信 Sites 网关提供。

`tests/document-collaboration.mjs` 覆盖本地 Worker 的多身份并发编辑、持久化、分享链接、降权及回收站行为。无需运行服务的功能测试：

```sh
node tests/document-sync.test.mjs
node tests/document-search.test.mjs
node tests/document-export.test.mjs
node tests/document-versions.test.mjs
node tests/document-import.test.mjs
node tests/password.test.mjs
```

历史版本、Word 导入、文件级授权与本地账号的 API 集成测试同样针对本地 Worker 运行（需先构建并启动本地 Worker）：

```sh
node tests/document-versions-api.mjs http://127.0.0.1:8787
node tests/document-import-api.mjs http://127.0.0.1:8787
node tests/file-permissions-api.mjs http://127.0.0.1:8787
node tests/auth-api.mjs http://127.0.0.1:8787
node tests/document-images-api.mjs http://127.0.0.1:8787
node tests/sheets-api.mjs http://127.0.0.1:8787
node tests/anchors-presence-api.mjs http://127.0.0.1:8787
node tests/word-export.test.mjs
```

截至 2026-11-03，离线功能测试共 42 组、Word 导出 10 组、历史版本 API 12 组、Word 导入 API 8 组、文件级授权 API 8 组、本地账号 API 10 组、文档插图 API 7 组、评论回复 API 14 组、@ 通知 API 10 组、引用锚点/远程光标 API 6 组、在线表格 API 11 组、表格格式/合并 API 10 组（含数字格式/边框）、表格导入 API 5 组、表格批量写值 API 4 组、公开链接密码 API 5 组、模板/全文搜索 API 5 组、导出单测 5 组通过，TypeScript 与生产构建通过（构建已没有大于 500 kB 的分块提示）。浏览器已实测查找替换、链接保存与刷新、HTML/Word 导出、历史版本、Word 导入、正文插图、评论回复/解决、@ 通知、通知详情页、评论引用、远程光标、在线表格（编辑/公式/刷新/多标签同步/只读）、打印样式与 PDF 输出（headless Chrome 生成真实 PDF）及窄屏布局。

