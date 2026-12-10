import docx,sys
sys.stdout.reconfigure(encoding='utf-8')
d=docx.Document(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_修订版.docx")
for i,s in enumerate(d.sections):
    print("section",i,"linked",s.footer.is_linked_to_previous,"different_first",s.different_first_page_header_footer)
    print(" footer text",repr(" | ".join(p.text for p in s.footer.paragraphs)))
    print(" first footer text",repr(" | ".join(p.text for p in s.first_page_footer.paragraphs)))
