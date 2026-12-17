import type { JSONContent } from "@tiptap/core";

const ALLOWED_FONT_FAMILIES = new Set([
  "Microsoft YaHei", "SimSun", "SimHei", "KaiTi", "FangSong",
  "PingFang SC", "Songti SC", "Arial", "Georgia", "Consolas",
]);

export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
}

// Serialize only the document schema. Exported files never carry app scripts or arbitrary HTML.
export function renderDocument(node: JSONContent): string {
  if (node.type === "text") {
    let result = escapeHtml(node.text || "");
    for (const mark of node.marks || []) {
      const tag = ({bold:"strong",italic:"em",underline:"u",strike:"s",code:"code"} as Record<string,string>)[mark.type];
      if (tag) result = `<${tag}>${result}</${tag}>`;
      if (mark.type === "link") {
        try {
          const url = new URL(String(mark.attrs?.href || ""));
          if (["https:","http:","mailto:"].includes(url.protocol)) result = `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${result}</a>`;
        } catch { /* Invalid links are exported as ordinary text. */ }
      }
      if (mark.type === "highlight") {
        const color = String(mark.attrs?.color || "#fff3a3");
        if (/^#[0-9a-f]{3,8}$/i.test(color)) result = `<mark style="background:${color}">${result}</mark>`;
      }
      if (mark.type === "textStyle") {
        const styles: string[] = [];
        const color = String(mark.attrs?.color || "");
        const fontSize = String(mark.attrs?.fontSize || "");
        const fontFamily = String(mark.attrs?.fontFamily || "").replace(/["']/g, "").split(",")[0].trim();
        if (/^#[0-9a-f]{3,8}$/i.test(color)) styles.push("color:" + color);
        if (/^\d{1,3}px$/.test(fontSize)) styles.push("font-size:" + fontSize);
        if (ALLOWED_FONT_FAMILIES.has(fontFamily)) styles.push("font-family:'" + fontFamily + "'");
        if (styles.length) result = `<span style="${styles.join(";")}">${result}</span>`;
      }
    }
    return result;
  }
  const inner = (node.content || []).map(renderDocument).join("");
  switch (node.type) {
    case "doc": return inner;
    case "paragraph": return `<p${blockStyle(node.attrs?.textAlign, node.attrs?.lineHeight)}>${inner || "<br>"}</p>`;
    case "heading": {
      const level = [1,2,3,4,5,6].includes(node.attrs?.level) ? node.attrs!.level : 2;
      return `<h${level}${blockStyle(node.attrs?.textAlign, node.attrs?.lineHeight)}>${inner}</h${level}>`;
    }
    case "table": return `<table><tbody>${inner}</tbody></table>`;
    case "tableRow": return `<tr>${inner}</tr>`;
    case "tableHeader":
    case "tableCell": {
      const tag = node.type === "tableHeader" ? "th" : "td";
      const colspan = Number(node.attrs?.colspan) > 1 ? ` colspan="${Number(node.attrs!.colspan)}"` : "";
      const rowspan = Number(node.attrs?.rowspan) > 1 ? ` rowspan="${Number(node.attrs!.rowspan)}"` : "";
      const align = alignmentStyle(node.attrs?.textAlign, " style=");
      return `<${tag}${colspan}${rowspan}${align}>${inner || "<br>"}</${tag}>`;
    }
    case "bulletList": return `<ul>${inner}</ul>`;
    case "orderedList": return `<ol start="${Number.isSafeInteger(node.attrs?.start) && node.attrs!.start > 0 ? node.attrs!.start : 1}">${inner}</ol>`;
    case "listItem": return `<li>${inner}</li>`;
    case "taskList": return `<ul data-type="taskList">${inner}</ul>`;
    case "taskItem": {
      const checked = node.attrs?.checked === true || node.attrs?.checked === "true";
      return `<li data-checked="${checked}"><label><input type="checkbox" disabled${checked ? " checked" : ""}></label><div>${inner}</div></li>`;
    }
    case "blockquote": return `<blockquote>${inner}</blockquote>`;
    case "codeBlock": return `<pre><code>${inner}</code></pre>`;
    case "image": {
      const src = String(node.attrs?.src || "");
      // 只导出本应用图片接口或已内嵌的 data URL，避免导出文件引用任意地址。
      if (!/^(\/api\/documents\/[^"']+\/images\/[0-9a-f-]+|data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+)$/i.test(src)) return "";
      const width = Math.min(100, Math.max(20, Number(node.attrs?.width) || 100));
      const align = ["left", "center", "right"].includes(String(node.attrs?.align)) ? String(node.attrs?.align) : "center";
      const margin = align === "left" ? "0 auto 0 0" : align === "right" ? "0 0 0 auto" : "0 auto";
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(String(node.attrs?.alt || ""))}" style="width:${width}%;max-width:100%;display:block;margin:${margin}">`;
    }
    case "hardBreak": return "<br>";
    case "horizontalRule": return "<hr>";
    default: return inner;
  }
}

function alignmentStyle(value: unknown, prefix = ""): string {
  const align = String(value || "");
  if (!["left", "center", "right", "justify"].includes(align)) return "";
  return prefix ? ` style="text-align:${align}"` : ` style="text-align:${align}"`;
}

function blockStyle(alignValue: unknown, lineHeightValue: unknown): string {
  const styles: string[] = [];
  const align = String(alignValue || "");
  if (["left", "center", "right", "justify"].includes(align)) styles.push(`text-align:${align}`);
  const lh = String(lineHeightValue || "");
  if (/^\d+(\.\d+)?$/.test(lh)) styles.push(`line-height:${lh}`);
  return styles.length ? ` style="${styles.join(";")}"` : "";
}

export function createDocumentHtml(title: string, document: JSONContent) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title><style>
body{font:16px/1.9 system-ui,'Microsoft YaHei',sans-serif;color:#303c46;max-width:820px;margin:48px auto;padding:0 32px;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.5}header{border-bottom:1px solid #e3e9e6;padding-bottom:20px;margin-bottom:30px}header h1{margin:0;font-size:30px}p{margin:0 0 1em;white-space:pre-wrap}
a{color:#267958}blockquote{border-left:3px solid #99b5a7;background:#f5f9f6;padding:8px 20px;margin:20px 0}pre{background:#f3f5f7;padding:18px;border-radius:6px;white-space:pre-wrap}code{font-family:Consolas,monospace}hr{border:0;border-top:1px solid #e1e7e4}li p{margin:.2em 0}
table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #cfdcd5;padding:8px 10px;vertical-align:top}th{background:#f2f8f4;text-align:left}
ul[data-type="taskList"]{list-style:none;padding-left:0;margin:16px 0}ul[data-type="taskList"]>li{display:flex;align-items:flex-start;gap:9px;margin:8px 0}ul[data-type="taskList"]>li>label{margin-top:5px}ul[data-type="taskList"]>li>div{flex:1;min-width:0}ul[data-type="taskList"]>li>div>p{margin:0 0 .45em}ul[data-type="taskList"]>li[data-checked="true"]>div{color:#738779;text-decoration:line-through}
@media print{body{max-width:none;margin:0;padding:0;font-size:11pt}h1,h2,h3{break-after:avoid}pre,blockquote{break-inside:avoid}img{max-width:100%;height:auto}@page{margin:20mm}}
</style></head><body><header><h1>${escapeHtml(title)}</h1></header><main>${renderDocument(document)}</main></body></html>`;
}

export function exportFileName(title: string, extension: string) {
  const base = title.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").replace(/[. ]+$/g,"").slice(0,120) || "文档";
  return `${base}.${extension}`;
}


function markdownEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/([*_\[\]<>])/g, "\\$1");
}

function markdownInline(node: JSONContent): string {
  if (node.type === "text") {
    let result = markdownEscape(node.text || "");
    for (const mark of node.marks || []) {
      if (mark.type === "bold") result = "**" + result + "**";
      else if (mark.type === "italic") result = "*" + result + "*";
      else if (mark.type === "strike") result = "~~" + result + "~~";
      else if (mark.type === "code") result = "\`" + result + "\`";
      else if (mark.type === "link") {
        const href = safeMarkdownHref(mark.attrs?.href);
        if (href) result = "[" + result + "](" + href + ")";
      }
    }
    return result;
  }
  if (node.type === "hardBreak") return "  \n";
  const inner = (node.content || []).map(markdownInline).join("");
  if (node.type === "image") {
    const alt = markdownEscape(String(node.attrs?.alt || "图片"));
    const src = String(node.attrs?.src || "");
    if (src.startsWith("data:image/")) return "![" + alt + "](" + src + ")";
    return "> 图片：" + alt + "（需登录查看）";
  }
  return inner;
}

function safeMarkdownHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function markdownBlocks(nodes: readonly JSONContent[] = [], depth = 0): string[] {
  const out: string[] = [];
  const indent = "  ".repeat(depth);
  for (const node of nodes) {
    switch (node.type) {
      case "heading": {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 2));
        out.push("#".repeat(level) + " " + (node.content || []).map(markdownInline).join(""), "");
        break;
      }
      case "paragraph":
        out.push(indent + (node.content || []).map(markdownInline).join(""), "");
        break;
      case "bulletList":
        for (const item of node.content || []) {
          const [first, ...rest] = markdownBlocks(item.content || [], depth + 1);
          out.push(indent + "- " + first.trimStart().replace(/\n$/, ""));
          if (rest.length) out.push(...rest);
        }
        out.push("");
        break;
      case "taskList": {
        for (const item of node.content || []) {
          const checkbox = item.attrs?.checked === true || item.attrs?.checked === "true" ? "[x]" : "[ ]";
          const [first, ...rest] = markdownBlocks(item.content || [], depth + 1);
          out.push(indent + "- " + checkbox + " " + (first ?? "").trimStart().replace(/\n$/, ""));
          if (rest.length) out.push(...rest);
        }
        out.push("");
        break;
      }
      case "orderedList": {
        let index = Math.max(1, Number(node.attrs?.start) || 1);
        for (const item of node.content || []) {
          const [first, ...rest] = markdownBlocks(item.content || [], depth + 1);
          out.push(indent + index + ". " + first.trimStart().replace(/\n$/, ""));
          if (rest.length) out.push(...rest);
          index += 1;
        }
        out.push("");
        break;
      }
      case "blockquote":
        for (const line of markdownBlocks(node.content || [], depth)) out.push("> " + line);
        out.push("");
        break;
      case "codeBlock": {
        const code = (node.content || []).map(child => child.text || "").join("");
        out.push("\`\`\`", code, "\`\`\`", "");
        break;
      }
      case "horizontalRule":
        out.push("---", "");
        break;
      case "table": {
        const rows = (node.content || []).filter(row => row.type === "tableRow");
        if (!rows.length) break;
        rows.forEach((row, rowIndex) => {
          const cells = (row.content || []).map(cell => {
            const value = (cell.content || []).map(block => (block.content || []).map(markdownInline).join("")).join(" ");
            return value.replace(/\|/g, "\\|").trim() || " ";
          });
          out.push("| " + cells.join(" | ") + " |");
          if (rowIndex === 0) out.push("| " + cells.map(() => "---").join(" | ") + " |");
        });
        out.push("");
        break;
      }
      case "hardBreak":
        out.push("  ");
        break;
      default:
        if (node.content) out.push(...markdownBlocks(node.content, depth));
    }
  }
  return out;
}

/** 导出 Markdown：标题、段落、列表、引用、代码块、表格与常见行内格式。 */
export function createDocumentMarkdown(title: string, document: JSONContent): string {
  const lines = ["# " + markdownEscape(title || "未命名文档"), ""];
  lines.push(...markdownBlocks(document.content || []));
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
