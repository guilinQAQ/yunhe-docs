import docx, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
d=docx.Document(PATH)
# 封面不显示页码
d.sections[0].different_first_page_header_footer = True
for p in d.sections[0].first_page_footer.paragraphs:
    for r in p.runs: r.text=""
# 附录 A-2 单独起页，减少续页只留三行的观感
for p in d.paragraphs:
    if p.text.strip().startswith("表A-2"):
        p.paragraph_format.page_break_before = True
        break
d.save(PATH)
print("polished")
