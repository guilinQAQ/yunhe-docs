import docx, os, sys
from docx.shared import Pt
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
SRC=os.path.join(BASE,"云合文档可行性研究报告_终稿_目录无姓名.docx")
OUT=os.path.join(BASE,"多人协作式在线文档系统（云合文档）可行性研究报告_终稿.docx")
OLD="云合文档（Yunhe Docs）"
NEW="多人协作式在线文档系统（云合文档）"
d=docx.Document(SRC)
changed=0
# 标题页与正文段落
for p in d.paragraphs:
    for r in p.runs:
        if OLD in r.text:
            r.text=r.text.replace(OLD,NEW)
            changed+=1
# 表格里的产品名称
for t in d.tables:
    for row in t.rows:
        for cell in row.cells:
            for p in cell.paragraphs:
                for r in p.runs:
                    if OLD in r.text:
                        r.text=r.text.replace(OLD,NEW)
                        changed+=1
print("replaced",changed)
d.save(OUT)
print("saved",OUT)
