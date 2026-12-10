import docx, os, sys
sys.stdout.reconfigure(encoding='utf-8')
BASE=r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report"
PATH=os.path.join(BASE,"云合文档可行性研究报告_修改中.docx")
SRC=os.path.join(BASE,"云合文档可行性研究报告_终稿.docx")
doc=docx.Document(SRC)
members=["杨俊逸","金果","吴浩楠","彭星浩","杨羿"]

def strip_owner(text):
    value=text.strip()
    while value.endswith("）"):
        idx=value.rfind("（")
        if idx<0: break
        inside=value[idx+1:-1]
        if any(name in inside for name in members):
            value=value[:idx].rstrip()
        else:
            break
    return value

owners={
"1.1编写目的":"杨俊逸","1.2背景":"杨俊逸","1.3定义":"杨俊逸","1.4参考资料":"杨俊逸",
"2.1要求":"杨俊逸","2.2目标":"杨俊逸","2.3条件、假定和限制":"杨俊逸","2.4进行可行性研究的方法":"杨俊逸","2.5评价尺度":"杨俊逸",
"3.1处理流程和数据流程":"金果","3.2工作负荷":"金果","3.3费用开支":"金果","3.4人员":"金果","3.5设备":"金果","3.6局限性":"金果",
"4.1对所建议系统的说明":"杨俊逸","4.2处理流程和数据流程":"金果","4.3改进之处":"金果","4.4影响":"吴浩楠",
"4.4.1对设备的影响":"吴浩楠","4.4.2对软件的影响":"吴浩楠","4.4.3对用户单位机构的影响":"吴浩楠","4.4.4对系统运行过程的影响":"吴浩楠","4.4.5对开发的影响":"吴浩楠","4.4.6对地点和设施的影响":"吴浩楠","4.4.7对经费开支的影响":"吴浩楠",
"4.5局限性":"吴浩楠","4.6技术条件方面的可行性":"吴浩楠",
"5.1可选择的系统方案1：直接使用SaaS":"彭星浩","5.2可选择的系统方案2：自建服务器 + 开源组件":"彭星浩","5.3可选择的系统方案3：Serverless 自研（本项目）":"彭星浩",
"6.1支出":"彭星浩","6.1.1基本建设投资":"彭星浩","6.1.2其他一次性支出":"彭星浩","6.1.3非一次性支出":"彭星浩",
"6.2收益":"杨羿","6.2.1一次性收益":"杨羿","6.2.2非一次性收益":"杨羿","6.2.3不可定量的收益":"杨羿",
"6.3收益／投资比":"杨羿","6.4投资回收周期":"杨羿","6.5敏感性分析":"杨羿",
"7.1法律方面的可行性":"彭星浩","7.2使用方面的可行性":"杨羿",
"附录A 用例规约与类职责":"金果","附录B 需求追踪与风险登记":"彭星浩","附录C 测试与测量记录":"杨羿",
}
counts={name:0 for name in members}
for p in doc.paragraphs:
    if p.style.name in ("Heading 1","Heading 2","Heading 3"):
        base=strip_owner(p.text)
        if base in owners:
            # 重建标题文本，保留样式
            for r in p.runs: r.text=""
            p.add_run(base+"（"+owners[base]+"）")
            counts[owners[base]]+=1
print("counts",counts)
# 更新团队分工说明
for p in doc.paragraphs:
    if p.text.strip().startswith("团队分工按实际开发职责记录"):
        for r in p.runs: r.text=""
        p.runs[0].text="团队分工按报告撰写与模块责任整理：杨俊逸负责总体架构、可行性论证、第1—2章和4.1；金果负责现有系统调研、第3章、4.2/4.3和附录A；吴浩楠负责表格与数据能力，并承担4.4影响、4.5局限和4.6技术条件的论证；彭星浩负责权限、分享、PDF与测试，并承担第5章、6.1和7.1；杨羿负责前端、移动端与回归验证，并承担6.2—6.5、7.2和附录C。标题后的姓名为该节主要执笔/负责人；两个姓名表示共同完成，排名不分先后。"
        print("team paragraph updated")
        break
doc.save(PATH)
print("saved",PATH)
