import ImportForm from "./ImportForm";
import "./import.css";

export const metadata = { title: "导入文档 · 云合文档" };

export default function ImportPage() {
  return <main className="import-page">
    <section className="import-shell">
      <p className="import-eyebrow">导入 · WORD / MARKDOWN / TXT</p>
      <h1>把已有文稿变成在线文档</h1>
      <p className="import-lead">支持 Word（.docx）、Markdown（.md / .markdown）和纯文本（.txt）。云合会尽量保留标题、段落、列表、引用、任务清单与表格，生成一篇可以立即编辑的在线文档；图片和无法还原的排版会跳过并给出提示。</p>
      <ImportForm />
    </section>
    <footer className="import-footer">云合文档 · 本地预览，文件不会上传到互联网</footer>
  </main>;
}
