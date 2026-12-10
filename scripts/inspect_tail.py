import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx")
for i,p in enumerate(d.paragraphs):
    if 245 <= i <= 332:
        print(i,p.style.name,repr(p.text[:160]))
