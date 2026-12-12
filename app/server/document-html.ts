import * as Y from "yjs";
import { DOCUMENT_MIME } from "./documents";

// 公开只读分享页与服务端 PDF 的渲染：只输出白名单标签与转义后的文本，不加载编辑器脚本。
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

const ALLOWED_TEXT_ALIGN = new Set(["left", "center", "right", "justify"]);
const MAX_RENDER_DEPTH = 64;

function safeTextAlign(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return ALLOWED_TEXT_ALIGN.has(normalized) ? normalized : null;
}

function safeHref(value: unknown): string | null {
  const raw =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "href" in value && typeof (value as { href?: unknown }).href === "string"
        ? (value as { href: string }).href
        : null;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function inline(node: Y.XmlText): string {
  let result = "";
  for (const operation of node.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof operation.insert !== "string") continue;
    let piece = escapeHtml(operation.insert);
    const attributes = operation.attributes || {};
    const link = safeHref(attributes.link);
    if (link) piece = '<a href="' + escapeHtml(link) + '" rel="noopener noreferrer">' + piece + "</a>";
    if (attributes.code) piece = "<code>" + piece + "</code>";
    if (attributes.bold) piece = "<strong>" + piece + "</strong>";
    if (attributes.italic) piece = "<em>" + piece + "</em>";
    if (attributes.underline) piece = "<u>" + piece + "</u>";
    if (attributes.strike) piece = "<s>" + piece + "</s>";
    const textStyle = (attributes.textStyle || {}) as Record<string, unknown>;
    const color = typeof textStyle.color === "string" ? textStyle.color : typeof attributes.color === "string" ? attributes.color : "";
    const fontSize = typeof textStyle.fontSize === "string" ? textStyle.fontSize : "";
    const styles: string[] = [];
    if (/^#[0-9a-f]{3,8}$/i.test(color)) styles.push("color:" + color);
    if (/^\d{1,3}px$/.test(fontSize)) styles.push("font-size:" + fontSize);
    if (styles.length) piece = '<span style="' + styles.join(";") + '">' + piece + "</span>";
    const highlight = attributes.highlight as Record<string, unknown> | string | undefined;
    const highlightColor = typeof highlight === "string" ? highlight : typeof highlight?.color === "string" ? highlight.color : "";
    if (/^#[0-9a-f]{3,8}$/i.test(highlightColor)) piece = '<mark style="background:' + highlightColor + '">' + piece + "</mark>";
    result += piece;
  }
  return result;
}

function collectImageSources(node: Y.XmlElement | Y.XmlText | Y.XmlHook, out: Set<string>, depth = 0): void {
  if (depth > MAX_RENDER_DEPTH || !(node instanceof Y.XmlElement)) return;
  if (node.nodeName === "image") {
    const src = String(node.getAttribute("src") || "");
    if (src) out.add(src);
  }
  for (const child of node.toArray()) collectImageSources(child, out, depth + 1);
}

export function renderDocumentXmlNode(
  node: Y.XmlElement | Y.XmlText | Y.XmlHook,
  imageResolver?: (src: string) => string | null,
  depth = 0,
): string {
  if (depth > MAX_RENDER_DEPTH) return "";
  if (node instanceof Y.XmlText) return inline(node);
  if (!(node instanceof Y.XmlElement)) return "";
  const children = node.toArray().map((child) => renderDocumentXmlNode(child, imageResolver, depth + 1)).join("");
  switch (node.nodeName) {
    case "paragraph": {
      const align = safeTextAlign(node.getAttribute("textAlign"));
      const lineHeight = node.getAttribute("lineHeight");
      const styles: string[] = [];
      if (align) styles.push("text-align:" + align);
      if (lineHeight && /^\d+(\.\d+)?$/.test(String(lineHeight))) styles.push("line-height:" + String(lineHeight));
      return "<p" + (styles.length ? ' style="' + styles.join(";") + '"' : "") + ">" + (children || "<br>") + "</p>";
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.getAttribute("level")) || 2));
      const lineHeight = node.getAttribute("lineHeight");
      const align = safeTextAlign(node.getAttribute("textAlign"));
      const styles: string[] = [];
      if (align) styles.push("text-align:" + align);
      if (lineHeight && /^\d+(\.\d+)?$/.test(String(lineHeight))) styles.push("line-height:" + String(lineHeight));
      return "<h" + level + (styles.length ? ' style="' + styles.join(";") + '"' : "") + ">" + children + "</h" + level + ">";
    }
    case "bulletList": return "<ul>" + children + "</ul>";
    case "orderedList": {
      const rawStart = Math.floor(Number(node.getAttribute("start")));
      const start = Number.isFinite(rawStart) && rawStart >= 1 && rawStart <= 9999 ? rawStart : 1;
      return '<ol start="' + start + '">' + children + "</ol>";
    }
    case "listItem": return "<li>" + children + "</li>";
    case "blockquote": return "<blockquote>" + children + "</blockquote>";
    case "codeBlock": return "<pre><code>" + children + "</code></pre>";
    case "hardBreak": return "<br>";
    case "horizontalRule": return "<hr>";
    case "image": {
      const src = String(node.getAttribute("src") || "");
      const resolved = imageResolver?.(src);
      if (!resolved) return '<p class="share-image-missing">［图片需登录后查看］</p>';
      const alt = escapeHtml(String(node.getAttribute("alt") || "图片"));
      const rawWidth = Number(node.getAttribute("width")) || 100;
      const width = Math.min(100, Math.max(20, rawWidth));
      const rawAlign = String(node.getAttribute("align") || "center");
      const align = ["left", "center", "right"].includes(rawAlign) ? rawAlign : "center";
      const marginStyle =
        align === "left"
          ? "margin-left:0;margin-right:auto"
          : align === "right"
            ? "margin-left:auto;margin-right:0"
            : "margin-left:auto;margin-right:auto";
      return (
        '<img class="share-public-image" src="' +
        escapeHtml(resolved) +
        '" alt="' +
        alt +
        '" data-width="' +
        width +
        '" data-align="' +
        align +
        '" style="width:' +
        width +
        "%;display:block;" +
        marginStyle +
        '" loading="lazy" />'
      );
    }
    case "table": return "<table><tbody>" + children + "</tbody></table>";
    case "tableRow": return "<tr>" + children + "</tr>";
    case "tableHeader":
    case "tableCell": {
      const tag = node.nodeName === "tableHeader" ? "th" : "td";
      const rawCol = Math.floor(Number(node.getAttribute("colspan")));
      const rawRow = Math.floor(Number(node.getAttribute("rowspan")));
      const colspan = Number.isFinite(rawCol) && rawCol > 1 ? ' colspan="' + Math.min(50, rawCol) + '"' : "";
      const rowspan = Number.isFinite(rawRow) && rawRow > 1 ? ' rowspan="' + Math.min(200, rawRow) + '"' : "";
      return "<" + tag + colspan + rowspan + ">" + (children || "<br>") + "</" + tag + ">";
    }
    default: return children;
  }
}

