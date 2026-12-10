import docx, copy, os, sys
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

sys.stdout.reconfigure(encoding='utf-8')
BASE = r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
SRC = os.path.join(BASE, "云合文档可行性研究报告_最终版.docx")
OUT = os.path.join(BASE, "云合文档可行性研究报告_修订版.docx")
doc = docx.Document(SRC)
body = doc.element.body

def find_p(prefix):
    for p in doc.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise KeyError(prefix)

_cursors = {}
def target(anchor):
    node = anchor._p if hasattr(anchor, "_p") else anchor
    if node.tag == qn("w:p"):
        text = "".join(node.itertext()).strip()
        nxt = node.getnext()
        if text.startswith("表") and nxt is not None and nxt.tag == qn("w:tbl"):
            node = nxt
    return _cursors.get(id(anchor), node)

def place(anchor, element):
    actual = target(anchor)
    actual.addnext(element)
    _cursors[id(anchor)] = element
    return element

def add_para(anchor, text, style="Normal", body_text=True, bold_lead=None, indent=True):
    p = doc.add_paragraph(style=style)
    p.paragraph_format.line_spacing = 1.22
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(4)
    if body_text and indent:
        p.paragraph_format.first_line_indent = Cm(0.74)
    if bold_lead and text.startswith(bold_lead):
        r = p.add_run(bold_lead); r.bold = True
        p.add_run(text[len(bold_lead):])
    else:
        p.add_run(text)
    place(anchor, p._p)
    return p

def add_heading(anchor, text, level):
    p = doc.add_paragraph(style=f"Heading {level}")
    p.add_run(text)
    place(anchor, p._p)
    return p

def add_caption(anchor, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(text)
    r.font.size = Pt(9)
    r.font.name = "宋体"
    r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "宋体")
    r.font.color.rgb = RGBColor(90, 105, 96)
    place(anchor, p._p)
    return p

def shade(cell, color="E3F0E8"):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), color)
    tcPr.append(shd)

def set_cell_text(cell, text, size=9, bold=False):
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    r = p.add_run(str(text))
    r.font.size = Pt(size); r.bold = bold
    r.font.name = "宋体"
    r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "宋体")

def set_repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    tblHeader = OxmlElement("w:tblHeader")
    tblHeader.set(qn("w:val"), "true")
    trPr.append(tblHeader)

def add_table(anchor, caption, headers, rows, widths=None):
    add_caption(anchor, caption)
    tbl = doc.add_table(rows=1, cols=len(headers))
    tbl.style = "Table Grid"
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    for j, h in enumerate(headers):
        c = tbl.rows[0].cells[j]
        set_cell_text(c, h, 9, True); shade(c)
    set_repeat_header(tbl.rows[0])
    for row in rows:
        cells = tbl.add_row().cells
        for j, value in enumerate(row):
            set_cell_text(cells[j], value, 9)
    if widths:
        for j, w in enumerate(widths):
            tbl.columns[j].width = Cm(w)
            for cell in tbl.columns[j].cells:
                cell.width = Cm(w)
    # 表格边框调成与全文一致的灰绿色
    tblPr = tbl._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single"); el.set(qn("w:sz"), "4")
        el.set(qn("w:color"), "A9BEB0")
        borders.append(el)
    tblPr.append(borders)
    after(anchor).addnext(tbl._tbl)
    return tbl

# ---------- 1. 更新既有表格中的事实 ----------
t1 = doc.tables[1]
set_cell_text(t1.cell(5, 1), "可运行原型已部署：文档、表格、多工作表、评论、版本、分享、搜索、WebSocket 变更通知、异步服务端 PDF 均可演示；线上数据已迁移")

