import docx
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_最终版.docx"
d=docx.Document(p)
print('paras',len(d.paragraphs),'tables',len(d.tables),'sections',len(d.sections),'images',len(d.inline_shapes))
print('headings:')
for x in d.paragraphs:
    if x.style.name.startswith('Heading'):
        print(x.style.name, x.text.strip())
