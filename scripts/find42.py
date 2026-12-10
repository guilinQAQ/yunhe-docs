import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx")
for i,p in enumerate(d.paragraphs):
    if "表" in p.text and ("UML" in p.text or "表4-2" in p.text):
        print(i,repr(p.text[:500]))
