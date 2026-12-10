import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_最终版.docx"
d=docx.Document(p)
for ti,t in enumerate(d.tables):
    print(f"\n=== TABLE {ti} rows={len(t.rows)} cols={len(t.columns)} ===")
    for row in t.rows:
        print(" | ".join(c.text.replace("\n"," ").strip() for c in row.cells))
