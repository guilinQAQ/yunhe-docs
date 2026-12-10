import docx,os,sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修订版.docx")
d=docx.Document(PATH)
for p in d.paragraphs:
    if p.text.strip().startswith("为避免用例图停留在"):
        for r in p.runs: r.text=""
        p.runs[0].text="为避免用例图停留在“功能清单”，附录A表A-1给出4个核心用例的规约：协作编辑、公开分享、版本恢复、异步PDF导出。每条规约包含前置条件、主成功场景、异常分支和后置条件；这些内容同时作为测试用例设计依据。表4-2按“核心/外围”给出用例需求重要性，图4-4～4-8的用例、类与ER关系仍按图题注说明。"
        print("fixed")
        break
d.save(PATH)
