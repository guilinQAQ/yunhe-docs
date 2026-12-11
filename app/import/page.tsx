import ImportForm from "./ImportForm";
import "./import.css";

export const metadata = { title: "导入 Word 文档 · 云合文档" };

export default function ImportPage() {
  return <main className="import-page">
    <section className="import-shell">
      <p className="import-eyebrow">IMPORT · WORD</p>
      <h1>把 Word 文档变成在线文档</h1>
      <p className="import-lead">上传 .docx，云合会保留标题、段落、列表、引用与表格，生成一篇可以立即协作编辑的在线文档。图片会在导入时跳过并给出提示，可在导入后重新插入。</p>
      <ImportForm />
    </section>
    <footer className="import-footer">云合文档 · 本地预览，文件不会上传到互联网</footer>
  </main>;
}
