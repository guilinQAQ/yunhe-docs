export type VersionKind = "manual" | "auto";
export type VersionSummary = {
  id: string;
  title: string;
  chars: number;
  kind: VersionKind;
  createdAt: string;
  authorName: string;
  preview: string;
  label?: string | null;
};
export type VersionDetail = VersionSummary & { content: string };
export const VERSION_KEEP = 40;
export const VERSION_MAX_CHARS = 180_000;
const BLOCK_TYPES = new Set(["paragraph", "heading", "listItem", "blockquote", "codeBlock", "bulletList", "orderedList", "tableRow"]);

type JsonNode = { type?: string; text?: string; content?: JsonNode[]; attrs?: Record<string, unknown> };

const MAX_WALK_DEPTH = 64;

function walk(node: JsonNode | undefined, out: string[], depth = 0) {
  if (depth > MAX_WALK_DEPTH || !node || typeof node !== "object") return;
  if (node.type === "hardBreak") { out.push("\n"); return; }
  if (typeof node.text === "string") { out.push(node.text); return; }
  const children = Array.isArray(node.content) ? node.content : [];
  for (const child of children) walk(child, out, depth + 1);
  if (typeof node.type === "string" && BLOCK_TYPES.has(node.type)) out.push("\n");
}

/** 把 Tiptap JSON 还原成便于阅读的纯文本，块级节点之间保留空行。 */
export function versionText(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  const out: string[] = [];
  walk(content as JsonNode, out);
  return out.join("").replace(/\n{2,}/g, "\n").trim();
}

/** 与编辑器状态栏一致：只统计非空白字符。 */
export function versionChars(content: unknown): number {
  return versionText(content).replace(/\s/g, "").length;
}

export function versionPreview(content: unknown, limit = 110): string {
  const text = versionText(content).replace(/\s+/g, " ").trim();
  if (!text) return "（空白文档）";
  return text.length > limit ? text.slice(0, limit) + "…" : text;
}

export function parseVersionContent(raw: string): unknown {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || (value as JsonNode).type !== "doc") return null;
    if (!Array.isArray((value as JsonNode).content)) return null;
    return value;
  } catch { return null; }
}

export function formatVersionTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const time = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, now)) return "今天 " + time;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "昨天 " + time;
  const day = date.toLocaleDateString("zh-CN", date.getFullYear() === now.getFullYear() ? { month: "numeric", day: "numeric" } : { year: "numeric", month: "numeric", day: "numeric" });
  return day + " " + time;
}

export function versionLabel(kind: VersionKind): string {
  return kind === "auto" ? "自动保存" : "手动保存";
}