t2 = doc.tables[2]
for term, meaning in [
    ("WebSocket", "浏览器与 Worker 之间的全双工连接；本项目用于广播“有变更”通知，正文仍走 HTTP/Yjs"),
    ("Durable Object", "Cloudflare 的有状态运行时；本项目用于房间级变更广播和连接管理"),
    ("Browser Rendering", "Cloudflare 的无头 Chromium 服务；本项目用于服务端 PDF 渲染"),
    ("RBAC", "基于角色的访问控制；本项目设所有者、编辑者、查看者三类空间角色"),
    ("RPO / RTO", "恢复点目标 / 恢复时间目标；用于衡量备份与故障恢复能力"),
]:
    row = t2.add_row().cells
    set_cell_text(row[0], term); set_cell_text(row[1], meaning)

t3 = doc.tables[3]
for source, use in [
    ("ISO/IEC 25010:2011 系统与软件质量模型", "性能、可靠性、安全性、可维护性等质量属性分类"),
    ("W3C WebSocket API 规范", "WebSocket 连接、消息与关闭语义"),
    ("Cloudflare Durable Objects / Browser Rendering 官方文档", "实时广播、状态管理与 PDF 渲染约束"),
    ("《中华人民共和国个人信息保护法》《网络安全法》", "最小必要、告知同意、数据安全责任"),
]:
    row = t3.add_row().cells
    set_cell_text(row[0], source); set_cell_text(row[1], use)

t4 = doc.tables[4]
set_cell_text(t4.cell(2, 1), "多工作表、条件格式、数据验证、图表、数据透视、公式、数字格式、边框、合并、冻结、排序、筛选、复制粘贴")
set_cell_text(t4.cell(3, 1), "评论、@提及、通知、远程光标、在线成员、WebSocket 变更通知（断线回退轮询）")
set_cell_text(t4.cell(8, 1), "Word/Excel 导入；HTML/Word/Markdown/TXT/Excel/CSV 导出；异步服务端 PDF")
row = t4.add_row().cells
set_cell_text(row[0], "表格增强")
set_cell_text(row[1], "多工作表 tabs、条件格式规则、数据验证、柱状/折线/饼图、透视配置云端保存")
set_cell_text(row[2], "高")

t5 = doc.tables[5]
set_cell_text(t5.cell(1, 1), "首屏≤3 s；1 MB 文档打开≤3 s；WebSocket 变更通知≤1 s；断线回退轮询≤1.5 s；服务端 PDF 约10–20 s（含排队）")
set_cell_text(t5.cell(2, 1), "单图≤8 MB；单附件≤20 MB；单文档正文建议≤5 MB；5–20 人在线；单表≤20 个工作表页")

t6 = doc.tables[6]
set_cell_text(t6.cell(2, 1), "WebSocket 变更通知约1 s，弱网/断线回退轮询")

t7 = doc.tables[7]
set_cell_text(t7.cell(6, 1), "不采购服务器、不做原生 App、不做完整离线协同、不做企业级 SSO/多租户计费")

t15 = doc.tables[15]
row = t15.add_row().cells
set_cell_text(row[0], "图4-8"); set_cell_text(row[1], "ER 图"); set_cell_text(row[2], "核心数据实体、主外键与 1:N 关系")
row = t15.add_row().cells
set_cell_text(row[0], "附录A"); set_cell_text(row[1], "用例规约/类职责"); set_cell_text(row[2], "用例前置条件、主流程、异常；类的职责与关键操作")

t16 = doc.tables[16]
for name, content, use in [
    ("sheet_pages", "工作表页、行列数、条件格式/验证/图表/透视 JSON", "多工作表隔离与页面级配置"),
    ("pdf_jobs / pdf_worker_lock", "异步 PDF 任务、尝试次数、R2 结果键、全局锁", "PDF 排队、重试与过期清理"),
]:
    row = t16.add_row().cells
    set_cell_text(row[0], name); set_cell_text(row[1], content); set_cell_text(row[2], use)

