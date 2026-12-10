import docx,subprocess,re,sys,os
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
DOCX=os.path.join(BASE,"多人协作式在线文档系统（云合文档）可行性研究报告_终稿.docx")
PDF=os.path.join(BASE,"多人协作式在线文档系统（云合文档）可行性研究报告_终稿.pdf")
d=docx.Document(DOCX)
MEMBERS=["杨俊逸","金果","吴浩楠","彭星浩","杨羿"]
def strip_names(s):
    v=s.strip()
    while v.endswith("）"):
        i=v.rfind("（")
        if i<0: break
        if any(n in v[i+1:-1] for n in MEMBERS): v=v[:i].rstrip()
        else: break
    return v
headings=[strip_names(p.text) for p in d.paragraphs if p.style.name in ("Heading 1","Heading 2","Heading 3")]
text=subprocess.run(["pdftotext.exe","-layout",PDF,"-"],capture_output=True,text=True,encoding="utf-8",errors="replace").stdout
pages=text.split("\f"); norm=lambda s: re.sub(r"\s+","",s); npages=[norm(x) for x in pages]
body=next(i for i,x in enumerate(npages) if "可行性研究报告" in x and "1.1编写目的" in x)
page_map={}
for h in headings:
    t=norm(h); found=None
    for i in range(body,len(npages)):
        if t and t in npages[i]: found=i; break
    if found is None:
        for i in range(body,len(npages)):
            if t[:12] and t[:12] in npages[i]: found=i; break
    if found is not None: page_map[t]=found-body+1
mismatch=[]
for p in d.paragraphs:
    if not p.style.name.startswith("toc "): continue
    title,page=p.text.split("\t",1) if "\t" in p.text else (p.text,"")
    actual=page_map.get(norm(title))
    if actual is not None and str(actual)!=page.strip():
        mismatch.append((title,page.strip(),actual))
print("body_start",body+1,"mapped",len(page_map),"mismatch",len(mismatch))
for x in mismatch[:12]: print(x)
