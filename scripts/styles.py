import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_最终版.docx")
for name in ['Normal','Heading 1','Heading 2','Heading 3','toc 1','toc 2','toc 3','Caption']:
    try:
        s=d.styles[name]
        f=s.font
        print(name,'font',f.name,f.size,'bold',f.bold,'color',f.color.rgb if f.color and f.color.rgb else None)
    except Exception as e: print(name,e)
for i,p in enumerate(d.paragraphs[:90]):
    if p.style.name in ('Normal','Heading 1','Heading 2') and p.text.strip():
        print(i,p.style.name,repr(p.text[:50]),'indent',p.paragraph_format.first_line_indent,'line',p.paragraph_format.line_spacing,'space',p.paragraph_format.space_before,p.paragraph_format.space_after)