t17 = doc.tables[17]
set_cell_text(t17.cell(4, 1), "PUT /updates")
set_cell_text(t17.cell(4, 2), "PATCH /cells 或批量写值")
set_cell_text(t17.cell(4, 3), "D1 写入 + WebSocket 通知")
set_cell_text(t17.cell(5, 1), "WebSocket 通知 + 断线轮询")
set_cell_text(t17.cell(5, 2), "约1.5 s 轮询 updatedAt")
set_cell_text(t17.cell(5, 3), "Yjs/增量合并")
set_cell_text(t17.cell(6, 1), "HTML/Word/Markdown/TXT/PDF")
set_cell_text(t17.cell(6, 2), "Excel/CSV/打印/PDF")
set_cell_text(t17.cell(6, 3), "文件下载或异步 PDF 任务")

t20 = doc.tables[20]
set_cell_text(t20.cell(1, 0), "WebSocket 仅广播变更")
set_cell_text(t20.cell(1, 1), "正文仍由 HTTP/Yjs 拉取；弱网下不保证瞬时")
set_cell_text(t20.cell(1, 2), "保留轮询回退；后续可做全量消息通道")
set_cell_text(t20.cell(2, 0), "Browser Rendering 配额")
set_cell_text(t20.cell(2, 1), "免费额度并发/冷却有限，PDF 可能排队")
set_cell_text(t20.cell(2, 2), "异步 job + 重试 + 过期清理；高峰期限流")
set_cell_text(t20.cell(3, 0), "PDF 任务由轮询推进")
set_cell_text(t20.cell(3, 1), "页面关闭后任务可能停在 queued")
set_cell_text(t20.cell(3, 2), "打开页面继续轮询；过期自动清理")
set_cell_text(t20.cell(4, 0), "Word 导入跳过复杂图片")
set_cell_text(t20.cell(4, 1), "复杂版式可能丢失")
set_cell_text(t20.cell(4, 2), "提示用户；逐步增强解析")
set_cell_text(t20.cell(5, 0), "workers.dev 国内访问不稳定")
set_cell_text(t20.cell(5, 1), "演示需代理/本地")
set_cell_text(t20.cell(5, 2), "本地部署 + 固定地址双方案")
set_cell_text(t20.cell(6, 0), "无邮箱验证/找回密码/2FA")
set_cell_text(t20.cell(6, 1), "账号安全能力有限")
set_cell_text(t20.cell(6, 2), "后续补账号体系；当前仅课程演示")

t21 = doc.tables[21]
set_cell_text(t21.cell(1, 1), "文档编辑、粘贴图片、多工作表、条件格式、图表、导入导出已实现")
set_cell_text(t21.cell(2, 1), "双浏览器同步约0.65–1 s；WebSocket 断线回退轮询；历史版本已实现")
set_cell_text(t21.cell(3, 1), "SUM/AVERAGE/MAX/MIN/COUNT、格式、合并、冻结、筛选已实现")
set_cell_text(t21.cell(4, 1), "线上部署、D1/R2 读写、异步 PDF 任务已验证")
set_cell_text(t21.cell(5, 1), "PBKDF2、HttpOnly、Origin、角色鉴权、WebSocket 会话校验已实现")
set_cell_text(t21.cell(6, 1), "原型已完成；剩余为回归、文档、国内访问方案")

# 术语表后补一句
p = find_p("表1-4 主要参考资料")
add_para(p, "上述标准与官方文档用于约束报告结构、需求表述、质量属性和平台能力边界；竞品资料仅用于功能对照，不作为本项目技术实现的依据。资料访问日期为 2026 年 11 月 3 日。", body_text=True)

