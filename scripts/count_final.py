import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_终稿.docx")
print(len(d.paragraphs),len(d.tables),len(d.inline_shapes))
