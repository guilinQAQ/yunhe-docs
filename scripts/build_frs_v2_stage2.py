import docx, os, sys
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

sys.stdout.reconfigure(encoding='utf-8')
BASE = r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
SRC = os.path.join(BASE, "云合文档可行性研究报告_修订版.docx")
OUT = os.path.join(BASE, "云合文档可行性研究报告_修订版.docx")
doc = docx.Document(SRC)
body = doc.element.body

def find_p(prefix):
    for p in doc.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise KeyError(prefix)

_cursors = {}
def el(x):
    return x._p if hasattr(x, "_p") else x

def target(anchor):
    node = el(anchor)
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

def add_para(anchor, text, style="Normal", body=True, indent=True):
    p = doc.add_paragraph(style=style)
    p.paragraph_format.line_spacing = 1.22
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(4)
    if body and indent:
        p.paragraph_format.first_line_indent = Cm(0.74)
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
    r = p.add_run(text); r.font.size = Pt(9); r.font.name = "宋体"
    r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "宋体")
    r.font.color.rgb = RGBColor(90, 105, 96)
    place(anchor, p._p)
    return p

def shade(cell, color="E3F0E8"):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:fill"), color); tcPr.append(shd)

def set_cell_text(cell, text, size=9, bold=False):
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0); p.paragraph_format.line_spacing = 1.0
    r = p.add_run(str(text)); r.font.size = Pt(size); r.bold = bold; r.font.name = "宋体"
    r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "宋体")

def add_table(anchor, caption, headers, rows, widths=None):
    cap = add_caption(anchor, caption)
    tbl = doc.add_table(rows=1, cols=len(headers)); tbl.alignment = WD_TABLE_ALIGNMENT.CENTER; tbl.autofit = False
    for j, h in enumerate(headers):
        c = tbl.rows[0].cells[j]; set_cell_text(c, h, 9, True); shade(c)
    trPr = tbl.rows[0]._tr.get_or_add_trPr(); th = OxmlElement("w:tblHeader"); th.set(qn("w:val"), "true"); trPr.append(th)
    for row in rows:
        cells = tbl.add_row().cells
        for j, value in enumerate(row): set_cell_text(cells[j], value, 9)
    if widths:
        for j, w in enumerate(widths):
            tbl.columns[j].width = Cm(w)
            for cell in tbl.columns[j].cells: cell.width = Cm(w)
    tblPr = tbl._tbl.tblPr; borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{edge}"); e.set(qn("w:val"), "single"); e.set(qn("w:sz"), "4"); e.set(qn("w:color"), "A9BEB0"); borders.append(e)
    tblPr.append(borders)
    cap._p.addnext(tbl._tbl)
    _cursors[id(anchor)] = tbl._tbl
    return tbl

# ---------- 第 5 章：补齐模板要求的子节 ----------
intro5 = find_p("项目组比较了SaaS")
h51 = add_heading(intro5, "5.1可选择的系统方案1：直接使用SaaS", 2)
add_para(h51, "方案1是直接使用腾讯文档、飞书文档或石墨文档等成熟SaaS。其优势是功能完整、上线快、跨端体验成熟，课程周期内几乎不需要开发；如果目标只是“把作业协同做完”，这是成本最低的路线。按公开资料，主流产品均支持多人编辑、评论、版本历史、分享链接和表格公式，部分产品还提供模板库和 AI 辅助。")
add_para(h51, "但该方案不满足本项目的“自主开发与可解释”要求：数据存放在第三方，权限模型、存储位置和配额不可控；课程答辩需要展示设计、实现和测试证据，直接使用SaaS无法说明这些工作由团队完成。另外，免费版的功能和导出能力有限，长期使用可能产生订阅费用。因此方案1作为“产品可用性”的参照，而不是本项目的实施方案。")
h52 = add_heading(h51, "5.2可选择的系统方案2：自建服务器 + 开源组件", 2)
add_para(h52, "方案2是购买云服务器，采用 Nextcloud/OnlyOffice/Collabora 等开源组件自建。它的优势是数据可控、可深度定制、可与企业目录集成；技术上也有成熟参考架构。对有一定运维能力的团队，这是产品化阶段值得考虑的路线。")
add_para(h52, "其代价是运维工作量大：需要域名、备案（若使用大陆服务器）、HTTPS、备份、监控、漏洞修复和并发压测；协作编辑还需要部署 OnlyOffice/Collabora 服务并处理文档转换。按 1 台 2 核 4 GB 云服务器和基础带宽估算，年成本约 1,000—5,000 元，3—6 个月才能形成可用版本。课程周期只有 12 周、团队没有专职运维，方案2的进度和运维风险明显高于方案3。")
h53 = add_heading(h52, "5.3可选择的系统方案3：Serverless 自研（本项目）", 2)
add_para(h53, "方案3是当前选择的路线：React/Tiptap/Yjs 负责编辑器与增量协作，Cloudflare Workers 负责鉴权与业务，D1/R2 负责结构化数据和对象存储，Durable Object 负责 WebSocket 变更广播，Browser Rendering 负责服务端 PDF。它把运维交给平台，把课程时间留给协作模型、权限和测试；代价是受平台配额、网络和运行时限制。")
add_para(h53, "三种方案不是同一层面的替代关系：SaaS 是“买产品”，自建是“买基础设施”，Serverless 是“买运行时 + 自研业务”。表5-1按功能覆盖、技术可行、经济性、进度和体验/安全五项做粗粒度比较，评分范围为1—5分；评分用于课程决策，不是市场调研结论。")
# 现有表5-1在 intro5 之后，插入的标题/段落会把表推到 5.3 下面

