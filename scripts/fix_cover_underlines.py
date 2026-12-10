import docx, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_终稿_分工调整版.docx")
d=docx.Document(PATH)
changed=0
for para in d.paragraphs[11:16]:
    for run in para.runs:
        if run.text == "__":
            run.text = "  "   # 保留下划线空格，不再叠加字面下划线
            changed+=1
print("replaced",changed)
d.save(PATH)