# ---------- 2. 正文补充：第 1—4 章 ----------
anchors = {
    "purpose": find_p("本报告回答四个问题"),
    "background": find_p("云合文档（Yunhe Docs）是面向课程小组"),
    "method": find_p("按图2-1的流程"),
    "threshold": find_p("综合得分≥4.0"),
    "existing": find_p("现有协作的核心活动如图3-1"),
    "arch": find_p("云合文档采用 B/S 架构"),
    "usecase": find_p("系统用例覆盖普通成员"),
    "classes": find_p("类图按“用户与文件”"),
    "sequence": find_p("文档协作的顺序如图4-9"),
    "limitations": find_p("表4-7 系统局限与应对"),
    "tech": find_p("表4-8 技术可行性检查"),
}
add_para(anchors["purpose"], "本报告的证据边界需要先说明：课程周期内没有条件开展大样本用户调查，因此定量数据主要来自项目组 5 人的试用记录、浏览器双端对照实验、接口测试和公开文档；涉及市场、人力单价的数字均按课程场景假设，并在第 6 章标注敏感性。报告不把“能演示”直接等同于“可商业化”，也不把竞品功能列表当作需求清单。")
add_para(anchors["purpose"], "预期读者包括课程指导教师、项目组成员和后续维护者。指导教师关心目标是否合理、工作量是否可控；项目组关心技术路线、任务拆分和验收口径；维护者关心数据模型、失败恢复和平台限制。因此正文按“问题—证据—方案—代价—结论”的顺序展开，附录保留用例规约、类职责、追踪矩阵和风险登记，便于答辩时逐项核对。")

add_para(anchors["background"], "系统边界限定在浏览器端：用户通过现代浏览器进入空间，完成文档/表格编辑、评论、版本、分享和导出；服务端只负责鉴权、数据持久化、增量同步和对象存储。系统不替代 Word/Excel 的复杂排版，也不做原生客户端和完整离线协同；与外部工具的关系通过导入/导出和公开只读链接建立，而不是深度插件集成。")
add_para(anchors["background"], "项目组当前的真实协作方式是“Word/Excel 本地副本 + 微信/QQ/邮件/网盘传递”，部分成员使用腾讯文档或飞书做临时协同。新系统要解决的不是“有没有编辑器”，而是同一份内容在多人、多设备、多轮修改下如何保持唯一、可追溯、权限可控。这个判断决定了后续的方案比较：单纯换一个更快的编辑器，收益有限；改变协作模型，才有结构性收益。")

add_para(anchors["method"], "研究采用四条证据链。第一，标准与文献：用 GB/T 8567—2006、GB/T 9385—2008、IEEE 830 和 ISO/IEC 25010 约束报告结构、需求表述和质量属性；第二，竞品对照：抽取腾讯文档、飞书文档、石墨文档的公开功能，建立“账号/空间、编辑、协作、版本、分享、导入导出”对照表，只比较课程场景需要的部分；第三，原型实验：在本地和线上部署可运行原型，用双浏览器、双账号、断网/重连、超时和边界数据做验证；第四，估算模型：对人力、现金、收益和回收期建立低/基准/高三档模型，并用 ±30% 敏感性检查结论是否稳健。")
add_para(anchors["method"], "样本只有 5 人，且成员同时是开发者和用户，存在明显的选择偏差；因此本报告把“用户满意度”作为辅助证据，把可重复的同步时延、接口返回、构建产物大小和故障恢复结果作为主要证据。对于无法直接测量的指标，例如“减少沟通焦虑”，只在不可定量收益中描述，不折算成人民币。")
add_para(anchors["method"], "评价方法采用加权评分：每个维度按 1—5 分打分，乘以表 2-5 的权重后求和。权重在开始评价前确定，避免看到结果后调整权重；评分时要求每个分数对应一条证据或一个明确假设。若综合分接近阈值，则回到敏感性分析和限制条件，而不是用“总体感觉”下结论。")

add_para(anchors["threshold"], "加权公式为 S = Σ(w_i × s_i)，其中 w_i 为权重、s_i 为 1—5 分。以基准方案为例，功能覆盖 4.5、技术可行 4.5、经济性 4.3、进度 4.2、体验与安全 4.0，按 35%/25%/20%/10%/10% 计算，S = 0.35×4.5 + 0.25×4.5 + 0.20×4.3 + 0.10×4.2 + 0.10×4.0 = 4.34，取 4.3。该分值只用于“是否进入开发”的决策，不用于比较不同团队的能力。")

