import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";

export type SearchMatch = { from: number; to: number };

/** Match text across formatting marks, never across paragraphs or inline atoms. */
export function findDocumentMatches(doc: ProseMirrorNode, query: string, caseSensitive = false): SearchMatch[] {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "gu" : "giu");
  const matches: SearchMatch[] = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    let text = "", start = position + 1;
    const flush = () => {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text))) matches.push({ from: start + match.index, to: start + match.index + match[0].length });
      text = "";
    };
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!text) start = position + 1 + offset;
        text += child.text || "";
      } else flush();
    });
    flush();
    return false;
  });
  return matches;
}

/** One transaction preserves undo grouping and prevents offsets drifting. */
export function replaceAllDocumentMatches(transaction: Transaction, query: string, replacement: string, caseSensitive = false) {
  const matches = findDocumentMatches(transaction.doc, query, caseSensitive);
  // Keep one replacement transaction below the collaboration update budget.
  if (matches.length > 256 || (new TextEncoder().encode(replacement).length + 128) * matches.length > 48_000) {
    throw new Error("一次替换内容过多，请缩短替换文字，或使用逐项替换。");
  }
  for (const match of [...matches].reverse()) transaction.insertText(replacement, match.from, match.to);
  return { transaction, count: matches.length };
}
