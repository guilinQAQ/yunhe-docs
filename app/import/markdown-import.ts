import type { JSONContent } from "@tiptap/core";
import { marked } from "marked";

type Mark = { type: string; attrs?: Record<string, unknown> };
type MdNode = {
  type?: string;
  text?: string;
  tokens?: MdNode[];
  depth?: number;
  ordered?: boolean;
  start?: number | string;
  items?: (MdNode & { task?: boolean; checked?: boolean })[];
  checked?: boolean;
  href?: string;
  header?: MdCell[];
  rows?: MdCell[][];
};
type MdCell = { text?: string; tokens?: MdNode[] };
type ImportStats = { images: number; unsupported: number };

function safeImportHref(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      if (!url.hostname || url.username || url.password || value.includes("\\")) return null;
      return url.href;
    }
    if (url.protocol === "mailto:") {
      if (/%0[ad]/i.test(value) || !/^[^@\s/?#]+@[^@\s/?#]+\.[^@\s/?#]+$/.test(url.pathname)) return null;
      return url.href;
    }
  } catch {
    /* Invalid links are imported as plain text. */
  }
  return null;
}

function pushText(target: JSONContent[], text: string | undefined, marks: Mark[]): void {
  if (!text) return;
  target.push({ type: "text", text, ...(marks.length ? { marks: marks.map((mark) => ({ ...mark })) } : {}) });
}

function inlineNodes(nodes: MdNode[] | undefined, marks: Mark[], stats: ImportStats): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of nodes ?? []) {
    switch (node.type) {
      case "text":
      case "escape":
        if (node.tokens?.length) inlineNodes(node.tokens, marks, stats).forEach((child) => out.push(child));
        else pushText(out, node.text, marks);
        break;
      case "strong":
        inlineNodes(node.tokens ?? [{ type: "text", text: node.text }], [...marks, { type: "bold" }], stats).forEach((child) => out.push(child));
        break;
      case "em":
        inlineNodes(node.tokens ?? [{ type: "text", text: node.text }], [...marks, { type: "italic" }], stats).forEach((child) => out.push(child));
        break;
      case "del":
        inlineNodes(node.tokens ?? [{ type: "text", text: node.text }], [...marks, { type: "strike" }], stats).forEach((child) => out.push(child));
        break;
      case "codespan":
        pushText(out, node.text, [...marks, { type: "code" }]);
        break;
      case "br":
        out.push({ type: "hardBreak" });
        break;
      case "link": {
        const href = safeImportHref(node.href);
        const nextMarks: Mark[] = href ? [...marks, { type: "link", attrs: { href } }] : marks;
        if (node.tokens?.length) inlineNodes(node.tokens, nextMarks, stats).forEach((child) => out.push(child));
        else pushText(out, node.text, nextMarks);
        break;
      }
      case "image":
        stats.images += 1;
        break;
      case "html":
        stats.unsupported += 1;
        break;
      default:
        if (node.tokens?.length) inlineNodes(node.tokens, marks, stats).forEach((child) => out.push(child));
        else if (typeof node.text === "string") pushText(out, node.text, marks);
        else stats.unsupported += 1;
        break;
    }
  }
  return out;
}

function paragraphFrom(token: MdNode, stats: ImportStats): JSONContent {
  return {
    type: "paragraph",
    ...(token.tokens?.length || token.text ? { content: inlineNodes(token.tokens ?? [{ type: "text", text: token.text }], [], stats) } : {}),
  };
}

function convertTable(token: MdNode, stats: ImportStats): JSONContent {
  const cell = (source: MdCell, type: "tableHeader" | "tableCell"): JSONContent => ({
    type,
    content: [paragraphFrom({ text: source.text, tokens: source.tokens }, stats)],
  });
  const rows: JSONContent[] = [];
  if (token.header?.length) {
    rows.push({ type: "tableRow", content: token.header.map((item) => cell(item, "tableHeader")) });
  }
  for (const row of token.rows ?? []) {
    rows.push({ type: "tableRow", content: row.map((item) => cell(item, "tableCell")) });
  }
  return { type: "table", content: rows };
}

function convertList(token: MdNode, stats: ImportStats): JSONContent {
  const useTasks = token.ordered !== true && (token.items ?? []).some((item) => item.task === true);
  const content: JSONContent[] = [];
  for (const item of token.items ?? []) {
    let blocks = convertBlocks(item.tokens ?? [], stats);
    if (blocks.length === 0 || blocks[0].type !== "paragraph") blocks = [{ type: "paragraph" }, ...blocks];
    content.push(useTasks
      ? { type: "taskItem", attrs: { checked: item.checked === true }, content: blocks }
      : { type: "listItem", content: blocks });
  }
  if (useTasks) return { type: "taskList", content };
  if (token.ordered === true) {
    const start = Number(token.start);
    return { type: "orderedList", attrs: { start: Number.isSafeInteger(start) && start > 0 ? start : 1 }, content };
  }
  return { type: "bulletList", content };
}

function convertBlocks(tokens: MdNode[], stats: ImportStats): JSONContent[] {
  const blocks: JSONContent[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "space":
      case "checkbox":
      case "def":
        break;
      case "heading": {
        const level = Math.min(3, Math.max(1, Number(token.depth) || 1));
        blocks.push({ type: "heading", attrs: { level }, content: inlineNodes(token.tokens ?? [{ type: "text", text: token.text }], [], stats) });
        break;
      }
      case "paragraph":
      case "text":
        blocks.push(paragraphFrom(token, stats));
        break;
      case "blockquote": {
        const inner = convertBlocks(token.tokens ?? [], stats);
        blocks.push({ type: "blockquote", content: inner.length ? inner : [{ type: "paragraph" }] });
        break;
      }
      case "code": {
        const text = (token.text ?? "").replace(/\u0000/g, "");
        blocks.push({ type: "codeBlock", ...(text ? { content: [{ type: "text", text }] } : {}) });
        break;
      }
      case "hr":
        blocks.push({ type: "horizontalRule" });
        break;
      case "list":
        blocks.push(convertList(token, stats));
        break;
      case "table":
        blocks.push(convertTable(token, stats));
        break;
      case "html":
        // Raw HTML is intentionally ignored; Markdown text is imported as plain content.
        stats.unsupported += 1;
        break;
      default:
        stats.unsupported += 1;
        break;
    }
  }
  return blocks;
}

/** Convert plain text into one paragraph per non-empty line, preserving blank lines. */
export function plainTextToTiptap(text: string): JSONContent {
  const normalized = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u0000/g, "");
  const lines = normalized.replace(/\n+$/, "").split("\n");
  const content: JSONContent[] = lines.map((line) =>
    line.length ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" },
  );
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/**
 * Convert a practical GFM subset into Tiptap JSON without injecting raw HTML.
 * Supports headings, paragraphs, emphasis, inline code, links, blockquotes,
 * fenced code, horizontal rules, tables and checkbox lists.
 */
export function markdownToTiptap(markdown: string): { json: JSONContent; images: number; unsupported: number } {
  const normalized = String(markdown ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u0000/g, "");
  const stats: ImportStats = { images: 0, unsupported: 0 };
  const tokens = marked.lexer(normalized, { gfm: true, breaks: true }) as unknown as MdNode[];
  let content = convertBlocks(tokens, stats);
  if (content.length === 0) content = [{ type: "paragraph" }];
  return { json: { type: "doc", content }, images: stats.images, unsupported: stats.unsupported };
}