p5 = find_p("评分采用表2-5的权重")
add_para(p5, "若只按产品成熟度打分，方案1最高（3.0）；若按数据可控和可定制打分，方案2更高；方案3在功能覆盖上不如SaaS，但在课程周期、现金成本和自主实现三项上最匹配。加权结果是方案3约4.4，方案2约3.3，方案1约3.0。选择方案3的决定性因素不是评分最高，而是课程目标要求团队完成可解释的设计、实现和测试；这一点在权重表之外，属于“约束条件优先”。")
add_para(p5, "该选择也保留了退出路径：若 Cloudflare 免费额度或国内网络成为硬阻塞，可把 Worker 替换为本地 Node 服务、D1 替换为 SQLite、R2 替换为本地对象存储；编辑器和 Yjs 协议不变。方案2因此不是被否定，而是被推迟到产品化阶段。")

# ---------- 第 6 章：补齐模板子节 ----------
h61 = next(p for p in doc.paragraphs if p.style.name == "Heading 2" and p.text.strip() == "6.1支出")
h611 = add_heading(h61, "6.1.1基本建设投资", 3)
add_para(h611, "基本建设投资只计算“为了运行本系统而新增”的设备和软件。开发设备沿用成员现有笔记本和手机，云资源使用 Workers/D1/R2 免费额度，编辑器和依赖均为开源软件；现金支出只有可选域名（约60元/年）和打印/装订（约100元）。因此基本建设投资的现金部分为0—160元，设备增量投资为0。")
# 现有表6-1在 6.1 标题后
p61 = find_p("现金支出只有可选的域名费用")
h612 = add_heading(p61, "6.1.2其他一次性支出", 3)
add_para(h612, "一次性支出主要是人力机会成本。按5人、12周、每周8小时计算，总投入约480人时；按30元/小时的机会成本折算为14,400元。该价格不是团队实际领取的工资，而是把同一时间用于其他课程/实习的机会成本，用于比较“自研是否值得”。若按学校实验室或学生助理的实际补贴计算，金额会更低，但结论方向不变。")
add_para(h612, "一次性工作可拆为：需求与调研80 h、原型与设计80 h、编码与联调240 h、测试与修复60 h、文档与答辩20 h，合计480 h。该拆分用于进度和成本核算，不表示每项工作严格按小时计费；实际投入会因成员熟练度和返工而波动。")
h613 = add_heading(h612, "6.1.3非一次性支出", 3)
add_para(h613, "系统运行后的经常性支出包括域名续费（约60元/年）、可选的云资源超出免费额度后的费用，以及维护时间。维护按每年12 h、30元/h估算，约360元/年；若仅课程演示，维护主要是依赖升级、备份检查和故障排查。基准情景按420元/年计，三年合计840元；免费额度足够时，现金支出接近0。")
add_para(h613, "这里没有把“服务器采购”和“机房”列入，因为方案3不使用自购服务器；也没有把成员学习 Tiptap/Yjs 的时间重复计入，因为学习发生在开发工时的240 h内。经济分析的口径是增量成本，不是团队全部生活成本。")

