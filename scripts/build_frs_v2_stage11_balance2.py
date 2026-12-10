import docx, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
SRC=os.path.join(BASE,"云合文档可行性研究报告_修改中.docx")
OUT=os.path.join(BASE,"云合文档可行性研究报告_修改中2.docx")
doc=docx.Document(SRC)
for p in doc.paragraphs:
    if p.style.name in ("Heading 2","Heading 3"):
        text=p.text.strip()
        if text.startswith("4.1对所建议系统的说明"):
            for r in p.runs: r.text=""
            p.add_run("4.1对所建议系统的说明（吴浩楠）")
        elif text.startswith("4.4.7对经费开支的影响"):
            for r in p.runs: r.text=""
            p.add_run("4.4.7对经费开支的影响（彭星浩）")
for p in doc.paragraphs:
    if p.text.strip().startswith("团队分工按报告撰写与模块责任整理"):
        for r in p.runs: r.text=""
        p.runs[0].text="团队分工按报告撰写与模块责任整理：杨俊逸负责总体方案、可行性论证、第1—2章、全文统稿与部署整合；金果负责现有系统调研、第3章、4.2/4.3和附录A；吴浩楠负责系统总体说明、数据模型、表格与数据能力，并承担4.4影响、4.5局限和4.6技术条件论证；彭星浩负责权限、分享、PDF与测试，并承担4.4.7、第5章、6.1和7.1；杨羿负责前端、移动端与回归验证，并承担6.2—6.5、7.2和附录C。标题后的姓名为该节主要执笔/负责人；两个姓名表示共同完成，排名不分先后。"
        print("team updated")
        break
# 统计
from collections import Counter
c=Counter()
for p in doc.paragraphs:
    if p.style.name in ("Heading 1","Heading 2","Heading 3"):
        for n in ["杨俊逸","金果","吴浩楠","彭星浩","杨羿"]:
            if "（"+n in p.text or "、"+n in p.text: c[n]+=1
print(c)
doc.save(OUT)
print("saved",OUT)
