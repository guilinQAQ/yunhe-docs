import docx, os, sys
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
doc=docx.Document(PATH)

def find_p(prefix):
    for p in doc.paragraphs:
        if p.text.strip().startswith(prefix): return p
    raise KeyError(prefix)

def set_cell(cell,text,size=9,bold=False):
    cell.text=""
    p=cell.paragraphs[0]; p.paragraph_format.space_after=Pt(0); p.paragraph_format.line_spacing=1.0
    r=p.add_run(str(text)); r.font.size=Pt(size); r.bold=bold; r.font.name="宋体"
    r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"),"宋体")

def shade(cell, color="E3F0E8"):
    tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement("w:shd"); shd.set(qn("w:fill"),color); tcPr.append(shd)

def add_table_after(anchor, rows, widths):
    tbl=doc.add_table(rows=1, cols=4); tbl.alignment=WD_TABLE_ALIGNMENT.CENTER; tbl.autofit=False
    for j,h in enumerate(["序号","用例名称","用例标识","重要性"]):
        c=tbl.rows[0].cells[j]; set_cell(c,h,9,True); shade(c)
    trPr=tbl.rows[0]._tr.get_or_add_trPr(); th=OxmlElement("w:tblHeader"); th.set(qn("w:val"),"true"); trPr.append(th)
    for row in rows:
        cells=tbl.add_row().cells
        for j,v in enumerate(row): set_cell(cells[j],v,9)
    for j,w in enumerate(widths):
        tbl.columns[j].width=Cm(w)
        for c in tbl.columns[j].cells: c.width=Cm(w)
    tblPr=tbl._tbl.tblPr; borders=OxmlElement("w:tblBorders")
    for edge in ("top","left","bottom","right","insideH","insideV"):
        e=OxmlElement(f"w:{edge}"); e.set(qn("w:val"),"single"); e.set(qn("w:sz"),"4"); e.set(qn("w:color"),"A9BEB0"); borders.append(e)
    tblPr.append(borders)
    anchor.addnext(tbl._tbl)
    return tbl

# 1. 团队分工说明（放在项目概览表后）
team_para=doc.add_paragraph(style="Normal")
team_para.paragraph_format.line_spacing=1.22
team_para.paragraph_format.space_before=Pt(2)
team_para.paragraph_format.space_after=Pt(4)
team_para.paragraph_format.first_line_indent=Cm(0.74)
team_para.add_run("团队分工按实际开发职责记录：杨俊逸负责总体架构、可行性论证、部署与整合；金果负责文档编辑器、协作与版本；吴浩楠负责表格、公式与多工作表；彭星浩负责后端权限、分享、PDF 与测试；杨羿负责前端交互、移动端与回归验证。后面各节标题后的姓名为该节主要执笔/负责人；出现两个姓名表示该节由两人共同完成，排名不分先后。")
doc.tables[1]._tbl.addnext(team_para._p)

# 2. 用“用例需求重要性”替换原 4-2 UML 清单表
cap=find_p("表4-2 UML 图清单")
old=cap._p.getnext()
while old is not None and old.tag!=qn("w:tbl"):
    old=old.getnext()
if old is None: raise RuntimeError("table 4-2 not found")
rows=[
 ["1","登录/注册","UC-UserLogin","外围"],
 ["2","编辑文档","UC-EditDocument","核心"],
 ["3","编辑表格","UC-EditSheet","核心"],
 ["4","多人协作","UC-Collaborate","核心"],
 ["5","历史版本恢复","UC-RestoreVersion","核心"],
 ["6","公开分享访问","UC-ShareFile","核心"],
 ["7","评论与@提及","UC-Comment","外围"],
 ["8","空间与成员管理","UC-ManageWorkspace","外围"],
 ["9","搜索/导入导出","UC-SearchExport","外围"],
 ["10","系统设置/回收站","UC-SystemSettings","外围"],
]
newtbl=add_table_after(cap._p,rows,[1.5,5.0,4.8,3.0])
old.getparent().remove(old)
# 改表题
for r in cap.runs: r.text=""
cap.add_run("表4-2 用例需求重要性")
for r in cap.runs:
    r.font.size=Pt(9); r.font.name="宋体"; r._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"),"宋体"); r.font.color.rgb=RGBColor(90,105,96)
cap.alignment=WD_ALIGN_PARAGRAPH.CENTER

# 3. 修正正文里对表4-2的说明
for p in doc.paragraphs:
    if "表4-2 只保留 UML 图索引" in p.text:
        for r in p.runs: r.text=""
        p.runs[0].text="表4-2按“核心/外围”给出用例需求重要性；详细用例规约见附录A表A-1，类图与ER图见图4-5～4-8。"
        break

# 4. 小标题后标注负责人
owners={
 "1.1编写目的":"杨俊逸","1.2背景":"杨俊逸","1.3定义":"杨俊逸","1.4参考资料":"杨俊逸",
 "2.1要求":"杨俊逸","2.2目标":"杨俊逸","2.3条件、假定和限制":"杨俊逸","2.4进行可行性研究的方法":"杨俊逸","2.5评价尺度":"杨俊逸",
 "3.1处理流程和数据流程":"金果","3.2工作负荷":"杨羿","3.3费用开支":"杨俊逸","3.4人员":"杨羿","3.5设备":"彭星浩","3.6局限性":"金果",
 "4.1对所建议系统的说明":"杨俊逸","4.2处理流程和数据流程":"金果、吴浩楠","4.3改进之处":"金果","4.4影响":"杨羿",
 "4.4.1对设备的影响":"杨羿","4.4.2对软件的影响":"杨羿","4.4.3对用户单位机构的影响":"杨俊逸","4.4.4对系统运行过程的影响":"彭星浩","4.4.5对开发的影响":"吴浩楠","4.4.6对地点和设施的影响":"杨羿","4.4.7对经费开支的影响":"杨俊逸",
 "4.5局限性":"彭星浩","4.6技术条件方面的可行性":"彭星浩",
 "5.1可选择的系统方案1：直接使用SaaS":"杨俊逸","5.2可选择的系统方案2：自建服务器 + 开源组件":"杨俊逸","5.3可选择的系统方案3：Serverless 自研（本项目）":"杨俊逸",
 "6.1支出":"杨俊逸","6.1.1基本建设投资":"杨俊逸","6.1.2其他一次性支出":"杨俊逸","6.1.3非一次性支出":"杨俊逸",
 "6.2收益":"杨俊逸","6.2.1一次性收益":"杨俊逸","6.2.2非一次性收益":"杨俊逸","6.2.3不可定量的收益":"杨俊逸",
 "6.3收益／投资比":"杨俊逸","6.4投资回收周期":"杨俊逸","6.5敏感性分析":"杨俊逸",
 "7.1法律方面的可行性":"彭星浩","7.2使用方面的可行性":"杨羿",
 "附录A 用例规约与类职责":"金果、吴浩楠","附录B 需求追踪与风险登记":"彭星浩","附录C 测试与测量记录":"杨羿",
}
changed=[]
for p in doc.paragraphs:
    if p.style.name in ("Heading 2","Heading 3") or p.style.name=="Heading 1":
        text=p.text.strip()
        if text in owners and "（" not in text:
            p.add_run("（"+owners[text]+"）")
            changed.append(text)
print("marked headings",len(changed))
doc.save(PATH)
print("saved")
