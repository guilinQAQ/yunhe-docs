import docx, json, sys
sys.stdout.reconfigure(encoding='utf-8')
p=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\云合文档可行性研究报告_最终版.docx"
d=docx.Document(p)
out=[]
for i,para in enumerate(d.paragraphs):
    text=para.text.strip()
    if text:
        out.append(f"P{i:03d} [{para.style.name}] {text}")
open(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\final_text_dump.txt","w",encoding="utf-8").write("\n".join(out))
print("wrote",len(out))
