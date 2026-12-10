import * as Y from "yjs";

// 把 Tiptap JSON（来自 mammoth 解析出的 HTML）转换成 Yjs 初始内容。
// 只保留 StarterKit 支持的节点与常见行内格式，避免导入的文档带入未知结构。
export class ImportError extends Error {}

export type ImportedNode = {
  type?: unknown;
  attrs?: Record<string, unknown>;
  content?: ImportedNode[];
  text?: unknown;
  marks?: { type?: unknown; attrs?: Record<string, unknown> }[];
};

const MAX_NODES = 8_000;
const MAX_DEPTH = 16;
const MAX_TEXT = 400_000;
const BLOCKS = new Set(["paragraph", "heading", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "horizontalRule", "hardBreak", "table", "tableRow", "tableHeader", "tableCell"]);
const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link"]);

function fail(message: string): never { throw new ImportError(message); }

function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (!href || href.length > 2048) return null;
  return /^(https?:\/\/|mailto:)/i.test(href) ? href : null;
}

export function validateImportedContent(value: unknown): { type: "doc"; content: ImportedNode[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("导入内容格式无效。");
  const root = value as ImportedNode;
  if (root.type !== "doc" || !Array.isArray(root.content)) fail("导入内容必须是一篇文档。");
  const stats = { nodes: 0, text: 0 };
  const content = root.content.map((node) => cleanNode(node, 1, stats));
  return { type: "doc", content };
}

function cleanNode(node: unknown, depth: number, stats: { nodes: number; text: number }): ImportedNode {
  if (depth > MAX_DEPTH) fail("文档层级过深，请先在 Word 中整理后再导入。");
  if (!node || typeof node !== "object") fail("文档内容格式无效。");
  if (++stats.nodes > MAX_NODES) fail("文档内容过多，请拆分后再导入。");
  const source = node as ImportedNode;
  const type = typeof source.type === "string" ? source.type : "";
  if (type === "text") {
    if (typeof source.text !== "string") fail("文档中存在无效的文字片段。");
    stats.text += source.text.length;
    if (stats.text > MAX_TEXT) fail("文档文字过多，请拆分后再导入。");
    const marks = Array.isArray(source.marks) ? source.marks : [];
    const cleanedMarks = marks.flatMap((mark) => {
      const name = typeof mark?.type === "string" ? mark.type : "";
      if (!MARKS.has(name)) return [];
      if (name === "link") {
        const href = safeHref(mark?.attrs?.href);
        return href ? [{ type: "link", attrs: { href } }] : [];
      }
      return [{ type: name }];
    });
    return { type: "text", text: source.text, ...(cleanedMarks.length ? { marks: cleanedMarks } : {}) };
  }
  if (!BLOCKS.has(type)) fail("文档中包含暂不支持的排版元素。");
  if (type === "horizontalRule" || type === "hardBreak") return { type };
  const children = Array.isArray(source.content) ? source.content.map((child) => cleanNode(child, depth + 1, stats)) : [];
  if (type === "heading") {
    const level = Math.min(Math.max(Number(source.attrs?.level) || 1, 1), 3);
    return { type, attrs: { level }, content: children };
  }
  if (type === "tableCell" || type === "tableHeader") {
    const attrs: Record<string, number> = {};
    for (const key of ["colspan", "rowspan"]) {
      const value = Number(source.attrs?.[key]);
      if (Number.isInteger(value) && value > 1) attrs[key] = value;
    }
    return { type, ...(Object.keys(attrs).length ? { attrs } : {}), content: children };
  }
  return { type, content: children };
}

function toYNode(node: ImportedNode): Y.XmlElement | Y.XmlText | null {
  if (node.type === "text") {
    const text = typeof node.text === "string" ? node.text : "";
    if (!text) return null;
    const attributes: Record<string, unknown> = {};
    for (const mark of node.marks ?? []) {
      if (mark.type === "link") attributes.link = mark.attrs ?? {};
      else if (typeof mark.type === "string") attributes[mark.type] = {};
    }
    const xmlText = new Y.XmlText();
    xmlText.insert(0, text, attributes);
    return xmlText;
  }
  const element = new Y.XmlElement(String(node.type));
  if (node.type === "heading") element.setAttribute("level", String(node.attrs?.level ?? 1));
  if (node.type === "tableCell" || node.type === "tableHeader") {
    for (const key of ["colspan", "rowspan"]) {
      const value = Number(node.attrs?.[key]);
      if (Number.isInteger(value) && value > 1) element.setAttribute(key, String(value));
    }
  }
  const children = (node.content ?? []).map(toYNode).filter((child): child is Y.XmlElement | Y.XmlText => child !== null);
  if (children.length) element.insert(0, children);
  return element;
}

export function encodeImportUpdate(bytes: Uint8Array): string {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
}

export function documentUpdateFromJson(content: { type: "doc"; content: ImportedNode[] }): string {
  const doc = new Y.Doc();
  try {
    const nodes = content.content.map(toYNode).filter((node): node is Y.XmlElement | Y.XmlText => node !== null);
    doc.getXmlFragment("default").insert(0, nodes);
    return encodeImportUpdate(Y.encodeStateAsUpdate(doc));
  } finally { doc.destroy(); }
}
