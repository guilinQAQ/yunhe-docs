# 历史验证记录（归档基线）

> 注：本文件为早期开发阶段（2026-11）的功能验证历史归档，文中提及的部分旧路径（如 `ban/`、`xlsx@0.18.5`）已在后续重构中清理或替换。当前最新的测试命令与 CI 流水线请以根目录 `README.md` 与 `.github/workflows/ci.yml` 为准。

已通过 TypeScript 检查及生产构建。

本地生产 Worker 的真实 D1 / R2 集成测试通过：

- 匿名访问拒绝；新用户空间互相隔离。
- 上传内容与下载内容一致；下载使用附件响应。
- 跨空间读取、编辑、收藏、评论、删除、移动均受限制。
- 缺失或不匹配 Origin 的修改请求被拒绝。
- 文件夹循环、非法名称、同名项目被拒绝。
- 只读成员可查看、下载、个人收藏，不能编辑或管理成员。
- 编辑者可上传、重命名、评论、移入回收站和恢复。
- 文件夹恢复保留此前单独删除的子文件状态。
- 旧邀请不能恢复已被降低的权限，也不能让已移除成员重新加入。
- 管理员身份受保护；永久删除可移除全部已删除后代文件。
- 空间切换再次检查成员资格。

Windows 本地 Wrangler 开发代理在部分无请求体的操作上返回重启提示；因此集成测试直接针对同一服务的本地应用 Worker 端口执行。Node 测试共 11 组通过，Python 独立验证共 10 组通过。此端口仅用于本地测试，不是对外服务地址。

测试数据仅保存在本地测试数据库，没有上传到生产站点。

## 2026-11-01 历史版本

- 离线：`node tests/document-versions.test.mjs`，10 组通过（正文提取、字数、预览、内容校验、时间格式）。
- 接口：`node tests/document-versions-api.mjs http://127.0.0.1:8787`，12 组通过（本地 Worker + 真实 D1），覆盖权限、保留上限与内容校验。
- 浏览器：手动保存 → 追加内容 → 恢复 → 刷新后仍生效，端到端通过；截图在 `outputs/history-check/`。

## 2026-11-02 Word 导入与首页体验

- 离线：`node tests/document-import.test.mjs`，8 组通过（JSON→Yjs 转换、行内格式、列表、标题层级、非法内容拒绝）。
- 接口：`node tests/document-import-api.mjs http://127.0.0.1:8787`，8 组通过（本地 Worker + 真实 D1），覆盖导入创建、Yjs 内容、同名 409、只读 403、跨空间 404、来源与内容校验、超大请求 413。
- 浏览器：.docx 选择 → 解析预览 → 创建文档 → 标题/列表/引用正确显示 → 刷新后保持，端到端通过；首页预览、拖拽上传、导入入口等 21 项通过。
- 本地 D1 出现写入 `SQLITE_CANTOPEN` 后，通过备份 + `wal_checkpoint(TRUNCATE)` + `VACUUM` 修复，复测正常。

## 2026-11-02 文档级编辑授权

- 接口：`node tests/file-permissions-api.mjs http://127.0.0.1:8787`，8 组通过（单独授权后查看者可以编辑单篇文档，其他文档仍只读；收回后恢复只读；编辑者无需授权；移除成员会清理授权）。
- 浏览器：分享面板授权/收回、首页移动到文件夹、永久删除与清空回收站均通过。

## 2026-11-02 本地账号与局域网

- 离线：`node tests/password.test.mjs`，5 组通过（PBKDF2 加盐哈希、错误密码、随机 token、密码长度规则）。
- 接口：`node tests/auth-api.mjs http://127.0.0.1:8787`，10 组通过（注册校验、会话 cookie、登录/登出、账号隔离、多会话）。
- 浏览器：注册 → 使用 → 退出 → 登录 → 数据仍在，第二个账号互相隔离；局域网 IP 访问可注册登录。

## 2026-11-02 文档插图与账号中心

- 文档插图 API（`tests/document-images-api.mjs`，7 组）：未登录拒绝、所有者上传 PNG、鉴权内联读取、非成员读取/上传拒绝、非图片与 SVG 拒绝、删除文档后图片地址 404 并清理数据。
- 文档插图浏览器验收（`ban/work/tools/e2e-doc-image.mjs`）：工具栏选图 → 正文出现图片 → 刷新后仍在 → 导出 HTML 内嵌 `data:image/png` → 清理文档；截图在 `ban/outputs/doc-image/`。
- 账号中心由 account-center 完成浏览器验收：改密、旧密码失效、退出其他设备后另一会话 401、375px 无横向溢出；截图与报告在 `ban/outputs/account-center/`。
- 回归：离线 42 组、历史版本 API 12 组、Word 导入 API 8 组、文件级授权 API 8 组、本地账号 API 10 组全部通过。协作 API 套件前 6 组通过，第 7 组在本地 D1 写入时偶发 `SQLITE_CANTOPEN`（环境问题，用 `修复本地数据库.cmd` 恢复，非本次功能回归）。
- 迁移：`drizzle/0006_brief_warhawk.sql`（document_images 表），已应用到本机数据库；升级旧库需执行该文件。