h62 = next(p for p in doc.paragraphs if p.style.name == "Heading 2" and p.text.strip() == "6.2收益")
h621 = add_heading(h62, "6.2.1一次性收益", 3)
add_para(h621, "一次性收益主要是模板、脚本和部署配置的复用价值。项目组把文档模板、表格模板、构建脚本和部署脚本沉淀下来，后续课程或小组可以直接复用，估计节省10—20 h；按30元/h折算约300—600元。该收益不形成现金流入，且在课程周期内只发生一次，因此基准情景取300元，作为保守估计。")
p62 = doc.tables[24]._tbl
h622 = add_heading(p62, "6.2.2非一次性收益", 3)
add_para(h622, "非一次性收益主要来自协调时间减少和返工减少。按每学期6门课程、5人小组、每门课节省20 h协调时间估算，一学期约节省120 h，折合3,600元；版本冲突、格式修复和重复录入减少约10—30 h，折合300—900元；打印、云盘会员和传输成本减少约300元。基准情景合计3,600元/学期，低方案2,400元，高方案4,800元。")
add_para(h622, "这些数字是课程场景估算，不是对真实企业的承诺。估算的关键假设是：小组成员愿意使用同一系统、课程作业确有多次协作、成员时间有机会成本。若小组只有2—3人、任务简单，收益会明显下降；第6.5节的敏感性分析给出了收益下降20%—30%时的结果。")
h623 = add_heading(h622, "6.2.3不可定量的收益", 3)
add_para(h623, "不可定量收益包括：版本可追溯带来的复盘能力、评论和@提及减少的沟通遗漏、公开链接带来的审阅便利、以及团队成员对协作规范的理解。这些收益不折算成人民币，但在课程答辩和后续项目中会影响协作质量；报告只在结论中定性说明，不把它们加进ROI，以避免夸大。")
add_para(h623, "同样，系统也有不可定量的成本：学习新工具、迁移旧文件、维护分享链接、处理浏览器兼容问题。这些成本没有全部货币化，但在4.4节和4.5节中列出，作为“收益为正”结论的边界条件。")

add_para(find_p("按基准情景，3年净收益"), "为便于比较，现金流口径与会计口径分开：表6-3的“总成本”只含一次性开发成本14,460元，用于计算收益/投资比；若计入每年420元的域名和维护，三年总成本约15,300元，净收益约6,300元，收益/投资比约1.41。两种口径的结论一致：基准情景为正，低方案接近盈亏平衡。")
# 在 6.5 敏感性表后补 NPV 表（找到表6-4后的正文段落作为锚点）
p_sens = find_p("基准收益在人力+30%时仍为正")
add_para(p_sens, "折现现金流采用8%的年折现率，这是一个偏保守的课程项目资金成本假设，不代表真实融资成本。表6-5只用于检查“收益延迟一年”对结论的影响；若折现率提高到12%，基准NPV仍为正，但安全边际会变小。")
# 追加 NPV 表在 p_sens 后（会成为表6-5）
t65 = add_table(p_sens, "表6-5 三年折现现金流（基准情景，元）",
    ["年份", "现金流出", "现金流入", "净现金流", "折现因子(8%)", "现值"],
    [
        ["0", "14,460", "0", "-14,460", "1.000", "-14,460"],
        ["1", "420", "7,200", "6,780", "0.926", "6,278"],
        ["2", "420", "7,200", "6,780", "0.857", "5,811"],
        ["3", "420", "7,200", "6,780", "0.794", "5,383"],
        ["合计", "15,720", "21,600", "5,880", "—", "3,012"],
    ], [2.2, 3.0, 3.0, 3.0, 3.5, 3.0])
add_para(t65._tbl, "基准NPV约3,012元；若把一次性收益300元计入第3年，NPV约3,250元。该结果对开发工时最敏感：工时增加30%时，NPV接近盈亏平衡；收益下降20%且工时增加15%时，NPV可能转负。因此结论应表述为“在课程场景的基准假设下可行”，而不是“任何情况下都赚钱”。")