async function loadDocumentUpdatesIntoYDoc(db: D1Database, fileId: string, doc: Y.Doc): Promise<void> {
  let cursor = 0;
  while (true) {
    const rows = await db
      .prepare("SELECT seq, payload FROM document_updates WHERE file_id = ? AND seq > ? ORDER BY seq LIMIT 100")
      .bind(fileId, cursor)
      .all<{ seq: number; payload: string }>();
    for (const row of rows.results) {
      try {
        Y.applyUpdate(doc, Uint8Array.from(atob(row.payload), (char) => char.charCodeAt(0)));
      } catch {
        // 跳过损坏的增量
      }
      cursor = row.seq;
    }
    if (rows.results.length < 100) break;
  }
}

export async function renderStoredDocumentHtml(
  db: D1Database,
  fileId: string,
  imageResolver?: (src: string) => string | null,
): Promise<{ html: string; title: string; mime: string }> {
  const file = await db.prepare("SELECT name, mime FROM files WHERE id = ?").bind(fileId).first<{ name: string; mime: string }>();
  if (!file || file.mime !== DOCUMENT_MIME) return { html: "", title: "文档不可用", mime: "" };
  const doc = new Y.Doc();
  try {
    await loadDocumentUpdatesIntoYDoc(db, fileId, doc);
    const html = doc.getXmlFragment("default").toArray().map((node) => renderDocumentXmlNode(node, imageResolver)).join("");
    return { html, title: file.name, mime: file.mime };
  } finally {
    doc.destroy();
  }
}

export async function renderStoredDocumentHtmlAsyncImages(
  db: D1Database,
  fileId: string,
  prepareImages: (sources: Set<string>) => Promise<(src: string) => string | null>,
): Promise<{ html: string; title: string; mime: string }> {
  const file = await db.prepare("SELECT name, mime FROM files WHERE id = ?").bind(fileId).first<{ name: string; mime: string }>();
  if (!file || file.mime !== DOCUMENT_MIME) return { html: "", title: "文档不可用", mime: "" };
  const doc = new Y.Doc();
  try {
    await loadDocumentUpdatesIntoYDoc(db, fileId, doc);
    const nodes = doc.getXmlFragment("default").toArray();
    const sources = new Set<string>();
    for (const node of nodes) collectImageSources(node, sources);
    const resolver = await prepareImages(sources);
    const html = nodes.map((node) => renderDocumentXmlNode(node, resolver)).join("");
    return { html, title: file.name, mime: file.mime };
  } finally {
    doc.destroy();
  }
}