## 2026-11-02 图片操作与字号

- 图片工具条（宽度滑杆 / 对齐 / 替换 / 删除）浏览器验收通过：模拟登录 → 创建文档 → 插图 → 点击图片设为 50% 宽并右对齐 → 刷新仍在 → 导出 HTML 内嵌图片 → 清理，7 步通过；截图 `ban/outputs/doc-image/`。
- 导出 HTML 保留图片宽度与对齐；界面字号调整为正文 17px、菜单 12.5px、状态栏 11.5px。tsc 与生产构建通过。

## 2026-11-03 评论回复与解决

- `tests/comments-api.mjs`（11 组，针对本地开发/生产服务）：主评论、回复、禁止嵌套回复、空评论校验、未登录拒绝、只读成员不能评论/解决、解决后拒绝回复、重新打开恢复回复、列表返回 parentId/resolvedAt、无效 parentId 拒绝、清理文档。
- 浏览器 E2E `ban/work/tools/e2e-comments.mjs`：登录 → 建文档并打开评论 → 发主评论 → 回复（缩进显示）→ 标记解决（默认收起，筛选后可见标签）→ 重新打开 → 清理，全部通过；截图 `ban/outputs/comments-check/`。
- 回归：离线 42 组、评论 API 11 组、文档插图 API 7 组、本地账号 API 10 组通过。
- 迁移 `drizzle/0007_illegal_lilandra.sql`（comments.parent_id / resolved_at 与索引），已应用到本机数据库。

## 2026-11-03 评论 @ 提及与通知中心

- `tests/notifications-api.mjs`（10 组，本地服务）：成员列表、未登录拒绝、@ 提及生成未读通知、单条已读、回复通知主评论作者、全部已读、禁止 @ 非成员、已读参数校验、删除文档清理通知。
- 浏览器 E2E `ban/work/tools/e2e-notifications.mjs`：Seedy 建文档 → 邀请成员 → 评论中点“＠提及”选择成员并发送 → 成员登录看到铃铛角标 → 打开通知面板 → 点通知跳到文档并展开评论 → 清理，全部通过；截图 `ban/outputs/notifications-check/`。
- 迁移 `drizzle/0008_cuddly_doctor_faustus.sql`（notifications 表与索引），已应用到本机数据库。

## 2026-11-03 导出 Word 与窄屏顶栏

- Word 导出离线测试 `tests/word-export.test.mjs`（9 组）：PK 头与 Blob、标题/正文文字、标题层级映射、行内格式、外链过滤、嵌套列表、引用/代码块/分割线、图片宽度与跳过策略、空标题回退。
- Word 浏览器 E2E（`ban/work/tools/e2e-word-export.mjs`）：登录 → 建文档 → 标题/正文/列表/插图 → 导出 .docx → python-docx 打开校验 Heading 1、段落、Heading 2、2 个列表段落、加粗 run、1 张 600px 图片；截图 `ban/outputs/word-export/`。
- 顶栏 701–820px 溢出修复：`@media(max-width:820px)` 收紧搜索框、账号设置入口与 topbar 间距；768px 下 `document.scrollWidth` 从 788 降到 753（≤ 视口）。
- 回归：评论 E2E、插图 E2E、Word E2E、通知 API、评论 API、插图 API、tsc 全部通过。
## 2026-11-03 评论引用、远程光标与通知详情页

- `tests/anchors-presence-api.mjs`（6 组）：评论 anchorText 保存/返回、超长截断 200 字、presence 选区返回、非法选区忽略、通知 limit、删除清理。
- 评论 E2E 增加引用步骤：选中正文 → 引用选中文字 → 发送 → 点引用块重新选中原文，通过。
- 远程光标 E2E：成员上报选区后，Seedy 页面出现带成员名字的彩色光标线，通过；截图 `ban/outputs/cursors-check/`。
- 通知详情页 E2E：铃铛底部进入 `/notifications`，列表展示 @ 通知，点条目跳文档并展开评论，通过；截图 `ban/outputs/notifications-check/03-通知详情页.png`。
- 迁移 `drizzle/0010_comment_anchor.sql`、`0011_presence_selection.sql` 已应用。
## 2026-11-03 在线表格

