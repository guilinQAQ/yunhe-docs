import docx, os, sys
from docx.oxml.ns import qn
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
d=docx.Document(PATH)
cap=None
for p in d.paragraphs:
    if p.text.strip().startswith("表8-2"):
        cap=p; break
if cap is None:
    print("no table 8-2"); sys.exit(0)
nxt=cap._p.getnext()
if nxt is not None and nxt.tag==qn("w:tbl"):
    nxt.getparent().remove(nxt)
cap._p.getparent().remove(cap._p)
print("removed duplicate risk table 8-2")
d.save(PATH)
