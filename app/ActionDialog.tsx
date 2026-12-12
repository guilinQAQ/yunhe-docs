"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

export type ActionDialogSpec =
  | {
      kind: "confirm";
      title: string;
      message: string;
      confirmLabel?: string;
      cancelLabel?: string;
      danger?: boolean;
      resolve: (confirmed: boolean) => void;
    }
  | {
      kind: "prompt";
      title: string;
      message?: string;
      label: string;
      placeholder?: string;
      defaultValue?: string;
      maxLength?: number;
      confirmLabel?: string;
      cancelLabel?: string;
      resolve: (value: string | null) => void;
    };

// 基于原生 <dialog>.showModal() 实现确认/输入弹窗，自带顶层渲染、inert 页面锁定、Esc 退出与焦点归位。
export default function ActionDialog({
  spec,
  onDone,
}: {
  spec: ActionDialogSpec | null;
  onDone: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const resolvedRef = useRef(false);
  const titleId = useId();
  const inputId = useId();
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!spec || !dialog) return;
    resolvedRef.current = false;
    setDraft(spec.kind === "prompt" ? spec.defaultValue ?? "" : "");
    if (!dialog.open) dialog.showModal();

    const finishDismiss = () => {
      dialog.returnValue = "";
      if (!resolvedRef.current) {
        resolvedRef.current = true;
        if (spec.kind === "confirm") spec.resolve(false);
        else spec.resolve(null);
      }
      onDone();
    };
    dialog.addEventListener("close", finishDismiss);

    // Safari 尚不支持 closedby="any"，按指针按下+松开均在弹窗边界外才触发轻点关闭。
    let pressedOutside = false;
    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) dialog.close();
      pressedOutside = false;
    };
    const needsFallback = typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype);
    if (needsFallback) {
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
    }

    return () => {
      dialog.removeEventListener("close", finishDismiss);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      }
      if (dialog.open) dialog.close();
    };
  }, [spec, onDone]);

  function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!spec) return;
    resolvedRef.current = true;
    if (spec.kind === "confirm") {
      spec.resolve(true);
    } else {
      spec.resolve(draft);
    }
    dialogRef.current?.close("confirm");
  }

  function handleCancel() {
    dialogRef.current?.close("cancel");
  }

  return (
    <dialog
      ref={dialogRef}
      className="yunhe-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      {spec ? (
        <form onSubmit={handleConfirm}>
          <h1 id={titleId} className="yunhe-dialog-title">
            {spec.title}
          </h1>
          {spec.message ? <p className="yunhe-dialog-message">{spec.message}</p> : null}
          {spec.kind === "prompt" ? (
            <div className="yunhe-dialog-field">
              <label htmlFor={inputId}>{spec.label}</label>
              <input
                id={inputId}
                autoFocus
                value={draft}
                maxLength={spec.maxLength ?? 80}
                placeholder={spec.placeholder}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
          ) : null}
          <div className="yunhe-dialog-actions">
            <button
              type="button"
              className="yunhe-dialog-cancel"
              autoFocus={spec.kind === "confirm" && Boolean(spec.danger)}
              onClick={handleCancel}
            >
              {spec.cancelLabel || "取消"}
            </button>
            <button
              type="submit"
              className={"yunhe-dialog-confirm" + (spec.kind === "confirm" && spec.danger ? " danger" : "")}
              autoFocus={spec.kind === "confirm" && !spec.danger}
            >
              {spec.confirmLabel || "确定"}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
