import docx, subprocess, re, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
DOCX=os.path.join(BASE,"云合文档可行性研究报告_修改中2.docx")
PDF=os.path.join(BASE,"云合文档可行性研究报告_修改中2.pdf")
d=docx.Document(DOCX)
headings=[p for p in d.paragraphs if p.style.name in ("Heading 1","Heading 2","Heading 3")]
text=subprocess.run(["pdftotext.exe","-layout",PDF,"-"],capture_output=True,text=True,encoding="utf-8",errors="replace").stdout
pages=text.split("\f")
norm=lambda s: re.sub(r"\s+","",s)
npages=[norm(x) for x in pages]
body_start=next(i for i,x in enumerate(npages) if "可行性研究报告" in x and "1.1编写目的" in x)
page_map={}
for h in headings:
    target=norm(h.text)
    found=None
    for i in range(body_start,len(npages)):
        if target and target in npages[i]: found=i; break
    if found is None:
        short=target[:12]
        for i in range(body_start,len(npages)):
            if short and short in npages[i]: found=i; break
    if found is not None: page_map[target]=found-body_start+1
print("body_start",body_start+1,"mapped",len(page_map))
missing=[]
for p in d.paragraphs:
    if not p.style.name.startswith("toc "): continue
    title=p.text.split("\t")[0].strip()
    key=norm(title)
    page=page_map.get(key)
    if page is None: missing.append(title); continue
    if len(p.runs)>=2:
        p.runs[-1].text="\t"+str(page)
    else:
        p.add_run("\t"+str(page))
print("missing",missing)
d.save(DOCX)
print("saved")
