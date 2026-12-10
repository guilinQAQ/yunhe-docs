"use client";
import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";

type Person = { userId: string; name: string; selectionFrom?: number | null; selectionTo?: number | null };
type Cursor = { key: string; name: string; left: number; top: number; height: number; color: string };
const COLORS = ["#e0664b", "#3f7fbf", "#7a5bbf", "#2f8f6b", "#c07b2c", "#c04b7a"];
const colorFor = (userId: string) => COLORS[[...userId].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLORS.length];

// 轮询同步下的“远程光标”：根据协作者上报的选区位置测量坐标，在纸张上画一条带名字的光标线。
export default function RemoteCursors({ editor, presence, userId }: { editor: Editor | null; presence: Person[]; userId: string }) {
  const [cursors, setCursors] = useState<Cursor[]>([]);
  useEffect(() => {
    if (!editor) return;
    let active = true;
    const measure = () => {
      if (!active || editor.isDestroyed) return;
      const container = editor.view.dom.closest(".document-paper") as HTMLElement | null;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const next: Cursor[] = [];
      for (const person of presence) {
        if (person.userId === userId) continue;
        const from = person.selectionFrom;
        if (typeof from !== "number" || from < 0 || from > editor.state.doc.content.size) continue;
        try {
          const coords = editor.view.coordsAtPos(from);
          next.push({ key: person.userId, name: person.name || "协作者", left: Math.round(coords.left - rect.left), top: Math.round(coords.top - rect.top), height: Math.max(14, Math.round(coords.bottom - coords.top)), color: colorFor(person.userId) });
        } catch { /* 位置可能在一次远端更新后失效，忽略即可 */ }
      }
      setCursors(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    measure();
    const interval = setInterval(measure, 700);
    const onScroll = () => measure();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    editor.on("transaction", measure);
    return () => { active = false; clearInterval(interval); window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onScroll); editor.off("transaction", measure); };
  }, [editor, presence, userId]);
  return <div className="remote-cursors" aria-hidden="true">{cursors.map(cursor => <span key={cursor.key} className="remote-caret" style={{ left: cursor.left, top: cursor.top, height: cursor.height, backgroundColor: cursor.color }}><em style={{ backgroundColor: cursor.color }}>{cursor.name}</em></span>)}</div>;
}
