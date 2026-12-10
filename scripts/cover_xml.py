import docx,sys
from docx.oxml.ns import qn
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_终稿_分工调整版.docx")
for i in range(11,21):
    p=d.paragraphs[i]
    print("\nP",i,"text",repr(p.text))
    print("pPr",p._p.pPr.xml if p._p.pPr is not None else None)
    for j,r in enumerate(p.runs):
        u=r._element.rPr.find(qn('w:u')) if r._element.rPr is not None else None
        print(" R",j,repr(r.text),"u",None if u is None else u.get(qn('w:val')),"color",u.get(qn('w:color')) if u is not None else None)