add_para(anchors["existing"], "现有流程没有统一的数据流。模板通常由组长创建，成员各自下载为本地副本；编辑后的文件通过聊天工具回传，组长再复制到主文件。数据实体包括模板、成员副本、聊天附件、合并稿和最终稿，它们之间没有稳定的主外键关系，版本靠文件名和日期区分。流程的输入是任务要求和成员分工，输出是提交稿；中间的合并、校对和格式修复没有系统记录，出错后只能靠聊天记录回忆。")
p = find_p("表3-1 现有流程的五个断点")
add_para(p, "五个断点的影响并不相同。分发和回传主要造成“找不到最新版”，合并造成“格式和内容冲突”，归档造成“无法追责和复用”。其中合并是时间黑洞：项目组在课程作业中每次合并通常需要 1—3 小时，且格式修复往往比内容合并更耗时。只要主副本不唯一，单靠“统一命名规范”或“指定一个人合并”只能降低概率，不能消除冲突。", body_text=True)
add_para(anchors["existing"], "从数据流角度看，现有方式把“内容”和“版本”都放在个人文件系统里，缺少服务端的单一事实来源。新系统需要把内容拆成可合并的增量，把版本、权限、评论和分享链接变成有主键的实体；这也是第 4 章采用 Yjs 增量 + D1 元数据的原因。")

p = find_p("表3-2 现有协作方式的工作负荷")
add_para(p, "按 5 人、12 周、每周 8 小时的投入估算，全组总投入约 480 人时；其中真正用于内容生产的时间约占 60%—70%，其余消耗在收文件、合并、格式修复和等待。表 3-2 的“额外投入 3—6 h/周”指全组协调开销，不是每人每周的净增量；按 30 元/小时的机会成本折算，一学期额外协调成本约 900—2,400 元，与表 3-3 的低/高方案对应。该估算偏保守，因为它没有计入因版本错误导致的返工和答辩前熬夜。", body_text=True)

p = find_p("表3-3 现有方式一学期费用估算（元）")
add_para(p, "费用表只统计“因协作方式产生的增量支出”：办公软件和云盘按是否购买会员计入，打印按中期/终期两次估算，时间成本只计算额外协调时间，不重复计算 480 人时的主体开发投入。设备折旧、校园网和个人电脑购置不计入，因为无论是否使用新系统都需要这些设备。这样处理可以避免把“本来就要花的钱”算成新系统的收益。", body_text=True)
add_para(p, "低方案和高方案的差异主要来自是否购买会员、打印数量以及协调时间。对课程项目而言，现金支出不是主要矛盾；真正的成本是机会成本和时间碎片化。后文的效益分析因此把“节省的协调时间”作为主要收益，并明确它是估算而非现金收入。", body_text=False)

p = find_p("表3-4 现有方式的人员与设备")
add_para(p, "现有方式没有专职运维，组长兼任版本管理员，文档和表格负责人各自维护一份副本。成员具备基本的 Word/Excel 操作能力，但普遍不了解并发控制、版本 diff、权限最小化和备份恢复；这不是能力问题，而是工具没有把协作规则固化成流程。设备方面，成员自备 Windows/macOS 笔记本和手机，配置差异较大，字体、Office 版本和浏览器版本都会影响最终版式。", body_text=True)
add_para(p, "因此，新系统的操作可行性不能只看“会不会用编辑器”，还要看是否减少规则记忆：角色、权限、保存、版本和分享应当由界面和默认值约束，而不是靠成员自觉。4.4 节的操作流程设计和 7.2 节的培训/说明，都是围绕这一点展开的。", body_text=False)

