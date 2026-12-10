import docx, sys
from docx.oxml.ns import qn
sys.stdout.reconfigure(encoding='utf-8')
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_最终版.docx"
d=docx.Document(p)
print("sections",len(d.sections))
for i,s in enumerate(d.sections):
    print("S",i,"start",s.start_type,"page",s.page_width,s.page_height,"margins",s.left_margin,s.right_margin,s.top_margin,s.bottom_margin,"header",s.header.is_linked_to_previous,"footer",s.footer.is_linked_to_previous)
for i,para in enumerate(d.paragraphs):
    if para._p.pPr is not None and para._p.pPr.find(qn('w:sectPr')) is not None:
        print("SECTPR paragraph",i,repr(para.text[:80]))
    if 60<=i<=70:
        print(i,para.style.name,repr(para.text[:100]))