# ---------- 第 7 章：法律与使用补充 ----------
p71 = find_p("表7-1 合规与风险检查")
add_para(p71, "法律可行性按四条线检查：个人信息处理、著作权与开源许可、网络与数据安全、学术诚信。系统只收集邮箱、昵称、密码哈希和协作内容，遵循最小必要；公开分享由用户主动创建，token 只存哈希，密码单独哈希并支持有效期/撤销；开源依赖保留 MIT/Apache/BSD 许可证和 NOTICE；报告引用标准、官方文档和竞品公开资料，不复制他人代码或图表。")
add_para(p71, "需要特别说明的是数据出境和备案：当前演示使用 Cloudflare workers.dev 和免费额度，不涉及大陆 ICP 备案；若改用自有域名和大陆服务器，需要按《网络安全法》《数据安全法》和 ICP 备案要求办理。若未来收集真实个人信息，还需补充隐私政策、告知同意、删除/导出机制和数据出境评估。课程演示使用虚构数据，因此这部分以“可控风险”处理，而不是宣称完全合规。")
p72 = find_p("系统交互接近主流在线文档")
add_para(p72, "使用可行性不只取决于界面是否像腾讯文档，还取决于用户能否在第一次使用时完成“登录—进入空间—编辑—分享”的闭环。项目组用5人试用检查了注册、邀请、编辑、评论、版本恢复和分享链接；主要障碍是权限概念和自动保存预期，而不是编辑器操作。缓解措施是把默认角色设为最小权限、在登录页提示自动保存、在分享面板显示密码和有效期。")
add_para(p72, "对教师和公开访客，系统只要求浏览器和链接/密码，不要求注册；对手机用户，表格采用横向滚动和吸顶工具栏，文档采用响应式排版。无障碍方面尚未做完整的 WCAG 审计，这是后续可改进项，不在本次课程交付的硬性验收范围内。")

# ---------- 第 8 章：结论与风险登记 ----------
p8 = find_p("• 结论：云合文档在技术、经济、操作、进度和社会因素上均可行")
# 替换最后三条 bullet 文本，保持样式
for p in doc.paragraphs:
    if p.text.startswith("• 下一步：完成测试与缺陷修复"):
        for r in p.runs: r.text = ""
        p.runs[0].text = "• 下一步：把已完成的多工作表、WebSocket 变更通知、异步服务端 PDF 纳入回归测试；补充国内访问方案和账号安全能力；按版本节奏修复缺陷，不再做高风险重构。"
    if p.text.startswith("• 风险控制：不改变当前技术路线"):
        for r in p.runs: r.text = ""
        p.runs[0].text = "• 风险控制：用版本恢复、R2/D1 备份、轮询回退和本地部署兜底；对平台配额、PDF 排队、网络不稳定设置明确的降级路径。"

add_para(p8, "综合评分4.3只代表“在课程约束下可行”，不代表系统已经达到生产级。若把它放进真实组织，至少还需要补齐账号生命周期、审计日志、数据备份演练、等保/隐私评估和容量压测；这些工作应作为产品化阶段的项目，而不是继续挤进12周课程。")
add_para(p8, "因此结论是“限定范围立即实施”：保留当前技术路线和已经验证的核心闭环，在课程剩余时间内完成回归、文档、演示和风险处置；对未实现的企业级能力明确说“不做”，避免用模糊承诺掩盖边界。")

t82 = add_table(find_p("• 风险控制："), "表8-2 主要风险登记",
    ["风险", "概率", "影响", "触发信号", "应对", "责任人"],
    [
        ["Cloudflare 免费额度/网络不稳定", "中", "高", "部署失败、延迟骤增", "本地部署/代理；提前录制演示", "组长"],
        ["PDF 渲染排队或失败", "中", "中", "job 长时间 queued/error", "异步重试、过期清理、浏览器打印兜底", "后端"],
        ["并发编辑冲突/数据丢失", "低", "高", "版本回退、用户报告", "Yjs 合并、版本快照、幂等更新", "后端"],
        ["进度延期", "中", "高", "关键路径超1周", "削减非核心功能，保权限/恢复", "组长"],
        ["权限绕过/分享泄露", "低", "高", "越权接口返回200", "服务端鉴权、回归测试、最小权限", "后端"],
        ["浏览器兼容/移动端布局", "中", "中", "表格横向溢出", "Chrome/Edge/Safari抽查，响应式修复", "前端"],
        ["团队成员学习成本", "中", "中", "Tiptap/Yjs 任务阻塞", "先做最小同步样例，结对评审", "全组"],
    ], [3.6, 1.0, 1.0, 3.4, 4.4, 1.4])

