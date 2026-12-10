import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx"
d=docx.Document(p)
print("paras",len(d.paragraphs),"tables",len(d.tables),"images",len(d.inline_shapes))
for i,x in enumerate(d.paragraphs):
    if x.style.name.startswith("Heading"):
        print(i,x.style.name,x.text.strip())