p = find_p("表3-5 现有方式的局限与影响")
add_para(p, "这些局限不能通过“再努力一点”解决。共享网盘可以解决文件分发，但不能提供段落级并发合并；统一命名可以缓解版本混乱，但不能提供权限最小化和审计；购买 Office 365 可以改善个人编辑体验，但不能把多份副本变成一份主副本。也就是说，现有系统的改进性维护只能降低症状，不能改变“副本协作”的基本模型。", body_text=True)
add_para(p, "从可行性研究的角度，这构成了新系统的必要性：如果现有方式已经能满足课程交付，且改进成本低于重做成本，就不应该开发新系统；但现有方式的协调成本和错误率随人数、版本数上升，而课程小组恰好处于这个区间，因此有必要做一次架构级替换。", body_text=False)

add_para(anchors["arch"], "设计取舍有三条主线。第一，采用 B/S 而不是桌面端：课程场景的设备和操作系统不统一，浏览器是唯一稳定的共同运行时；把安装、升级和跨平台交给浏览器，团队才能把时间放在协作逻辑上。第二，采用 Serverless 而不是自购服务器：课程项目没有专职运维，Cloudflare Workers/D1/R2 的按需计费和托管运行时可以显著降低部署与值班成本，代价是受平台配额、网络和运行时限制。第三，文档协作采用 CRDT（Yjs）而不是中心锁：中心锁实现简单，但用户需要“申请编辑权”，体验差且单点故障明显；CRDT 允许并发编辑并在客户端合并，代价是增量存储、版本压缩和调试复杂度上升。")
add_para(anchors["arch"], "权限模型按“空间—文件—链接”三层设计。空间层用 memberships 绑定用户和角色（所有者/编辑者/查看者），文件层用 file_grants 处理单文件授权，链接层用 share_links 的 token 哈希、密码哈希、有效期和撤销状态控制公开访问。三层都通过服务端校验，前端隐藏按钮只是体验优化，不能作为安全边界。")
add_para(anchors["arch"], "模块划分遵循“编辑器与同步分离、业务与存储分离”的原则：编辑器只负责文档模型和交互，Yjs 只负责增量合并，Worker 负责鉴权、校验和持久化，D1/R2 负责结构化数据与对象。这样可以在不改变编辑器的情况下替换同步策略，也可以在本地部署时替换存储适配层。")

add_para(anchors["usecase"], "用例图（图4-4）把参与者分为普通成员、空间管理员和公开访客。普通成员覆盖注册/登录、编辑文档、编辑表格、评论/@、版本恢复、创建分享链接、全文搜索；空间管理员在此基础上增加邀请成员、调整角色、查看成员列表；公开访客只通过分享链接读取，不进入空间，也不具备编辑权限。图中 <<include>> 表示“编辑文档/表格”都必须先完成身份与权限校验，<<extend>> 表示评论、版本恢复等可选扩展。")
add_para(anchors["usecase"], "为避免用例图停留在“功能清单”，附录 A 表 A-1 给出 4 个核心用例的规约：协作编辑、公开分享、版本恢复、异步 PDF 导出。每条规约包含前置条件、主成功场景、异常分支和后置条件；这些内容同时作为测试用例设计依据。表 4-2 只保留 UML 图索引，详细描述不重复堆在正文。")

add_para(anchors["classes"], "类图按三个边界拆分，避免一张图过密：用户与文件协作类图（图4-5）表达 User、Workspace、Membership、File 的归属和角色；文档内容与分享类图（图4-6）表达 Document、DocumentUpdate、DocumentVersion、Comment、ShareLink 的版本与访问关系；表格领域类图（图4-7）表达 File、Sheet、SheetPage、SheetCell、SheetMerge 的页面隔离。图中的多重性只保留对实现有约束的部分，例如一个 Workspace 对多个 Membership、一个 File 对多个 Comment。")
add_para(anchors["classes"], "类图只画属性和关系，不把每个方法都塞进方框，否则图片不可读。关键方法在附录 A 表 A-2 中按“类—职责—关键操作—约束”列出，例如 File 的软删除/恢复、DocumentUpdate 的幂等追加、ShareLink 的有效期校验、PdfJob 的状态迁移。这样既满足 UML 类图的表达，也保留实现所需的操作细节。")
add_para(anchors["classes"], "ER 图（图4-8）与类图不是重复：类图强调领域对象和行为边界，ER 图强调数据库主外键、索引和级联删除。两者不一致的地方以 ER 图和数据表说明为准，例如 document_updates 用 update_id 做幂等键，sheet_pages 用 file_id + position 做页面排序。")

