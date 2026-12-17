"use client";
import { useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, FileText, FileUp, LoaderCircle, TriangleAlert } from "lucide-react";
import { versionText } from "../docs/version-utils";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_JSON_CHARS = 190_000;

type Stats = { paragraphs: number; headings: number; listItems: number; chars: number };
type ImportKind = "word" | "markdown" | "text";

function summarize(json: unknown): Stats {
  const stats: Stats = { paragraphs: 0, headings: 0, listItems: 0, chars: 0 };
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const item = node as { type?: string; text?: string; content?: unknown[] };
    if (item.type === "text" && typeof item.text === "string") stats.chars += item.text.replace(/\s/g, "").length;
    if (item.type === "paragraph") stats.paragraphs += 1;
    if (item.type === "heading") stats.headings += 1;
    if (item.type === "listItem" || item.type === "taskItem") stats.listItems += 1;
    for (const child of Array.isArray(item.content) ? item.content : []) walk(child);
  };
  walk(json);
  return stats;
}

export default function ImportForm() {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<ImportKind>("word");
  const [name, setName] = useState("");
  const [content, setContent] = useState<unknown>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [preview, setPreview] = useState("");
  const [warnings, setWarnings] = useState(0);
  const [skipped, setSkipped] = useState({ tables: 0, images: 0 });
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  async function choose(selected: File | null | undefined) {
    if (!selected) return;
    setError("");
    const extension = /\.([^.]+)$/.exec(selected.name.toLowerCase())?.[1] || "";
    const nextKind: ImportKind | null = extension === "docx" ? "word" : extension === "md" || extension === "markdown" ? "markdown" : extension === "txt" ? "text" : null;
    if (!nextKind) { setError("请选择 .docx、.md、.markdown 或 .txt 文件（旧版 .doc 需先另存为 .docx）。"); return; }
    if (nextKind === "word" && selected.size > MAX_FILE_BYTES) { setError("Word 文件超过 20 MB，请先在 Word 中拆分后再导入。"); return; }
    if (nextKind !== "word" && selected.size > MAX_TEXT_FILE_BYTES) { setError("文本文件超过 2 MB，请拆分为较小文件后再导入。"); return; }
    setFile(selected);
    setKind(nextKind);
    setName(selected.name.replace(/\.(docx|md|markdown|txt)$/i, "").slice(0, 180) || "导入的文档");
    setContent(null); setStats(null); setPreview(""); setWarnings(0); setSkipped({ tables: 0, images: 0 }); setBusy(true);
    try {
      if (nextKind !== "word") {
        const text = await selected.text();
        const importer = await import("./markdown-import");
        const converted = nextKind === "markdown"
          ? importer.markdownToTiptap(text)
          : { json: importer.plainTextToTiptap(text), images: 0, unsupported: 0 };
        const jsonChars = JSON.stringify(converted.json).length;
        if (jsonChars > MAX_JSON_CHARS) throw new Error("转换后的内容过大，请拆分文件后再导入。");
        setWarnings(converted.unsupported);
        setSkipped({ tables: 0, images: converted.images });
        setContent(converted.json);
        setStats(summarize(converted.json));
        setPreview(versionText(converted.json).slice(0, 1200));
        return;
      }
      const [buffer, mammothMod, coreMod, starterMod, tableMod] = await Promise.all([
        selected.arrayBuffer(),
        import("mammoth"),
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
        import("@tiptap/extension-table"),
      ]);
      const mammoth = mammothMod.default ?? mammothMod;
      // 图片暂不上传，只保留占位提示；表格会转换成编辑器支持的表格节点。
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer }, { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: "" })) });
      const images = (result.value.match(/<img\b[^>]*>/gi) || []).length;
      const html = result.value.replace(/<img\b[^>]*>/gi, "");
      setSkipped({ tables: 0, images });
      const json = coreMod.generateJSON(html, [
        starterMod.default.configure({ undoRedo: false, link: { openOnClick: false } }),
        tableMod.TableKit.configure({ table: { resizable: false } }),
      ]);
      const jsonChars = JSON.stringify(json).length;
      if (jsonChars > MAX_JSON_CHARS) throw new Error("转换后的内容过大，请先在 Word 中拆分文档后再导入。");
      setWarnings(result.messages.filter((message) => message.type === "warning" || message.type === "error").length);
      setContent(json);
      setStats(summarize(json));
      setPreview(versionText(json).slice(0, 1200));
    } catch (cause) {
      setFile(null);
      setError(cause instanceof Error ? cause.message : "无法解析这个文件，请检查文件格式后重试。");
    } finally { setBusy(false); }
  }

  async function create() {
    if (!content || creating) return;
    setCreating(true); setError("");
    try {
      const response = await fetch("/api/documents/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "导入的文档", content }),
      });
      const data = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "创建文档失败，请重试。");
      window.location.assign("/docs/" + data.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "创建文档失败，请重试。");
      setCreating(false);
    }
  }

  return <div className="import-form">
    <div
      className={"import-drop" + (dragging ? " dragging" : "")}
      role="button"
      tabIndex={0}
      aria-label="选择或拖入 Word、Markdown 或 TXT 文档"
      onClick={() => input.current?.click()}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); input.current?.click(); } }}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); void choose(event.dataTransfer.files?.[0]); }}
    >
      {busy ? <LoaderCircle size={30} className="spin" /> : <FileUp size={30} />}
      <strong>{busy ? (kind === "word" ? "正在解析 Word 文档…" : "正在解析文本内容…") : "把 Word、Markdown 或 TXT 文件拖到这里，或点击选择"}</strong>
      <small>支持 .docx / .md / .markdown / .txt · Word ≤ 20 MB，文本 ≤ 2 MB</small>
      <input ref={input} type="file" accept=".docx,.md,.markdown,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/plain" hidden onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
    </div>

    {file && !busy && <section className="import-card" aria-label="导入预览">
      <header>
        <span className="import-file"><FileText size={18} />{file.name}</span>
        <span className="import-size">{Math.max(1, Math.round(file.size / 1024))} KB</span>
      </header>
      <label className="import-name">文档名称
        <input value={name} maxLength={180} onChange={(event) => setName(event.target.value)} placeholder="导入后的文档名称" />
      </label>
      {stats && <div className="import-stats">
        <span><CheckCircle2 size={14} />{stats.headings} 个标题</span>
        <span>{stats.paragraphs} 段正文</span>
        <span>{stats.listItems} 个列表项</span>
        <span>约 {stats.chars} 字</span>
      </div>}
      {preview && <pre className="import-preview" aria-label="导入内容预览">{preview}{preview.length >= 1200 ? "…" : ""}</pre>}
      {(warnings > 0 || skipped.images > 0) && <p className="import-warning"><TriangleAlert size={14} />
        {[
          skipped.images > 0 ? `已跳过 ${skipped.images} 张图片（图片需要导入后重新插入${kind === "word" ? "；表格已保留" : ""}）。` : "",
          warnings > 0 ? (kind === "markdown" ? `另有 ${warnings} 处原始 HTML 或暂不支持的内容已跳过。` : `Word 中有 ${warnings} 处内容无法转换，已跳过。`) : "",
        ].filter(Boolean).join(" ")}
      </p>}
      <footer>
        <a className="import-cancel" href="/">取消</a>
        <button className="import-submit" disabled={!content || creating} onClick={() => void create()}>
          {creating ? <LoaderCircle size={15} className="spin" /> : null}{creating ? "正在创建…" : "创建在线文档"}
        </button>
      </footer>
    </section>}

    {error && <p className="import-error" role="alert"><TriangleAlert size={15} />{error}</p>}
    <a className="import-back-link" href="/"><ArrowLeft size={14} />返回文件空间</a>
  </div>;
}
