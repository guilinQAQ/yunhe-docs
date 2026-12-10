import docx, subprocess, re, sys, os
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
DOCX=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
PDF=os.path.join(BASE,"云合文档可行性研究报告_修订版.pdf")
d=docx.Document(DOCX)
headings=[p for p in d.paragraphs if p.style.name in ("Heading 1","Heading 2","Heading 3")]
text=subprocess.run(["pdftotext.exe","-layout",PDF,"-"],capture_output=True,text=True,encoding="utf-8",errors="replace").stdout
pages=text.split("\f")
norm=lambda s: re.sub(r"\s+","",s)
npages=[norm(x) for x in pages]
body_start=next(i for i,x in enumerate(npages) if "可行性研究报告" in x and "1.1编写目的" in x)
print("body_start_pdf",body_start+1,"pages",len(pages))
for h in headings:
    target=norm(h.text)
    found=None
    for i in range(body_start,len(npages)):
        if target and target in npages[i]:
            found=i+1; break
    if not found:
        short=target[:12]
        for i in range(body_start,len(npages)):
            if short and short in npages[i]: found=i+1; break
    print(found, h.style.name, h.text.strip())