add_para(anchors["sequence"], "多人协作顺序图（图4-9）只画正常路径，异常路径在 4.2 节文字说明。正常路径是：浏览器 A 产生 Yjs 增量，Worker 校验会话、角色和负载后写入 document_updates；Worker 通过 WebSocket 向同文档的其他连接广播“有变更”，其他浏览器收到通知后拉取增量；Yjs 在客户端合并并渲染。广播只携带变更信号，不传正文，因此 WebSocket 断开不会导致数据丢失，客户端回退到 1—1.5 秒轮询即可。")
add_para(anchors["sequence"], "异常路径包括：增量重复提交、网络超时、浏览器崩溃、两个客户端同时修改同一段、WebSocket 建立失败。重复提交由 update_id 幂等去重；超时由客户端保留本地草稿并在恢复后重试；崩溃由 localStorage 草稿和版本快照兜底；并发修改交给 Yjs 合并；WebSocket 失败则回退轮询。顺序图没有画出所有异常，是为了保持可读性，不表示系统只处理正常路径。")

add_para(anchors["limitations"], "当前原型的真实边界是“浏览器端、单空间协作、课程规模”。多工作表、条件格式、数据验证、图表、透视、WebSocket 变更通知和异步服务端 PDF 已经实现，但不等于企业级产品：没有原生客户端，没有完整离线冲突解决，没有 SSO/SCIM，没有按文件计费的租户体系；Browser Rendering 和 Workers 免费额度也会限制高峰并发。报告保留这些限制，是为了避免把“课程演示可用”误写成“生产级可运营”。")
add_para(anchors["limitations"], "这些限制没有在课程周期内消除，原因有三类：平台能力边界（例如免费额度、浏览器渲染并发）、时间边界（12 周、5 人、480 人时）、以及需求边界（课程只要求可演示、可协作、可恢复）。对每一类限制，4.5 节给出替代方案或降级路径；如果后续要产品化，优先级最高的是账号体系、离线策略和国内访问方案，而不是继续堆编辑器功能。")

add_para(anchors["tech"], "技术可行性不能只看“用过某个框架”，而要看关键路径是否有可复现证据。项目组在本地和线上分别验证了：双浏览器文档增量同步（约0.7—1 s）、表格单元格变更（约0.65 s）、WebSocket 断开后的轮询回退、D1 迁移与 R2 读写、异步 PDF 任务从 queued 到 done 并下载、以及 3.4 MB/gzip 1.01 MB 的 Worker 产物部署。测试环境为 Windows 11 + Chrome/Edge 最近版本，校园网与家庭宽带各一组；样本有限，不能外推到大规模并发。")
add_para(anchors["tech"], "进度可行性按 12 周、5 人、每周 8 小时估算。关键路径是“编辑器/表格核心 → 协作同步 → 权限与分享 → 测试与部署”，报告与答辩并行但不能挤占测试。甘特图（图4-11）中的缓冲主要留给跨浏览器兼容和 PDF/网络问题；如果关键路径延误超过 1 周，优先削减图表、模板等非核心功能，而不是削减权限和恢复能力。")
add_para(anchors["tech"], "开发能力方面，团队已具备 React/TypeScript 基础，Tiptap/Yjs 和 Cloudflare 运行时是主要学习成本。缓解办法是把学习拆成可验证的小任务：先做单文档增量同步，再做表格批量写入，最后做 WebSocket/PDF；每完成一个任务就补接口测试和失败用例。这样即使某个技术点受阻，也不会阻塞全部交付。")

print("stage 1 inserted")
doc.save(OUT)
print("saved", OUT)
