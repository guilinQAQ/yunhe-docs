import docx,os,sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
d=docx.Document(PATH)
changed=0
for p in d.paragraphs:
    text=p.text
    if "表4-2" in text and "UML" in text and "只保留" in text:
        for r in p.runs: r.text=""
        if p.runs:
            p.runs[0].text="表4-2按“核心/外围”给出用例需求重要性，图4-4～4-8的用例、类与ER关系仍按图题注说明；详细用例规约见附录A表A-1。"
        else:
            p.add_run("表4-2按“核心/外围”给出用例需求重要性，图4-4～4-8的用例、类与ER关系仍按图题注说明；详细用例规约见附录A表A-1。")
        changed+=1
print("changed",changed)
d.save(PATH)
