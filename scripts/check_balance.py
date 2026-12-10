import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修改中.docx")
from collections import Counter
c=Counter()
for p in d.paragraphs:
    if p.style.name in ("Heading 1","Heading 2","Heading 3"):
        for n in ["杨俊逸","金果","吴浩楠","彭星浩","杨羿"]:
            if "（"+n in p.text or "、"+n in p.text: c[n]+=1
print(c)
for p in d.paragraphs:
    if p.style.name=="Heading 2" and (p.text.startswith("4.1") or p.text.startswith("4.2") or p.text.startswith("5.3") or p.text.startswith("6.1")): print(p.text)
    if p.text.startswith("团队分工"): print(p.text)