# ---------- 附录 ----------
def page_break_before(p):
    p.paragraph_format.page_break_before = True

hA = add_heading(t82._tbl, "附录A 用例规约与类职责", 1)
page_break_before(hA)
add_para(hA, "附录A把正文中的用例图和类图落到可核对的文字。用例规约用于测试设计，类职责表用于说明类图中的关键操作；两者都不替代正文的可行性论证。")
add_table(hA, "表A-1 核心用例规约",
    ["用例", "参与者", "前置条件", "主成功场景", "异常/分支", "后置条件"],
    [
        ["UC-01 协作编辑文档", "普通成员/编辑者", "已登录且属于该空间；文件未删除", "打开文档→加载 Yjs 状态→输入→生成增量→PUT /updates→广播→他人拉取合并", "401/403、超时、重复 update、WebSocket 断开", "内容持久化；版本号递增；他人可见"],
        ["UC-02 创建公开分享", "所有者/编辑者", "拥有文件写权限；文件未删除", "打开分享面板→选择有效期/密码→生成 token→复制链接→访客输入密码→只读打开", "密码错误、链接过期、撤销后访问", "share_links 记录哈希；访客只读"],
        ["UC-03 恢复历史版本", "所有者/编辑者", "存在可读版本快照", "打开版本列表→选择版本→预览差异→确认恢复→生成新版本", "版本不存在、并发编辑、权限不足", "当前内容回到目标版本；保留恢复记录"],
        ["UC-04 导出服务端 PDF", "所有者/编辑者", "文件存在且内容可读", "点击导出→创建 pdf_job→轮询状态→R2 取结果→下载", "队列满、渲染失败、任务过期", "任务 done 或 error；R2 临时对象按过期清理"],
    ], [3.0, 3.0, 3.2, 4.5, 3.5, 3.0])
add_table(hA, "表A-2 核心类职责与关键操作",
    ["类", "职责", "关键操作", "约束/关系"],
    [
        ["User / Session", "账号、登录状态", "register/login/logout/resolveSession", "1 User 对多 Session；密码只存 PBKDF2 哈希"],
        ["Workspace / Membership", "空间与成员角色", "invite/changeRole/removeMember", "1 Workspace 对多 Membership；角色枚举 owner/editor/viewer"],
        ["File", "文档/表格/附件统一元数据", "rename/move/trash/restore", "属于 Workspace；软删除；1 File 对多 Comment/ShareLink"],
        ["Document / DocumentUpdate", "文档内容与增量", "appendUpdate/readAfter/compact", "update_id 幂等；Yjs 二进制存 D1"],
        ["DocumentVersion", "历史快照", "create/list/restore", "1 Document 对多 Version；恢复生成新版本"],
        ["ShareLink", "公开只读访问", "create/verifyPassword/revoke", "token 哈希、密码哈希、有效期"],
        ["Sheet / SheetPage", "工作簿与工作表页", "addPage/rename/delete", "1 Sheet 对多 Page；旧表自动补 Sheet1"],
        ["SheetCell / SheetMerge", "单元格值与格式、合并", "batchWrite/applyStyle/merge", "按 page_id 前缀隔离；服务端校验数据验证"],
        ["PdfJob", "异步 PDF 任务", "enqueue/claim/complete/fail", "全局锁串行；最多3次；24h过期清理"],
        ["RealtimeHub", "WebSocket 广播", "connect/broadcast", "按 file_id 分房间；只广播 changed 信号"],
    ], [3.5, 4.2, 4.8, 5.0])

