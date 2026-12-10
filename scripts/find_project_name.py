import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_终稿_目录无姓名.docx")
for i,p in enumerate(d.paragraphs):
    if "云合文档" in p.text:
        print(i,repr(p.text[:300]))
for ti,t in enumerate(d.tables):
    for r in t.rows:
        text=" | ".join(c.text for c in r.cells)
        if "云合文档" in text: print("TABLE",ti,repr(text[:300]))
