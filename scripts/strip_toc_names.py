import docx, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
SRC=os.path.join(BASE,"云合文档可行性研究报告_终稿_封面修正版.docx")
OUT=os.path.join(BASE,"云合文档可行性研究报告_终稿_目录无姓名.docx")
MEMBERS=["杨俊逸","金果","吴浩楠","彭星浩","杨羿"]

def strip_names(value):
    text=value.strip()
    while text.endswith("）"):
        idx=text.rfind("（")
        if idx<0: break
        inside=text[idx+1:-1]
        if any(name in inside for name in MEMBERS):
            text=text[:idx].rstrip()
        else:
            break
    return text

doc=docx.Document(SRC)
changed=0
for p in doc.paragraphs:
    if not p.style.name.startswith("toc "): continue
    full=p.text
    if "\t" in full:
        title,page=full.split("\t",1)
        new_title=strip_names(title)
        if new_title!=title:
            if len(p.runs)>=2:
                p.runs[0].text=new_title
                # 保留第二段（制表符+页码）
            else:
                for r in p.runs: r.text=""
                p.add_run(new_title)
                p.add_run("\t"+page)
            changed+=1
print("changed toc entries",changed)
doc.save(OUT)
print("saved",OUT)
