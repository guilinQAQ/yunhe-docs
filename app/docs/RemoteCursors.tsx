"use client";
import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";

type Person = { userId: string; name: string; selectionFrom?: number | null; selectionTo?: number | null };
type Cursor = { key: string; name: string; left: number; top: number; height: number; color: string };
const COLORS = ["#e0664b", "#3f7fbf", "#7a5bbf", "#2f8f6b", "#c07b2c", "#c04b7a"];
const colorFor = (userId: string) => COLORS[[...userId].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLORS.length];

// 轮询同步下的“远程光标”：通过 ref 保存最新 presence 并用 rAF 合批测量，避免每秒重建监听与同步强制回流。
export default function RemoteCursors({ editor, presence, userId }: { editor: Editor | null; presence: Person[]; userId: string }) {
  const [cursors, setCursors] = useState<Cursor[]>([]);
  const presenceRef = useRef(presence);
  const userIdRef = useRef(userId);
  const scheduleRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    presenceRef.current = presence;
    userIdRef.current = userId;
    scheduleRef.current?.();
  }, [presence, userId]);

  useEffect(() => {
    if (!editor) return;
    let active = true;
    let rafId = 0;
    const measure = () => {
      rafId = 0;
      if (!active || editor.isDestroyed) return;
      const list = presenceRef.current;
      const selfId = userIdRef.current;
      if (!list.length) {
        setCursors((current) => (current.length ? [] : current));
        return;
      }
      const container = editor.view.dom.closest(".document-paper") as HTMLElement | null;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next: Cursor[] = [];
      for (const person of list) {
        if (person.userId === selfId) continue;
        const from = person.selectionFrom;
        if (typeof from !== "number" || from < 0 || from > editor.state.doc.content.size) continue;
        try {
          const coords = editor.view.coordsAtPos(from);
          next.push({
            key: person.userId,
            name: person.name || "协作者",
            left: Math.round(coords.left - rect.left),
            top: Math.round(coords.top - rect.top),
            height: Math.max(14, Math.round(coords.bottom - coords.top)),
            color: colorFor(person.userId),
          });
        } catch {
          // 位置可能在一次远端更新后失效，忽略即可
        }
      }
      setCursors((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    const schedule = () => {
      if (!active || rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };
    scheduleRef.current = schedule;
    schedule();
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    editor.on("transaction", schedule);
    return () => {
      active = false;
      scheduleRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      editor.off("transaction", schedule);
    };
  }, [editor]);
  return <div className="remote-cursors" aria-hidden="true">{cursors.map(cursor => <span key={cursor.key} className="remote-caret" style={{ left: cursor.left, top: cursor.top, height: cursor.height, backgroundColor: cursor.color }}><em style={{ backgroundColor: cursor.color }}>{cursor.name}</em></span>)}</div>;
}
