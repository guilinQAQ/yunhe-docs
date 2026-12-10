"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowDownToLine, FileArchive, FileImage, FileText, LoaderCircle, X } from "lucide-react";

export type PreviewTarget = {
  id: string;
  name: string;
  mime: string;
  size: number;
  updatedAt?: string;
  version?: number;
};

type PreviewMode = "image" | "pdf" | "text" | "unsupported";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp", "ico"]);
const TEXT_EXTENSIONS = new Set([
  "md", "markdown", "mdx", "txt", "text", "csv", "tsv", "json", "jsonl", "geojson", "log",
  "js", "mjs", "cjs", "jsx", "ts", "tsx", "css", "scss", "sass", "less", "html", "htm", "xml",
  "yml", "yaml", "toml", "ini", "cfg", "conf", "env", "properties", "sh", "bash", "zsh",
  "ps1", "bat", "cmd", "py", "java", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rs", "rb",
  "php", "sql", "swift", "kt", "kts", "dart", "vue", "svelte", "r", "lua", "pl", "dockerfile",
  "gitignore", "editorconfig", "lock", "srt", "vtt"
]);
const TEXT_MIME_EXTRA = new Set([
  "application/json", "application/ld+json", "application/xml", "application/javascript",
  "application/x-javascript", "application/x-httpd-php", "application/sql", "application/x-yaml",
  "application/yaml", "application/x-sh", "application/x-shellscript"
]);
const TEXT_PREVIEW_LIMIT = 2 * 1024 * 1024;

function fileExtension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function previewModeFor(file: Pick<PreviewTarget, "name" | "mime">): PreviewMode {
  const mime = (file.mime || "").toLowerCase();
  const ext = fileExtension(file.name);
  if (mime.startsWith("image/") || IMAGE_EXTENSIONS.has(ext)) return "image";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("text/") || TEXT_MIME_EXTRA.has(mime) || TEXT_EXTENSIONS.has(ext)) return "text";
  return "unsupported";
}

const MODE_LABEL: Record<PreviewMode, string> = {
  image: "图片预览",
  pdf: "PDF 预览",
  text: "文本预览",
  unsupported: "暂不支持预览"
};

function formatBytes(value: number) {
  if (!value) return "0 B";
  const unit = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 3);
  return (value / 1024 ** unit).toFixed(unit ? 1 : 0) + " " + ["B", "KB", "MB", "GB"][unit];
}

function formatTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function TypeIcon({ mode }: { mode: PreviewMode }) {
  if (mode === "image") return <FileImage size={20} />;
  if (mode === "text") return <FileText size={20} />;
  return <FileArchive size={20} />;
}