- `tests/sheets-api.mjs`（11 组，本地服务）：创建表格、读取元数据与单元格、PUT 单元格、公式文本存储、字段校验、只读成员可读不可写、非表格 404、改名/加行列、删除后 404 与 sheets/sheet_cells 级联清理。
- 浏览器 E2E `ban/work/tools/e2e-sheets.mjs`（11 步）：首页新建 → 编辑单元格 → 五种公式 → 加行列/改名 → 刷新 → 首页图标打开 → 第二标签页同步与编辑保护 → 查看者只读 → 清理；截图 `ban/outputs/sheets-check/`（14 张）。
- 首页新增“新建表格”入口与表格文件图标；表格走同一套权限、回收站与删除清理。
## 2026-11-03 表格格式与合并

- `tests/sheet-formats-api.mjs`（8 组）：加粗/斜体/文字颜色/填充/对齐保存与读取、合并矩形区域、重叠合并 409、超大区域拒绝、查看者不能改格式/合并、颜色与对齐参数校验、取消合并、删除清理。
- 浏览器 E2E `ban/work/tools/e2e-sheet-formats.mjs`：创建表格 → 加粗 + 红色文字 → Shift 选区 A1:B2 合并 → 刷新后格式与合并仍在 → 清理；截图 `ban/outputs/sheet-formats-check/`。
- 迁移 `drizzle/0012_sheet_styles.sql`、`0013_sheet_merges.sql` 已应用。
## 2026-11-03 文档表格/文字样式、评论管理、版本对比、公开分享

- 文档表格/文字样式 E2E `e2e-doc-table.mjs`：插入表格 → 输入 → 字号 22px/颜色/高亮/加粗 → 加行加列 → 刷新仍保留 → 清理，通过；截图 `ban/outputs/doc-table-check/`。
- 导出单测 `document-export.test.mjs` 新增表格与样式断言（table/th/td、colspan/rowspan、text-align、color、font-size、highlight），4 组通过。
- 评论 API 扩展至 14 组（编辑自己的评论、空内容拒绝、查看者不能编辑/删除、删除回复后列表同步）；评论 E2E 增加编辑/删除步骤，通过。
- 版本命名/对比：`tests/history-compare-api.mjs` 13 组、`e2e-history-compare.mjs` 12 步通过（队友完成，截图 `ban/outputs/history-compare/`）。
- 公开分享：`tests/share-links-api.mjs` 7 组通过（创建/列表不泄露 token/公开页/撤销 404/永久链接/删除文档失效/权限）；`e2e-share-links.mjs` 通过（创建 → 无痕只读页 → 撤销 404 → 清理），截图 `ban/outputs/share-check/`。
- 迁移 `0014_version_labels.sql`、`0015_share_links.sql` 已应用；`tsc --noEmit` 与生产构建通过。
## 2026-11-03 表格 Excel/CSV、Word 表格与样式、Markdown 导出

- `tests/sheet-import-api.mjs`（5 组）：整体替换、行列尺寸更新、查看者 403、非法尺寸/空内容/越界单元格 400、再次导入清空旧内容、清理。
- `e2e-sheet-io.mjs`：创建表格 → 导出 Excel（校验下载文件内容 A1/B1/A2）→ 导入 Excel（校验 A1/B1/A2）→ 清理，通过；截图 `ban/outputs/sheet-io-check/`。
- `tests/word-export.test.mjs` 10 组：新增表格（w:tbl）、文字颜色、字号（22px→33 半磅）、段落对齐断言。
- `tests/document-export.test.mjs` 5 组：新增 Markdown 标题/加粗/链接/列表/表格断言。
- `tsc --noEmit` 与生产构建通过；`xlsx@0.18.5` 已加入依赖。

已知限制：导入只保留单元格值（Excel 公式会取缓存值、格式/合并/批注不导入）；导出的 Excel 公式为计算结果值；CSV 导出同样导出计算结果。
## 2026-11-03 表格撤销/冻结/排序、分享密码、全文搜索、模板、CI

- 表格：`tests/sheet-advanced-api.mjs` 4 组（批量写值保留格式、查看者 403、500 个上限与越界校验、清理）；`e2e-sheet-advanced.mjs` 5 步（编辑→Ctrl+Z/Ctrl+Shift+Z→选区升序→冻结首行+刷新保留→清理），截图 `ban/outputs/sheet-advanced-check/`。
- 分享密码：`tests/share-password-api.mjs` 5 组（未解锁显示表单、错误密码、正确密码 HttpOnly Cookie 仅限路径、列表 hasPassword、删除文档失效）。迁移 0016 已应用。
- 全文搜索/模板：`tests/search-templates-api.mjs` 5 组（weekly/okr/review 模板、非法模板 400、文档正文命中+摘要、表格单元格命中+位置、空关键词、清理）。
- CI：新增 `.github/workflows/ci.yml`（npm ci → tsc → 离线单测 → 生产构建）。
- `tsc --noEmit`、生产构建通过；源码包 266 个文件，541240 字节，SHA-256 `34f86c8e11b589dcec39522c172f8f2a05a4e61d164c15d1ee4080af98512423`。

