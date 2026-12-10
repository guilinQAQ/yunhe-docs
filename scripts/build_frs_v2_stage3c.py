import docx, os, sys
from docx.shared import Pt, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml.ns import qn

sys.stdout.reconfigure(encoding='utf-8')
BASE = r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH = os.path.join(BASE, "云合文档可行性研究报告_修改中2.docx")
doc = docx.Document(PATH)
body = doc.element.body

def find_p(prefix):
    for p in doc.paragraphs:
        if p.text.strip().startswith(prefix):
            return p
    raise KeyError(prefix)

def add_para(anchor, text):
    p = doc.add_paragraph(style="Normal")
    p.paragraph_format.line_spacing = 1.22
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.first_line_indent = Cm(0.74)
    p.add_run(text)
    (anchor._p if hasattr(anchor, "_p") else anchor).addnext(p._p)
    return p

def add_heading(anchor, text, level):
    p = doc.add_paragraph(style=f"Heading {level}")
    p.add_run(text)
    (anchor._p if hasattr(anchor, "_p") else anchor).addnext(p._p)
    return p

# 1. 清除 TOC 区域里被误插入的内容，只保留分节符
toc_head = find_p("目  录")
body_title = find_p("可行性研究报告")
children = list(body)
start = children.index(toc_head._p)
end = children.index(body_title._p)
removed = 0
for child in children[start + 1:end]:
    if child.tag == qn("w:p"):
        sect = child.find(qn("w:pPr"))
        if sect is not None and sect.find(qn("w:sectPr")) is not None:
            continue
    body.remove(child); removed += 1
print("removed TOC debris", removed)

# 6.1.1/6.2.1 已由 stage2 正确插入，无需重复

# 3. 重建目录
for p in list(doc.paragraphs):
    if p.style.name.startswith("toc "):
        p._p.getparent().remove(p._p)

headings = [p for p in doc.paragraphs if p.style.name in ("Heading 1", "Heading 2", "Heading 3")]
print("toc entries", len(headings))
anchor = toc_head
for h in headings:
    level = int(h.style.name.split()[-1])
    p = doc.add_paragraph(style=f"toc {level}")
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.tab_stops.add_tab_stop(Cm(14.55), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
    r = p.add_run(h.text.strip())
    r.font.size = Pt(8.5)
    r.font.name = "宋体"
    r._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), "宋体")
    p.add_run("\t00")
    (anchor._p if hasattr(anchor, "_p") else anchor).addnext(p._p)
    anchor = p

doc.save(PATH)
print("saved", PATH)