export default function FilePreview({ file, onClose }: { file: PreviewTarget | null; onClose: () => void }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "unsupported">("loading");
  const [message, setMessage] = useState("");
  const [text, setText] = useState("");
  const [objectUrl, setObjectUrl] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const mode: PreviewMode = file ? previewModeFor(file) : "unsupported";
  const downloadHref = file ? "/api/files/" + file.id : "";

  useEffect(() => {
    if (!file) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => closeRef.current?.focus(), 40);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [file]);

  useEffect(() => {
    if (!file) return;
    const current = file;
    const currentMode = previewModeFor(current);
    setStatus(currentMode === "unsupported" ? "unsupported" : "loading");
    setMessage("");
    setText("");
    setTruncated(false);
    setObjectUrl("");
    if (currentMode === "unsupported") return;

    let cancelled = false;
    let createdUrl = "";
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/files/" + current.id, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          let reason = "文件加载失败，请稍后重试。";
          if (response.status === 401) reason = "登录状态已失效，请刷新页面后重试。";
          else {
            const body = await response.json().catch(() => null) as { error?: string } | null;
            if (body?.error) reason = body.error;
          }
          throw new Error(reason);
        }
        const blob = await response.blob();
        if (currentMode === "text") {
          const shown = blob.size > TEXT_PREVIEW_LIMIT ? blob.slice(0, TEXT_PREVIEW_LIMIT) : blob;
          const content = await shown.text();
          if (cancelled) return;
          setText(content);
          setTruncated(blob.size > TEXT_PREVIEW_LIMIT);
          setStatus("ready");
          return;
        }
        const fallbackType = currentMode === "pdf" ? "application/pdf" : "image/png";
        const type = current.mime?.startsWith("image/") ? current.mime : currentMode === "pdf" ? "application/pdf" : blob.type || fallbackType;
        const typed = blob.type === type ? blob : new Blob([blob], { type });
        createdUrl = URL.createObjectURL(typed);
        if (cancelled) {
          URL.revokeObjectURL(createdUrl);
          createdUrl = "";
          return;
        }
        setObjectUrl(createdUrl);
        setStatus("ready");
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setMessage(error instanceof Error ? error.message : "文件加载失败，请稍后重试。");
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [file, attempt]);

  if (!file) return null;

  return (
    <div className="file-preview-layer" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={"file-preview-dialog mode-" + mode} role="dialog" aria-modal="true" aria-labelledby="file-preview-title">
        <header className="file-preview-head">
          <span className={"file-preview-type " + mode} aria-hidden="true"><TypeIcon mode={mode} /></span>
          <div className="file-preview-title">
            <h2 id="file-preview-title" title={file.name}>{file.name}</h2>
            <p>{MODE_LABEL[mode]} · {formatBytes(file.size)}{file.updatedAt ? " · " + formatTime(file.updatedAt) : ""}</p>
          </div>
          <div className="file-preview-actions">
            <a className="button secondary file-preview-download" href={downloadHref} download={file.name} aria-label={"下载 " + file.name} title="下载文件">
              <ArrowDownToLine size={16} /><span>下载</span>
            </a>
            <button ref={closeRef} type="button" className="icon-button file-preview-close" aria-label="关闭预览" title="关闭预览（Esc）" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </header>

        <div className={"file-preview-body mode-" + mode}>
          {status === "loading" && (
            <div className="file-preview-state" role="status">
              <LoaderCircle className="spin" size={27} />
              <span>正在加载预览…</span>
            </div>
          )}

          {status === "error" && (
            <div className="file-preview-state file-preview-error" role="alert">
              <AlertTriangle size={29} />
              <strong>预览加载失败</strong>
              <span>{message}</span>
              <div className="file-preview-state-actions">
                <button type="button" className="button secondary" onClick={() => setAttempt((value) => value + 1)}>重试</button>
                <a className="button primary" href={downloadHref} download={file.name}><ArrowDownToLine size={15} />下载文件</a>
              </div>
            </div>
          )}

          {status === "unsupported" && (
            <div className="file-preview-state file-preview-unsupported">
              <span className="file-preview-unsupported-icon"><FileArchive size={30} /></span>
              <strong>该类型暂不支持预览，可下载</strong>
              <span>{file.mime || (fileExtension(file.name) ? "." + fileExtension(file.name) : "未知类型")} · {formatBytes(file.size)}</span>
              <div className="file-preview-state-actions">
                <a className="button primary" href={downloadHref} download={file.name}><ArrowDownToLine size={15} />下载文件</a>
              </div>
            </div>
          )}

          {status === "ready" && mode === "image" && (
            <img className="file-preview-image" src={objectUrl} alt={file.name} onError={() => { setMessage("图片内容无法显示，请下载后查看。"); setStatus("error"); }} />
          )}

          {status === "ready" && mode === "pdf" && (
            <iframe className="file-preview-frame" src={objectUrl} title={file.name} />
          )}

          {status === "ready" && mode === "text" && (
            <>
              <pre className="file-preview-text" tabIndex={0} aria-label={file.name + " 文本内容"}>{text || "（空文件）"}</pre>
              {truncated && <p className="file-preview-note">文件较大，仅显示前 2 MB 内容，完整内容请下载查看。</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
