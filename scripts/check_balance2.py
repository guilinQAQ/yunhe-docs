import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修改中2.docx")
for p in d.paragraphs:
    if p.style.name in ("Heading 2","Heading 3") and (p.text.startswith("4.1") or p.text.startswith("4.4.7") or p.text.startswith("5.3") or p.text.startswith("6.1")):
        print(p.text)
    if p.text.startswith("团队分工"): print(p.text)
for p in d.paragraphs:
    if p.style.name.startswith("toc") and p.text.startswith("4.1"): print("TOC",p.text)
