"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ArrowDown, ArrowUp, Search, X } from "lucide-react";
import { findDocumentMatches, replaceAllDocumentMatches, type SearchMatch } from "./document-search";
import "./find-replace.css";

type SearchOptions = { query: string; caseSensitive: boolean; active: number };
type Props = { editor: Editor | null; canEdit: boolean; onClose: () => void };

export default function FindReplace({ editor, canEdit, onClose }: Props) {
  const [query, setQuery] = useState(""), [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false), [active, setActive] = useState(0);
  const [revision, setRevision] = useState(0), [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const key = useMemo(() => new PluginKey<{ options: SearchOptions; decorations: DecorationSet }>("yunhe-document-search"), []);
  const matches: SearchMatch[] = useMemo(() => {
    if (!editor || revision < 0) return [];
    return findDocumentMatches(editor.state.doc, query, caseSensitive);
  }, [editor, query, caseSensitive, revision]);
  const index = Math.min(active, Math.max(0, matches.length - 1));

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!editor) return;
    editor.registerPlugin(new Plugin({
      key,
      state: {
        init: () => ({ options: { query: "", caseSensitive: false, active: 0 }, decorations: DecorationSet.empty }),
        apply(transaction, previous) {
          const options = transaction.getMeta(key) as SearchOptions | undefined;
          if (!transaction.docChanged && !options) return previous;
          const current = options || previous.options;
          const found = findDocumentMatches(transaction.doc, current.query, current.caseSensitive);
          return { options: current, decorations: DecorationSet.create(transaction.doc, found.map((match, i) => Decoration.inline(match.from, match.to, { class: i === Math.min(current.active, found.length - 1) ? "document-search-match current" : "document-search-match" }))) };
        },
      },
      props: { decorations: state => key.getState(state)?.decorations },
    }));
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) setRevision(value => value + 1);
    };
    editor.on("transaction", changed);
    return () => { editor.off("transaction", changed); if (!editor.isDestroyed) editor.unregisterPlugin(key); };
  }, [editor, key]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(key, { query, caseSensitive, active: index }));
  }, [editor, key, query, caseSensitive, index, revision]);

  function navigate(direction: number) {
    if (!editor) return;
    const latest = findDocumentMatches(editor.state.doc, query, caseSensitive);
    if (!latest.length) return;
    const next = (Math.min(active, latest.length - 1) + direction + latest.length) % latest.length;
    setActive(next);
    editor.commands.setTextSelection(latest[next]);
    editor.commands.scrollIntoView();
  }
  function replaceCurrent() {
    if (!editor || !canEdit || !editor.isEditable) return;
    const latest = findDocumentMatches(editor.state.doc, query, caseSensitive);
    const match = latest[Math.min(active, latest.length - 1)];
    if (!match) return;
    editor.view.dispatch(editor.state.tr.insertText(replacement, match.from, match.to).scrollIntoView());
    setMessage("已替换 1 处，可在编辑器中撤销。");
  }
  function replaceAll() {
    if (!editor || !canEdit || !editor.isEditable) return;
    try {
    const result = replaceAllDocumentMatches(editor.state.tr, query, replacement, caseSensitive);
    if (result.count) editor.view.dispatch(result.transaction);
    setActive(0);
    setMessage(`已替换 ${result.count} 处，可在编辑器中撤销。`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "替换未完成，请重试。"); }
  }
  function close() { onClose(); editor?.commands.focus(); }

  return <section className="document-find-panel" aria-label="查找与替换" onKeyDown={event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <div className="document-find-top"><strong><Search size={15}/>查找与替换</strong><button type="button" aria-label="关闭查找" onClick={close}><X size={17}/></button></div>
    <div className="document-find-row">
      <input ref={input} aria-label="查找内容" placeholder="在文档中查找" maxLength={200} value={query} onChange={event => { setQuery(event.target.value); setActive(0); setMessage(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); navigate(event.shiftKey ? -1 : 1); } }}/>
      <span className="document-find-count" role="status">{query ? matches.length ? `${index + 1} / ${matches.length}` : "无结果" : "0 / 0"}</span>
      <button type="button" aria-label="上一个结果" title="上一个结果（Shift+Enter）" disabled={!matches.length} onClick={() => navigate(-1)}><ArrowUp size={16}/></button>
      <button type="button" aria-label="下一个结果" title="下一个结果（Enter）" disabled={!matches.length} onClick={() => navigate(1)}><ArrowDown size={16}/></button>
    </div>
    <label className="document-find-case"><input type="checkbox" checked={caseSensitive} onChange={event => { setCaseSensitive(event.target.checked); setActive(0); }}/><span>区分大小写</span></label>
    {canEdit ? <div className="document-find-row replacement-row"><input aria-label="替换为" placeholder="替换为（留空即删除）" maxLength={4000} value={replacement} onChange={event => setReplacement(event.target.value)}/><button type="button" className="replace-action" disabled={!matches.length} onClick={replaceCurrent}>替换</button><button type="button" className="replace-action" disabled={!matches.length} onClick={replaceAll}>全部替换</button></div> : <p className="document-find-readonly">当前为只读文档，可以查找，不能替换。</p>}
    {message && <p className="document-find-message" role="status">{message}</p>}
  </section>;
}