hB = add_heading(doc.tables[-1]._tbl, "附录B 需求追踪与风险登记", 1)
page_break_before(hB)
add_para(hB, "追踪矩阵把“需求—设计—实现—测试”串起来，答辩时可以用它说明每条需求不是停在文档里。风险登记表补充正文4.5节的定性描述，给出触发信号和责任人。")
add_table(hB, "表B-1 需求追踪矩阵",
    ["需求", "设计要求", "实现位置", "验证方法", "状态"],
    [
        ["账号/空间/角色", "三层权限；服务端校验", "auth/session/memberships", "接口越权测试", "已验证"],
        ["文档富文本编辑", "Tiptap 扩展；图片/表格", "docs 页面 + Worker", "双浏览器编辑/导出", "已验证"],
        ["文档增量协作", "Yjs + update_id 幂等", "document_updates", "并发/重试/断线", "已验证"],
        ["在线表格", "多工作表、公式、格式、合并", "sheets 页面 + D1", "样例表对 Excel", "已验证"],
        ["表格增强", "条件格式/验证/图表/透视", "sheet_pages JSON", "规则保存/非法值/图表渲染", "已验证"],
        ["评论/@/通知", "评论树 + 通知去重", "comments/notifications", "回复/@/未读", "已验证"],
        ["版本恢复", "快照 + 恢复生成新版本", "document_versions", "回滚/对比", "已验证"],
        ["公开分享", "token/密码/有效期/撤销", "share_links", "匿名窗口/过期/撤销", "已验证"],
        ["服务端 PDF", "异步 job + R2 + 轮询", "pdf_jobs + BROWSER", "并发/失败/过期", "已验证"],
        ["安全与合规", "PBKDF2/HttpOnly/Origin/最小化", "session/share/权限", "代码审查+接口测试", "基本具备"],
    ], [3.6, 4.2, 4.4, 4.0, 2.0])
add_table(hB, "表B-2 风险登记（补充）",
    ["风险", "概率", "影响", "应对"],
    [
        ["免费额度/网络中断", "中", "高", "本地部署/代理/录屏；提前演练"],
        ["PDF 任务积压", "中", "中", "串行锁+重试+过期清理；失败回退打印"],
        ["并发编辑冲突", "低", "高", "Yjs 合并、版本快照、幂等 update"],
        ["权限配置错误", "低", "高", "默认最小权限、服务端复检、回归用例"],
        ["进度延期", "中", "高", "削减非核心功能，保核心闭环"],
        ["学习曲线", "中", "中", "最小样例先行、结对评审"],
    ], [4.0, 1.2, 1.2, 8.0])

hC = add_heading(doc.tables[-1]._tbl, "附录C 测试与测量记录", 1)
page_break_before(hC)
add_para(hC, "以下数据来自项目组的本地/线上测试，环境为 Windows 11、Chrome/Edge 最近版本、校园网/家庭宽带。样本量小，数值用于可行性判断，不作为性能承诺。")
add_table(hC, "表C-1 关键指标测量",
    ["指标", "目标", "实测/观察", "结论"],
    [
        ["首屏/文档打开", "≤3 s", "约1.8—3.0 s（1 MB 文档）", "达到课程目标"],
        ["文档增量同步", "≤2 s", "双浏览器约0.7—1.0 s", "达到"],
        ["表格单元格变更", "≤2 s", "约0.65—1.0 s（WebSocket 通知）", "达到"],
        ["WebSocket 断线回退", "不丢数据", "关闭连接后回退1.5 s轮询", "可用"],
        ["PDF 导出", "可完成", "异步任务10—20 s；失败重试/清理", "可用，受配额"],
        ["Worker 产物", "可部署", "3.4 MB / gzip 1.01 MB", "在免费额度内"],
        ["接口回归", "核心通过", "文档/表格/分享/PDF 分组测试", "通过"],
        ["权限", "无越权", "查看者写入/公开链接过期", "通过"],
    ], [3.3, 3.0, 6.5, 3.0])
add_para(hC, "未覆盖的测试包括：50人以上并发、跨地域弱网、长时间浸泡、完整无障碍审计、主流浏览器全矩阵。它们被列为后续测试计划，不写成“已通过”。这也说明本报告的“可行”是课程范围内的可行。")

print("stage 2 inserted")
doc.save(OUT)
print("saved")