尚未完成（环境/架构限制）：多工作表、单元格边框/数字格式/筛选、公开链接可评论、真正 WebSocket 协作、服务端 PDF、深色模式、固定公网域名（需 Cloudflare 账号）。
## 2026-11-03 粘贴/拖入图片

- 修复：编辑器此前没有处理剪贴板里的图片文件，浏览器默认粘贴只生成空 `src` 的图片节点（`allowBase64:false` 又不接受 data URL），所以出现破图。
- `handlePaste` 现在优先读取 `clipboardData.files` / `items` 中的图片文件，走原有 `/api/documents/:id/images` 上传后插入；HTML `<img src="data:">`（如截图工具）会转成 Blob 再上传；`handleDrop` 支持拖入图片文件。
- `e2e-paste-image.mjs`：构造剪贴板 PNG → 粘贴 → 等图片上传插入（src 为 `/api/documents/.../images/...` 且 naturalWidth>0）→ 刷新后仍在 → 清理，通过；截图 `ban/outputs/paste-image-check/01-粘贴图片.png`。
- `tsc --noEmit` 与生产构建通过。
## 2026-11-04 表格数字格式/边框/筛选

- 迁移 `0017_sheet_number_format.sql`：sheet_cells 增加 number_format（general/number/percent/currency）与 border。
- 格式 API/GET 支持 numberFormat/边框；`tests/sheet-formats-api.mjs` 扩到 10 组（货币/百分比/边框保存、非法格式与边框 400）。
- 前端：数字格式下拉、边框按钮、按选中列关键词筛选/清除筛选；`e2e-sheet-format2.mjs` 6 步（货币 ¥1,234.50、百分比 25%、边框、按 B 列筛选、清理）通过，截图 `ban/outputs/sheet-format2-check/`。
- `tsc --noEmit`、生产构建通过；源码包 267 个文件，544749 字节，SHA-256 `a7cb5a548a6cb142500d33af6227b92e2e4c38bb84c0844727f5492e29c17c0c`。
## 2026-11-04 Cloudflare 固定地址部署（无卡，KV 存储）

- 账号未开通 R2（要求绑卡），部署脚本增加自动回退：R2 不可用时使用 Cloudflare KV，绑定为 `KV`；应用存储层 `app/server/storage.ts` 把 KV 适配成对象存储接口，图片上传/读取、文件下载路径不变。
- 线上地址：https://docs.yunhe.workers.dev（Worker `yunhe-docs`，D1 `yunhe-docs-db`，KV `YUNHE_FILES`）。
- 远程冒烟测试：首页 200、登录页 200、注册 201、创建文档 201、上传图片 201、读取图片 200（image/png）、创建表格 201、写入单元格 200、清理 200。
- 生产环境 PBKDF2 限制 100000 次迭代，密码哈希改为 100000 并可兼容本地旧 150000 哈希（旧账号本地仍可登录）。
- 部署使用 wrangler 4.157（npx）完成；首次上传约 5 分钟，后续增量约 1 分钟。
## 2026-11-04 表格复制粘贴/清空、Word 导入表格

- 表格：Ctrl+C 复制选区为 TSV、Ctrl+V 从当前单元格粘贴（支持从 Excel/WPS 复制多行多列）、Delete 清空选区；工具栏增加「复制 / 粘贴」，批量写值沿用 500 格/批接口。
- `e2e-sheet-clipboard.mjs`：复制 A1:B1 → 粘贴到 A2:B2 → Delete 清空 → 清理，通过；截图 `ban/outputs/sheet-clipboard-check/`。
- Word 导入：Mammoth 的表格 HTML 交给 TableKit 解析，服务端导入白名单增加 table/tableRow/tableHeader/tableCell，并保留 colspan/rowspan；图片仍跳过并提示。`tests/document-import.test.mjs` 扩到 9 组（表格节点/合并属性）。
- 账号页与登录页把「本地账号/数据保存在本机」改为「云合账号/数据保存在当前部署环境」，线上更准确。
- 线上已重新部署（Version ID `85b97e2b-6ed7-49a5-9b00-9806ec6fc317`）；验证线上登录 200、文件 7 个、账号页新文案生效。
