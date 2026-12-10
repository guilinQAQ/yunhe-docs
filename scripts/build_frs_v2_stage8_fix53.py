import docx,os,sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
d=docx.Document(PATH)
for p in d.paragraphs:
    if p.style.name=="Heading 2" and p.text.strip().startswith("5.3可选择的系统方案3") and "杨俊逸" not in p.text:
        p.add_run("（杨俊逸）")
        print("fixed",p.text)
d.save(PATH)
