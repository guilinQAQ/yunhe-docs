import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx")
print("paras",len(d.paragraphs),"tables",len(d.tables))
for i,p in enumerate(d.paragraphs):
    if p.style.name in ("Heading 1","Heading 2","Heading 3"):
        print(i,p.style.name,p.text.strip())
print("--- team/usecase refs ---")
for i,p in enumerate(d.paragraphs):
    if "团队分工" in p.text or "表4-2" in p.text or "用例需求重要性" in p.text:
        print(i,repr(p.text[:400]))
