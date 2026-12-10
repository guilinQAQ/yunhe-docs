import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx")
print("paras",len(d.paragraphs),"tables",len(d.tables),"images",len(d.inline_shapes))
for i,p in enumerate(d.paragraphs):
    if 235 <= i <= 275:
        print(i,p.style.name,repr(p.text[:150]))
