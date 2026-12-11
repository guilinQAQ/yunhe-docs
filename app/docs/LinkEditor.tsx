"use client";

import { useEffect, useRef, useState } from "react";
import { getMarkRange, createMappablePosition as plainPosition, getUpdatedPosition as mapPlainPosition, type Editor, type MappablePosition } from "@tiptap/core";
import { createMappablePosition, getUpdatedPosition } from "@tiptap/extension-collaboration";
import type { Transaction } from "@tiptap/pm/state";
import { Link2, Unlink, X } from "lucide-react";
import { normalizeDocumentLink } from "./link-utils";
import "./link-editor.css";

type Target = {
  from: MappablePosition;
  to: MappablePosition;
  text: string;
  collapsed: boolean;
  collaborative: boolean;
  invalid: boolean;
};

type InitialLinkState = {
  existingHref: string;
  text: string;
  collapsed: boolean;
};

function inspectLinkSelection(editor: Editor | null): InitialLinkState {
  if (!editor || editor.isDestroyed) return { existingHref: "", text: "", collapsed: true };
  const { state } = editor;
  let { from, to } = state.selection;
  const markType = state.schema.marks.link;
  if (from === to && markType) {
    const range = getMarkRange(state.selection.$from, markType);
    if (range) {
      from = range.from;
      to = range.to;
    }
  }
  const text = state.doc.textBetween(from, to, "\n");
  let existingHref = "";
  state.doc.nodesBetween(from, to, (node) => {
    const mark = node.marks.find((item) => item.type === markType);
    if (mark && !existingHref) existingHref = String(mark.attrs.href || "");
  });
  return { existingHref, text, collapsed: from === to };
}

export default function LinkEditor({ editor, canEdit, onClose }: { editor: Editor | null; canEdit: boolean; onClose: () => void }) {
  const [initial] = useState<InitialLinkState>(() => inspectLinkSelection(editor));
  const [href, setHref] = useState(initial.existingHref);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const hasLink = Boolean(initial.existingHref);
  const selectedText = initial.text;
  const insert = initial.collapsed;
  const target = useRef<Target | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const { state } = editor;
    let { from, to } = state.selection;
    const markType = state.schema.marks.link;
    if (from === to && markType) {
      const range = getMarkRange(state.selection.$from, markType);
      if (range) {
        from = range.from;
        to = range.to;
      }
    }
    const text = state.doc.textBetween(from, to, "\n");
    let collaborative = true;
    let start: MappablePosition;
    let end: MappablePosition;
    try {
      start = createMappablePosition(from, state);
      end = createMappablePosition(to, state);
    } catch {
      collaborative = false;
      start = plainPosition(from);
      end = plainPosition(to);
    }
    target.current = { from: start, to: end, text, collapsed: from === to, collaborative, invalid: false };
    const update = ({ transaction }: { transaction: Transaction }) => {
      const current = target.current;
      if (!current || !transaction.docChanged || editor.isDestroyed) return;
      try {
        current.from = current.collaborative
          ? getUpdatedPosition(current.from, transaction, editor.state).position
          : mapPlainPosition(current.from, transaction).position;
        current.to = current.collaborative
          ? getUpdatedPosition(current.to, transaction, editor.state).position
          : mapPlainPosition(current.to, transaction).position;
      } catch {
        current.invalid = true;
      }
    };
    editor.on("transaction", update);
    input.current?.focus();
    return () => {
      editor.off("transaction", update);
      target.current = null;
    };
  }, [editor]);

  function close() {
    onClose();
    if (editor && !editor.isDestroyed) editor.commands.focus();
  }

  function currentRange() {
    if (!editor || editor.isDestroyed || !canEdit || !editor.isEditable) {
      setError("你当前没有编辑权限，无法修改链接。");
      return null;
    }
    const current = target.current;
    if (!current || current.invalid) {
      setError("文档内容已变化，请重新选中文字后编辑链接。");
      return null;
    }
    const from = current.from.position;
    const to = current.to.position;
    if (
      from < 1 ||
      to < from ||
      to > editor.state.doc.content.size ||
      (!current.collapsed && (from === to || editor.state.doc.textBetween(from, to, "\n") !== current.text))
    ) {
      setError("选中的文字已被协作者修改，请关闭窗口并重新选择。");
      return null;
    }
    return { from, to };
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const url = normalizeDocumentLink(href);
    if (!url) {
      setError("请输入完整的 https://、http:// 或 mailto: 地址，不支持脚本和相对地址。");
      input.current?.focus();
      return;
    }
    const range = currentRange();
    if (!range || !editor) return;
    const attributes = { href: url, target: "_blank", rel: "noopener noreferrer nofollow" };
    const done = insert
      ? editor
          .chain()
          .setTextSelection(range)
          .insertContent({ type: "text", text: label.trim() || url, marks: [{ type: "link", attrs: attributes }] })
          .command(({ tr, state }) => {
            tr.removeStoredMark(state.schema.marks.link);
            return true;
          })
          .run()
      : editor.chain().setTextSelection(range).setLink(attributes).run();
    if (!done) {
      setError("此处无法添加链接，请选择正文中的文字后重试。");
      return;
    }
    close();
  }

  function remove() {
    const range = currentRange();
    if (!range || !editor) return;
    if (editor.chain().setTextSelection(range).unsetLink().run()) close();
  }

  return (
    <div className="link-editor-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section
        ref={dialog}
        className="link-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-editor-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (event.key === "Tab") {
            const controls = Array.from(
              dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),a[href]") || [],
            );
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <header>
          <h2 id="link-editor-title">
            <Link2 size={19} />
            {hasLink ? "编辑链接" : "插入链接"}
          </h2>
          <button type="button" aria-label="关闭链接编辑" onClick={close}>
            <X size={19} />
          </button>
        </header>
        <form onSubmit={save}>
          {insert ? (
            <label>
              显示文字
              <input
                aria-label="链接显示文字"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="留空则显示链接地址"
                maxLength={1000}
                disabled={!canEdit}
              />
            </label>
          ) : (
            <div className="link-selected-text">
              <span>已选文字</span>
              <p>{selectedText || "选中的内容"}</p>
            </div>
          )}
          <label>
            链接地址
            <input
              ref={input}
              aria-label="链接地址"
              aria-describedby="link-address-hint"
              value={href}
              onChange={(event) => {
                setHref(event.target.value);
                setError("");
              }}
              placeholder="https://example.com"
              maxLength={2048}
              autoComplete="off"
              spellCheck={false}
              disabled={!canEdit}
            />
          </label>
          <p id="link-address-hint" className="link-editor-hint">
            支持网页和邮件地址。保存后，链接会随文档一起同步。
          </p>
          {error && <p role="alert" className="link-editor-error">{error}</p>}
          {!canEdit && <p className="link-editor-error">此文档当前为只读，无法修改链接。</p>}
          <footer>
            {hasLink && (
              <button type="button" className="link-editor-remove" disabled={!canEdit} onClick={remove}>
                <Unlink size={14} />
                移除链接
              </button>
            )}
            <span />
            <button type="button" className="link-editor-cancel" onClick={close}>
              取消
            </button>
            <button type="submit" className="link-editor-save" disabled={!canEdit || !editor}>
              保存链接
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
