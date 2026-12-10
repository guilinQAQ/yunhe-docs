import docx,sys
from docx.oxml.ns import qn
sys.stdout.reconfigure(encoding='utf-8')
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_终稿_分工调整版.docx"
d=docx.Document(p)
for i,para in enumerate(d.paragraphs[:30]):
    print(f"\nP{i:03d} style={para.style.name} align={para.alignment} text={para.text!r}")
    pf=para.paragraph_format
    print("  first_indent",pf.first_line_indent,"left",pf.left_indent,"line",pf.line_spacing,"tabs",[(t.position.cm if t.position else None,t.alignment,t.leader) for t in pf.tab_stops])
    for j,r in enumerate(para.runs):
        print(f"  R{j}: {r.text!r} underline={r.underline} bold={r.bold} font={r.font.name} size={r.font.size} east={r._element.rPr.rFonts.get(qn('w:eastAsia')) if r._element.rPr is not None and r._element.rPr.rFonts is not None else None}")
