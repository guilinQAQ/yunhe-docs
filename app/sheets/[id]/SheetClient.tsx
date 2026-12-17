"use client";
import {lazy,memo,Suspense,useCallback,useEffect,useMemo,useRef,useState} from "react";
import {AlertCircle,AlignCenter,AlignLeft,AlignRight,ArrowDown,ArrowLeft,ArrowUp,Bold,CheckCheck,ClipboardPaste,Columns3,Copy,Download,Eye,FileSpreadsheet,Italic,LoaderCircle,PaintBucket,Palette,Pin,Printer,Redo2,RefreshCw,Rows3,Search,Table,Undo2,Upload,X} from "lucide-react";
import {cellName,columnLabel,displayValue,formatCellDisplay,type CellNumberFormat} from "../formula";
import {conditionalMatches,type ConditionalRule,type ValidationRule} from "../sheet-rules";
import {type SheetChart} from "../sheet-charts";
import {type PivotConfig} from "../sheet-pivot";
import {connectRealtime,type RealtimeConnection,type RealtimeStatus} from "../../realtime";
import {downloadPdfJob} from "../../pdf-client";
import {createDesktopPdfBlob,hasDesktopPdfExport} from "../../desktop-bridge";
import ActionDialog, {type ActionDialogSpec} from "../../ActionDialog";
import "../sheet.css";

const SheetRulesPanel = lazy(() => import("../SheetRulesPanel"));
const SheetChartsPanel = lazy(() => import("../SheetChartsPanel"));
const SheetPivotPanel = lazy(() => import("../SheetPivotPanel"));

type Role = "owner" | "editor" | "viewer";
type SheetPage = { id: string; name: string; cols: number; rows: number };
type SheetMeta = { id: string; name: string; cols: number; rows: number; updatedAt: string; role: Role; pageId: string; pageName: string; pages: SheetPage[] };
type CellAlign = "left" | "center" | "right";
type SheetCell = { value: string; updatedAt: string; bold: boolean; italic: boolean; color: string | null; background: string | null; align: CellAlign; numberFormat: CellNumberFormat; border: boolean };
type Merge = { start: string; end: string };
type Snapshot = { sheet: SheetMeta; cells: { cell: string; value: string; bold?: boolean; italic?: boolean; color?: string | null; background?: string | null; align?: string; numberFormat?: string; border?: boolean; updatedAt: string }[]; merges?: Merge[]; conditional?: ConditionalRule[]; validations?: ValidationRule[]; charts?: SheetChart[]; pivot?: PivotConfig | null };
type Selection = { col: number; row: number };
type EditState = { cell: string; col: number; row: number; draft: string };
type FatalError = { kind: "auth" | "missing" | "network"; message: string };
type Direction = "up" | "down" | "left" | "right";

export default function SheetClient({ id }: { id: string }) {
  return <SheetEditor key={id} id={id} />;
}

function normalizeCell(item: Snapshot["cells"][number]): SheetCell {
  return {
    value: item.value,
    updatedAt: item.updatedAt,
    bold: Boolean(item.bold),
    italic: Boolean(item.italic),
    color: item.color || null,
    background: item.background || null,
    align: (item.align === "center" || item.align === "right" ? item.align : "left") as CellAlign,
    numberFormat: (["number", "percent", "currency"].includes(String(item.numberFormat)) ? item.numberFormat : "general") as CellNumberFormat,
    border: Boolean(item.border),
  };
}

function mergeCells(previous: Record<string, SheetCell>, incoming: Snapshot["cells"], inflight: Set<string>, editingCell: string | null) {
  const next: Record<string, SheetCell> = {};
  const incomingCells = new Set(incoming.map((item) => item.cell));
  for (const [cell, local] of Object.entries(previous)) {
    if (!incomingCells.has(cell) && (inflight.has(cell) || cell === editingCell)) next[cell] = local;
  }
  for (const item of incoming) {
    if (item.cell === editingCell || inflight.has(item.cell)) continue;
    const local = previous[item.cell];
    if (local && local.updatedAt && item.updatedAt && local.updatedAt > item.updatedAt) next[item.cell] = local;
    else next[item.cell] = normalizeCell(item);
  }
  const previousKeys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  if (previousKeys.length === nextKeys.length && nextKeys.every((cell) => {
    const a = previous[cell], b = next[cell];
    return a && b && a.value === b.value && a.updatedAt === b.updatedAt && a.bold === b.bold && a.italic === b.italic && a.color === b.color && a.background === b.background && a.align === b.align && a.numberFormat === b.numberFormat && a.border === b.border;
  })) return previous;
  return next;
}

function parseCellRef(cell: string): { col: number; row: number } | null {
  const match = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/.exec(cell.trim().toUpperCase());
  if (!match) return null;
  let col = 0;
  for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
  return { col, row: Number(match[2]) };
}

function safeDownloadFilename(name: string) {
  return (name || "表格").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 80) || "表格";
}

function escapeCsvCell(value: string) {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

function downloadSheetCsvPure(name: string, cols: number, rows: number, cells: Record<string, SheetCell>) {
  const lookup = (cell: string) => cells[cell]?.value;
  const cache = new Map<string, number | null>();
  const lines: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const line: string[] = [];
    for (let col = 0; col < cols; col += 1) {
      const cell = cellName(col, row);
      const raw = cells[cell]?.value ?? "";
      const text = raw.startsWith("=") ? displayValue(cell, raw, lookup, cache) : raw;
      line.push(escapeCsvCell(text));
    }
    lines.push(line.join(","));
  }
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeDownloadFilename(name) + ".csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type GridCellProps = {
  cell: string;
  col: number;
  row: number;
  rowSpan?: number;
  colSpan?: number;
  isMerged: boolean;
  style?: SheetCell;
  display: string;
  condBg?: string;
  condColor?: string;
  condBold?: boolean;
  isEditing: boolean;
  editDraft: string;
  isSelected: boolean;
  isActive: boolean;
  readOnly: boolean;
  onSelect: (col: number, row: number, shiftKey: boolean, target: HTMLDivElement) => void;
  onStartEdit: (cell: string, col: number, row: number) => void;
  onCellKeyDown: (event: React.KeyboardEvent<HTMLDivElement>, col: number, row: number, cell: string) => void;
  onEditChange: (value: string) => void;
  onEditKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onCommitEdit: () => void;
};

const GridCell = memo(function GridCell({
  cell,
  col,
  row,
  rowSpan,
  colSpan,
  isMerged,
  style,
  display,
  condBg,
  condColor,
  condBold,
  isEditing,
  editDraft,
  isSelected,
  isActive,
  readOnly,
  onSelect,
  onStartEdit,
  onCellKeyDown,
  onEditChange,
  onEditKeyDown,
  onCommitEdit,
}: GridCellProps) {
  const raw = style?.value ?? "";
  const bg = condBg || style?.background || undefined;
  const tdStyle = bg || style?.border ? { background: bg, border: style?.border ? "1px solid #7fa38f" : undefined } : undefined;
  const inline = {
    fontWeight: condBold ? 700 : style?.bold ? 700 : 400,
    fontStyle: style?.italic ? "italic" : "normal",
    color: condColor || style?.color || undefined,
    textAlign: (style?.align || "left") as CellAlign,
  };
  return (
    <td
      rowSpan={rowSpan}
      colSpan={colSpan}
      className={(isSelected ? "selected " : "") + (isActive ? "active " : "") + (raw.startsWith("=") ? "has-formula " : "") + (isMerged ? "merged" : "")}
      style={tdStyle}
    >
      {isEditing ? (
        <input
          className="sheet-input"
          autoFocus
          maxLength={4000}
          value={editDraft}
          aria-label={"编辑 " + cell}
          onChange={(event) => onEditChange(event.target.value)}
          onFocus={(event) => {
            const length = event.currentTarget.value.length;
            event.currentTarget.setSelectionRange(length, length);
          }}
          onKeyDown={onEditKeyDown}
          onBlur={onCommitEdit}
        />
      ) : (
        <div
          className="sheet-cell"
          data-cell={cell}
          role="gridcell"
          tabIndex={isActive ? 0 : -1}
          aria-label={cell + (raw ? "：" + raw : "：空白")}
          aria-readonly={readOnly}
          title={raw || undefined}
          style={inline}
          onClick={(event) => onSelect(col, row, event.shiftKey, event.currentTarget)}
          onDoubleClick={() => onStartEdit(cell, col, row)}
          onKeyDown={(event) => onCellKeyDown(event, col, row, cell)}
        >
          <span>{display}</span>
        </div>
      )}
    </td>
  );
});

function SheetEditor({ id }: { id: string }) {
  const [meta, setMeta] = useState<SheetMeta | null>(null);
  const [cells, setCells] = useState<Record<string, SheetCell>>({});
  const [title, setTitle] = useState("");
  const [activePageId, setActivePageId] = useState<string | null>(() =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("page") : null,
  );
  const activePageRef = useRef<string | null>(activePageId);
  const realtimeRef = useRef<RealtimeConnection | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>("closed");
  const loadRef = useRef<((silent: boolean, page?: string | null) => Promise<void>) | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const [dialogSpec, setDialogSpec] = useState<ActionDialogSpec | null>(null);
  const snapshotFpRef = useRef({
    meta: "",
    merges: "",
    conditional: "",
    validations: "",
    charts: "",
    pivot: "",
  });
  const [pageBusy, setPageBusy] = useState(false);
  const [conditionalRules, setConditionalRules] = useState<ConditionalRule[]>([]);
  const [validationRules, setValidationRules] = useState<ValidationRule[]>([]);
  const [rulesMode, setRulesMode] = useState<"conditional"|"validation"|null>(null);
  const [charts, setCharts] = useState<SheetChart[]>([]);
  const [chartsMode, setChartsMode] = useState(false);
  const [pivotMode, setPivotMode] = useState(false);
  const [pivotConfig, setPivotConfig] = useState<PivotConfig | null>(null);
  const pivotDirtyRef = useRef(false);
  const pivotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<FatalError | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [selection, setSelection] = useState<Selection>({ col: 0, row: 0 });
  const [rangeEnd, setRangeEnd] = useState<Selection | null>(null);
  const [merges, setMerges] = useState<Merge[]>([]);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [resizing, setResizing] = useState(false);
  const [notice, setNotice] = useState("");
  const [freezeFirst, setFreezeFirst] = useState(() => {
    if (typeof window === "undefined") return false;
    try { return localStorage.getItem("yunhe:sheet-freeze:" + id) === "1"; } catch { return false; }
  });

  const gridRef = useRef<HTMLDivElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [formulaDraft, setFormulaDraft] = useState<string | null>(null);
  const [formulaEditing, setFormulaEditing] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const formulaInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const clipboardRef = useRef("");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const undoStack = useRef<{ cell: string; before: string; after: string }[]>([]);
  const redoStack = useRef<{ cell: string; before: string; after: string }[]>([]);
  const syncHistoryFlags = useCallback(() => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);
  const aliveRef = useRef(true);
  const editingRef = useRef<EditState | null>(null);
  const inflightRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef(0);
  const committedRef = useRef(false);
  const titleFocusedRef = useRef(false);
  const pollingRef = useRef(false);
  const saveFailedRef = useRef(false);

  const canEdit = meta?.role !== "viewer";
  const cols = meta?.cols ?? 12;
  const rows = meta?.rows ?? 30;
  const activeCell = cellName(selection.col, selection.row);
  const pageSuffix = activePageId ? "?page=" + encodeURIComponent(activePageId) : "";

  useEffect(() => {
    aliveRef.current = true;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pendingRef.current > 0 || saveFailedRef.current || pivotDirtyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      aliveRef.current = false;
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (pivotTimerRef.current) {
        clearTimeout(pivotTimerRef.current);
        pivotTimerRef.current = null;
      }
      pdfAbortRef.current?.abort();
    };
  }, []);
  useEffect(() => { editingRef.current = editing; }, [editing]);
  useEffect(() => { activePageRef.current = activePageId; }, [activePageId]);

  const askConfirm = useCallback((options: Omit<Extract<ActionDialogSpec, { kind: "confirm" }>, "kind" | "resolve">) =>
    new Promise<boolean>((resolve) => {
      setDialogSpec({ kind: "confirm", ...options, resolve });
    }), []);

  const askPrompt = useCallback((options: Omit<Extract<ActionDialogSpec, { kind: "prompt" }>, "kind" | "resolve">) =>
    new Promise<string | null>((resolve) => {
      setDialogSpec({ kind: "prompt", ...options, resolve });
    }), []);

  const load = useCallback(async (silent: boolean, requestedPage?: string | null) => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    try {
      const pageId = requestedPage ?? activePageId;
      const pageQuery = pageId ? "?page=" + encodeURIComponent(pageId) : "";
      const response = await fetch("/api/sheets/" + id + pageQuery, { cache: "no-store" });
      if (response.status === 401) {
        if (!silent) setFatal({ kind: "auth", message: "请先登录云合账号，再打开这份表格。" });
        else {
          saveFailedRef.current = true;
          setSaveState("error");
          setNotice("登录状态已失效，请重新登录以继续同步修改。");
        }
        return;
      }
      if (response.status === 404) {
        if (!silent) setFatal({ kind: "missing", message: "表格不存在或你没有访问权限。" });
        else {
          saveFailedRef.current = true;
          setSaveState("error");
          setNotice("当前表格已不可访问或已被移除，无法继续保存。");
        }
        return;
      }
      const data = await response.json().catch(() => ({})) as Snapshot & { error?: string };
      if (!response.ok) throw new Error(data.error || "表格加载失败，请稍后重试。");
      if (!aliveRef.current) return;
      if (activePageRef.current && data.sheet.pageId !== activePageRef.current) {
        const stillExists = data.sheet.pages.some((p) => p.id === activePageRef.current);
        if (stillExists) return;
        activePageRef.current = data.sheet.pageId;
        setNotice("当前工作表已被其他成员删除，已自动切换到“" + data.sheet.pageName + "”。");
      }
      const fp = snapshotFpRef.current;
      const metaFp = JSON.stringify(data.sheet);
      if (metaFp !== fp.meta) {
        fp.meta = metaFp;
        setMeta(data.sheet);
      }
      setActivePageId((prev) => (prev === data.sheet.pageId ? prev : data.sheet.pageId));
      setReady(true);
      setFatal(null);
      const nextMerges = data.merges ?? [];
      const mergesFp = JSON.stringify(nextMerges);
      if (mergesFp !== fp.merges) {
        fp.merges = mergesFp;
        setMerges(nextMerges);
      }
      const nextCond = data.conditional ?? [];
      const condFp = JSON.stringify(nextCond);
      if (condFp !== fp.conditional) {
        fp.conditional = condFp;
        setConditionalRules(nextCond);
      }
      const nextVal = data.validations ?? [];
      const valFp = JSON.stringify(nextVal);
      if (valFp !== fp.validations) {
        fp.validations = valFp;
        setValidationRules(nextVal);
      }
      const nextCharts = data.charts ?? [];
      const chartsFp = JSON.stringify(nextCharts);
      if (chartsFp !== fp.charts) {
        fp.charts = chartsFp;
        setCharts(nextCharts);
      }
      if (!pivotDirtyRef.current) {
        const nextPivot = data.pivot ?? null;
        const pivotFp = JSON.stringify(nextPivot);
        if (pivotFp !== fp.pivot) {
          fp.pivot = pivotFp;
          setPivotConfig(nextPivot);
        }
      }
      setCells((previous) => mergeCells(previous, data.cells, inflightRef.current, editingRef.current?.cell ?? null));
      if (!titleFocusedRef.current) setTitle((prev) => (prev === data.sheet.name ? prev : data.sheet.name));
      setSaveState((previous) => previous === "saving" || previous === "error" ? previous : "saved");
    } catch (error) {
      if (!aliveRef.current) return;
      const message = error instanceof Error ? error.message : "表格加载失败，请稍后重试。";
      if (!silent) setFatal({ kind: "network", message });
      else setNotice(message);
    } finally {
      pollingRef.current = false;
    }
  }, [id, activePageId]);

  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => {
    if (!ready) return;
    const connection = connectRealtime(id, () => { void loadRef.current?.(true); }, (status) => {
      setRealtimeStatus(status);
    });
    realtimeRef.current = connection;
    return () => { connection.close(); realtimeRef.current = null; setRealtimeStatus("closed"); };
  }, [id, ready]);

  useEffect(() => {
    if (ready) return;
    queueMicrotask(() => void load(false));
  }, [load, ready, retryToken]);

  useEffect(() => {
    if (!ready) return;
    const pollMs = realtimeStatus === "open" ? 8000 : 1500;
    const tick = () => {
      if (document.hidden || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
      void load(true);
    };
    const timer = setInterval(tick, pollMs);
    const onResume = () => {
      if (!document.hidden && (typeof navigator === "undefined" || navigator.onLine !== false)) void load(true);
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("online", onResume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("online", onResume);
    };
  }, [load, ready, realtimeStatus]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const evaluated = useMemo(() => {
    const lookup = (cell: string) => cells[cell]?.value;
    const cache = new Map<string, number | null>();
    const map: Record<string, string> = {};
    for (const [cell, item] of Object.entries(cells)) map[cell] = displayValue(cell, item.value, lookup, cache);
    return map;
  }, [cells]);

  const parsedConditionalRules = useMemo(() => {
    const list: { rule: ConditionalRule; minCol: number; maxCol: number; minRow: number; maxRow: number }[] = [];
    for (const rule of conditionalRules) {
      const [start, end = start] = rule.range.toUpperCase().split(":");
      const a = parseCellRef(start);
      const b = parseCellRef(end);
      if (!a || !b) continue;
      list.push({
        rule,
        minCol: Math.min(a.col, b.col),
        maxCol: Math.max(a.col, b.col),
        minRow: Math.min(a.row, b.row),
        maxRow: Math.max(a.row, b.row),
      });
    }
    return list;
  }, [conditionalRules]);

  const shown = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [cell, item] of Object.entries(cells)) map[cell] = formatCellDisplay(evaluated[cell] ?? item.value, item.numberFormat);
    return map;
  }, [cells, evaluated]);

  useEffect(() => {
    if (!ready || editing) return;
    const target = gridRef.current?.querySelector<HTMLElement>('[data-cell="' + cellName(selection.col, selection.row) + '"]');
    target?.focus({ preventScroll: true });
  }, [ready, selection, editing]);

  function moveSelection(col: number, row: number, direction: Direction) {
    const next = {
      up: { col, row: row - 1 },
      down: { col, row: row + 1 },
      left: { col: col - 1, row },
      right: { col: col + 1, row },
    }[direction];
    setSelection({ col: Math.max(0, Math.min(cols - 1, next.col)), row: Math.max(0, Math.min(rows - 1, next.row)) });
    setRangeEnd(null);
  }

  const bounds = useMemo(() => {
    const end = rangeEnd ?? selection;
    return {
      minCol: Math.min(selection.col, end.col), maxCol: Math.max(selection.col, end.col),
      minRow: Math.min(selection.row, end.row), maxRow: Math.max(selection.row, end.row),
    };
  }, [selection, rangeEnd]);
  const selectedCells = useMemo(() => {
    const names: string[] = [];
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) names.push(cellName(col, row));
    }
    return names;
  }, [bounds]);
  const inSelection = (col: number, row: number) => col >= bounds.minCol && col <= bounds.maxCol && row >= bounds.minRow && row <= bounds.maxRow;
  const activeStyle = cells[activeCell];
  const rawActiveValue = activeStyle?.value ?? "";
  const rangeLabel = rangeEnd
    ? cellName(bounds.minCol, bounds.minRow) + ":" + cellName(bounds.maxCol, bounds.maxRow)
    : activeCell;
  const selectionStats = useMemo(() => {
    let count = 0;
    let numeric = 0;
    let sum = 0;
    for (const cell of selectedCells) {
      const raw = (cells[cell]?.value ?? "").trim();
      if (!raw) continue;
      count += 1;
      const evalText = (evaluated[cell] ?? raw).trim();
      const value = Number(evalText.replace(/,/g, ""));
      if (Number.isFinite(value)) { numeric += 1; sum += value; }
    }
    return { count, numeric, sum, average: numeric ? sum / numeric : null };
  }, [cells, evaluated, selectedCells]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 30);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const mergeView = useMemo(() => {
    const starts = new Map<string, { rowSpan: number; colSpan: number }>();
    const covered = new Set<string>();
    for (const merge of merges) {
      const a = parseCellRef(merge.start), b = parseCellRef(merge.end);
      if (!a || !b) continue;
      const minCol = Math.min(a.col, b.col), maxCol = Math.max(a.col, b.col);
      const minRow = Math.min(a.row, b.row), maxRow = Math.max(a.row, b.row);
      const rowSpan = maxRow - minRow + 1, colSpan = maxCol - minCol + 1;
      if (rowSpan * colSpan < 2) continue;
      starts.set(merge.start, { rowSpan, colSpan });
      for (let row = minRow; row <= maxRow; row += 1) {
        for (let col = minCol; col <= maxCol; col += 1) {
          const name = columnLabel(col - 1) + row;
          if (name !== merge.start) covered.add(name);
        }
      }
    }
    return { starts, covered };
  }, [merges]);

  const mergedAtSelection = useMemo(() => {
    for (const merge of merges) {
      const a = parseCellRef(merge.start), b = parseCellRef(merge.end);
      if (!a || !b) continue;
      if (selection.col + 1 >= Math.min(a.col, b.col) && selection.col + 1 <= Math.max(a.col, b.col) && selection.row + 1 >= Math.min(a.row, b.row) && selection.row + 1 <= Math.max(a.row, b.row)) return merge;
    }
    return null;
  }, [merges, selection]);

  async function applyStyle(patch: Partial<Pick<SheetCell, "bold" | "italic" | "color" | "background" | "align" | "numberFormat" | "border">>) {
    if (!meta || !canEdit || !selectedCells.length) return;
    const targetCells = [...selectedCells];
    const previousSnapshot = new Map<string, SheetCell | undefined>();
    setSaveState("saving");
    setCells(previous => {
      const next = { ...previous };
      for (const cell of targetCells) {
        previousSnapshot.set(cell, previous[cell]);
        const base = next[cell] ?? { value: "", updatedAt: "", bold: false, italic: false, color: null, background: null, align: "left" as CellAlign, numberFormat: "general" as CellNumberFormat, border: false };
        next[cell] = { ...base, ...patch };
      }
      return next;
    });
    try {
      for (let index = 0; index < targetCells.length; index += 100) {
        const chunk = targetCells.slice(index, index + 100);
        const response = await fetch("/api/sheets/" + id + "/styles" + pageSuffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cells: chunk.map(cell => ({ cell, ...patch })) }) });
        const data = await response.json().catch(() => ({})) as { cells?: { cell: string; bold: boolean; italic: boolean; color: string | null; background: string | null; align: string; numberFormat: CellNumberFormat; border: boolean; updatedAt: string }[]; error?: string };
        if (!response.ok) throw new Error(data.error || "格式保存失败。");
        if (aliveRef.current && data.cells) {
          setCells(previous => {
            const next = { ...previous };
            for (const item of data.cells!) {
              const base = next[item.cell] ?? { value: "", updatedAt: item.updatedAt, bold: false, italic: false, color: null, background: null, align: "left" as CellAlign, numberFormat: "general" as CellNumberFormat, border: false };
              next[item.cell] = { ...base, bold: item.bold, italic: item.italic, color: item.color, background: item.background, align: (item.align === "center" || item.align === "right" ? item.align : "left") as CellAlign, numberFormat: item.numberFormat, border: item.border, updatedAt: item.updatedAt };
            }
            return next;
          });
        }
      }
      if (aliveRef.current) { saveFailedRef.current = false; setSaveState("saved"); realtimeRef.current?.send(); }
    } catch (error) {
      saveFailedRef.current = true;
      if (aliveRef.current) {
        setCells(previous => {
          const next = { ...previous };
          for (const [cell, prev] of previousSnapshot.entries()) {
            if (prev === undefined) delete next[cell];
            else next[cell] = prev;
          }
          return next;
        });
        setSaveState("error");
        setNotice(error instanceof Error ? error.message : "格式保存失败。");
      }
    }
  }

  async function toggleMerge() {
    if (!meta || !canEdit) return;
    const start = cellName(bounds.minCol, bounds.minRow), end = cellName(bounds.maxCol, bounds.maxRow);
    if (start === end && !mergedAtSelection) { setNotice("请先选择至少两个单元格再合并。"); return; }
    try {
      const response = await fetch("/api/sheets/" + id + "/merges" + pageSuffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start, end, merge: !mergedAtSelection }) });
      const data = await response.json().catch(() => ({})) as { merges?: Merge[]; error?: string };
      if (!response.ok) throw new Error(data.error || "合并操作失败。");
      if (aliveRef.current && data.merges) setMerges(data.merges);
      setSaveState("saved");
      realtimeRef.current?.send();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "合并操作失败。");
    }
  }

  const saveCell = useCallback(async (cell: string, value: string, previousValue?: string) => {
    inflightRef.current.add(cell);
    pendingRef.current += 1;
    setSaveState("saving");
    setCells((previous) => {
      const base = previous[cell] ?? { value: "", updatedAt: "", bold: false, italic: false, color: null, background: null, align: "left" as CellAlign, numberFormat: "general" as CellNumberFormat, border: false };
      return { ...previous, [cell]: { ...base, value } };
    });
    const rollback = () => {
      if (previousValue === undefined || !aliveRef.current) return;
      setCells((previous) => {
        const base = previous[cell];
        return base ? { ...previous, [cell]: { ...base, value: previousValue } } : previous;
      });
      const top = undoStack.current[undoStack.current.length - 1];
      if (top && top.cell === cell && top.after === value && top.before === previousValue) {
        undoStack.current.pop();
        syncHistoryFlags();
      }
    };
    try {
      const response = await fetch("/api/sheets/" + id + "/cells/" + cell + pageSuffix, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value }) });
      const data = await response.json().catch(() => ({})) as { cell?: string; value?: string; updatedAt?: string; error?: string };
      if (!response.ok) {
        rollback();
        throw new Error(data.error || "单元格保存失败，请重试。");
      }
      if (!aliveRef.current) return;
      saveFailedRef.current = false;
      setCells((previous) => {
        const base = previous[cell] ?? { value: "", updatedAt: "", bold: false, italic: false, color: null, background: null, align: "left" as CellAlign, numberFormat: "general" as CellNumberFormat, border: false };
        return { ...previous, [cell]: { ...base, value: String(data.value ?? value), updatedAt: String(data.updatedAt || base.updatedAt) } };
      });
      setMeta((previous) => previous ? { ...previous, updatedAt: data.updatedAt || previous.updatedAt } : previous);
      realtimeRef.current?.send();
    } catch (error) {
      rollback();
      saveFailedRef.current = true;
      if (aliveRef.current) {
        setSaveState("error");
        setNotice(error instanceof Error ? error.message : "单元格保存失败，请重试。");
      }
    } finally {
      inflightRef.current.delete(cell);
      pendingRef.current = Math.max(0, pendingRef.current - 1);
      if (aliveRef.current && pendingRef.current === 0) setSaveState((previous) => previous === "error" || saveFailedRef.current ? "error" : "saved");
    }
  }, [id, pageSuffix, syncHistoryFlags]);

  function commitFormula(direction: Direction | null = null) {
    if (!canEdit) { setFormulaEditing(false); setFormulaDraft(null); return; }
    const before = cells[activeCell]?.value ?? "";
    const draft = formulaDraft ?? before;
    if (draft !== before) {
      undoStack.current.push({ cell: activeCell, before, after: draft });
      if (undoStack.current.length > 80) undoStack.current.shift();
      redoStack.current = [];
      syncHistoryFlags();
      void saveCell(activeCell, draft, before);
    }
    setFormulaEditing(false);
    setFormulaDraft(null);
    if (direction) moveSelection(selection.col, selection.row, direction);
  }

  function findNextCell() {
    const query = findText.trim().toLowerCase();
    if (!query) return;
    const total = rows * cols;
    const start = selection.row * cols + selection.col;
    for (let offset = 1; offset <= total; offset += 1) {
      const index = (start + offset) % total;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const value = (cells[cellName(col, row)]?.value ?? "").toLowerCase();
      if (value.includes(query)) {
        const target = cellName(col, row);
        setSelection({ col, row });
        setRangeEnd(null);
        setFindOpen(false);
        setNotice("已定位到 " + target + "");
        requestAnimationFrame(() => {
          gridRef.current?.querySelector<HTMLElement>('[data-cell="' + target + '"]')?.focus({ preventScroll: true });
        });
        return;
      }
    }
    setNotice("没有找到“" + findText.trim() + "”。");
  }

  function startEdit(cell: string, col: number, row: number, draft?: string) {
    if (!canEdit) return;
    committedRef.current = false;
    setEditing({ cell, col, row, draft: draft ?? cells[cell]?.value ?? "" });
  }

  function commitEdit(move: Direction | null) {
    if (!editing || committedRef.current) return;
    committedRef.current = true;
    const { cell, col, row, draft } = editing;
    setEditing(null);
    if (draft !== (cells[cell]?.value ?? "")) {
      const before = cells[cell]?.value ?? "";
      undoStack.current.push({ cell, before, after: draft });
      if (undoStack.current.length > 80) undoStack.current.shift();
      redoStack.current = [];
      syncHistoryFlags();
      void saveCell(cell, draft, before);
    }
    if (move) moveSelection(col, row, move);
  }

  function cancelEdit() {
    committedRef.current = true;
    setEditing(null);
  }

  function undoCell() {
    const item = undoStack.current.pop();
    if (!item) return;
    redoStack.current.push(item);
    syncHistoryFlags();
    void saveCell(item.cell, item.before);
  }

  function redoCell() {
    const item = redoStack.current.pop();
    if (!item) return;
    undoStack.current.push(item);
    syncHistoryFlags();
    void saveCell(item.cell, item.after);
  }

  function toggleFreeze() {
    setFreezeFirst((current) => {
      const next = !current;
      try { localStorage.setItem("yunhe:sheet-freeze:" + id, next ? "1" : "0"); } catch { /* 忽略 */ }
      return next;
    });
  }

  async function sortSelection(direction: "asc" | "desc") {
    if (!meta || !canEdit) return;
    if (bounds.maxRow <= bounds.minRow) { setNotice("请先选择至少两行再排序。"); return; }
    const valueOf = (cell: string) => cells[cell]?.value ?? "";
    const rowsToSort: { index: number; key: string; values: string[] }[] = [];
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      const values: string[] = [];
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) values.push(valueOf(cellName(col, row)));
      rowsToSort.push({ index: row, key: values[0] ?? "", values });
    }
    rowsToSort.sort((a, b) => {
      if (!a.key && b.key) return 1;
      if (a.key && !b.key) return -1;
      const numericA = Number(a.key), numericB = Number(b.key);
      const result = Number.isFinite(numericA) && Number.isFinite(numericB) && a.key !== "" && b.key !== "" ? numericA - numericB : a.key.localeCompare(b.key, "zh-CN");
      return direction === "asc" ? result : -result;
    });
    const updates: { cell: string; value: string }[] = [];
    rowsToSort.forEach((source, offset) => {
      const targetRow = bounds.minRow + offset;
      source.values.forEach((value, colOffset) => {
        const cell = cellName(bounds.minCol + colOffset, targetRow);
        if (valueOf(cell) !== value) updates.push({ cell, value });
      });
    });
    if (!updates.length) { setNotice("当前选区已经有序。"); return; }
    try {
      const response = await fetch("/api/sheets/" + id + "/cells" + pageSuffix, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cells: updates }) });
      const data = await response.json().catch(() => ({})) as { cells?: { cell: string; value: string; updatedAt: string }[]; error?: string };
      if (!response.ok) throw new Error(data.error || "排序失败。");
      if (aliveRef.current && data.cells) {
        setCells((previous) => {
          const next = { ...previous };
          for (const item of data.cells!) {
            const base = next[item.cell] ?? { value: "", updatedAt: item.updatedAt, bold: false, italic: false, color: null, background: null, align: "left" as CellAlign };
            next[item.cell] = { ...base, value: item.value, updatedAt: item.updatedAt };
          }
          return next;
        });
      }
      setNotice(direction === "asc" ? "已按选区第一列升序排列。" : "已按选区第一列降序排列。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "排序失败。");
    }
  }

  async function writeBatch(updates: { cell: string; value: string }[]) {
    if (!updates.length) return;
    setSaveState("saving");
    try {
      for (let index = 0; index < updates.length; index += 500) {
        const chunk = updates.slice(index, index + 500);
        const response = await fetch("/api/sheets/" + id + "/cells" + pageSuffix, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cells: chunk }) });
        const data = await response.json().catch(() => ({})) as { cells?: { cell: string; value: string; updatedAt: string }[]; error?: string };
        if (!response.ok) throw new Error(data.error || "写入失败。");
        if (aliveRef.current && data.cells) {
          setCells((previous) => {
            const next = { ...previous };
            for (const item of data.cells!) {
              const base = next[item.cell] ?? { value: "", updatedAt: item.updatedAt, bold: false, italic: false, color: null, background: null, align: "left" as CellAlign, numberFormat: "general" as CellNumberFormat, border: false };
              next[item.cell] = { ...base, value: item.value, updatedAt: item.updatedAt };
            }
            return next;
          });
        }
      }
      if (aliveRef.current) { setSaveState("saved"); realtimeRef.current?.send(); }
    } catch (error) {
      if (aliveRef.current) { setSaveState("error"); setNotice(error instanceof Error ? error.message : "写入失败。"); }
      throw error;
    }
  }

  function selectionTsv() {
    const lines: string[] = [];
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      const line: string[] = [];
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) line.push(cells[cellName(col, row)]?.value ?? "");
      lines.push(line.join("\t"));
    }
    return lines.join("\n");
  }

  async function copySelection() {
    if (!selectedCells.length) return;
    const text = selectionTsv();
    clipboardRef.current = text;
    try { await navigator.clipboard.writeText(text); setNotice("已复制 " + selectedCells.length + " 个单元格。"); }
    catch { setNotice("已复制到表格剪贴板，可在本表格内粘贴。"); }
  }

  async function pasteSelection() {
    if (!canEdit) return;
    let text = clipboardRef.current;
    try { const external = await navigator.clipboard.readText(); if (external) text = external; } catch { /* 浏览器不允许读取时使用表格内剪贴板 */ }
    if (!text) { setNotice("剪贴板没有可粘贴的内容。"); return; }
    const matrix = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((line) => line.split("\t"));
    const updates: { cell: string; value: string }[] = [];
    matrix.forEach((line, rowOffset) => {
      if (bounds.minRow + rowOffset >= rows) return;
      line.forEach((value, colOffset) => {
        if (bounds.minCol + colOffset >= cols) return;
        updates.push({ cell: cellName(bounds.minCol + colOffset, bounds.minRow + rowOffset), value: value.slice(0, 4000) });
      });
    });
    if (!updates.length) return;
    try { await writeBatch(updates); setNotice("已粘贴 " + updates.length + " 个单元格。"); }
    catch { /* 错误已提示 */ }
  }

  async function clearSelection() {
    if (!canEdit) return;
    const targets = selectedCells.filter((cell) => (cells[cell]?.value ?? "") !== "");
    if (!targets.length) return;
    if (targets.length === 1) { void saveCell(targets[0], ""); return; }
    try { await writeBatch(targets.map((cell) => ({ cell, value: "" }))); setNotice("已清空 " + targets.length + " 个单元格。"); }
    catch { /* 错误已提示 */ }
  }

  function cellKeyDown(event: React.KeyboardEvent<HTMLDivElement>, col: number, row: number, cell: string) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "z") { event.preventDefault(); if (event.shiftKey) redoCell(); else undoCell(); return; }
      if (key === "y") { event.preventDefault(); redoCell(); return; }
      if (key === "c") { event.preventDefault(); void copySelection(); return; }
      if (key === "v") { event.preventDefault(); void pasteSelection(); return; }
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      if (event.shiftKey) {
        const direction = event.key.slice(5).toLowerCase() as Direction;
        const anchor = rangeEnd ?? { col, row };
        const next = {
          up: { col: anchor.col, row: anchor.row - 1 },
          down: { col: anchor.col, row: anchor.row + 1 },
          left: { col: anchor.col - 1, row: anchor.row },
          right: { col: anchor.col + 1, row: anchor.row },
        }[direction];
        setRangeEnd({ col: Math.max(0, Math.min(cols - 1, next.col)), row: Math.max(0, Math.min(rows - 1, next.row)) });
      } else {
        moveSelection(col, row, event.key.slice(5).toLowerCase() as Direction);
      }
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      moveSelection(col, row, event.shiftKey ? "left" : "right");
      return;
    }
    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      startEdit(cell, col, row);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSelection({ col, row });
      setRangeEnd(null);
      return;
    }
    if ((event.key === "Backspace" || event.key === "Delete") && canEdit) {
      event.preventDefault();
      void clearSelection();
      return;
    }
    if (canEdit && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      startEdit(cell, col, row, event.key);
    }
  }

  function editKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") { event.preventDefault(); commitEdit("down"); return; }
    if (event.key === "Tab") { event.preventDefault(); commitEdit(event.shiftKey ? "left" : "right"); return; }
    if (event.key === "Escape") { event.preventDefault(); cancelEdit(); }
  }

  async function resize(patch: { cols?: number; rows?: number }) {
    if (!meta || !canEdit || resizing) return;
    setResizing(true);
    try {
      const response = await fetch("/api/sheets/" + id + pageSuffix, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await response.json().catch(() => ({})) as { sheet?: SheetMeta; error?: string };
      if (!response.ok) throw new Error(data.error || "表格尺寸更新失败。");
      if (data.sheet) setMeta((previous) => previous ? { ...previous, ...data.sheet } : data.sheet!);
      setSaveState("saved");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "表格尺寸更新失败。");
    } finally {
      setResizing(false);
    }
  }

  const savePivot = useCallback((config: PivotConfig) => {
    setPivotConfig(config);
    pivotDirtyRef.current = true;
    if (pivotTimerRef.current) clearTimeout(pivotTimerRef.current);
    pivotTimerRef.current = setTimeout(async () => {
      try {
        const response = await fetch("/api/sheets/" + id + "/pivot" + pageSuffix, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(config),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(data.error || "透视配置保存失败。");
        }
        pivotDirtyRef.current = false;
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "透视配置保存失败。");
      }
    }, 300);
  }, [id, pageSuffix]);

  async function downloadServerPdf() {
    if (hasDesktopPdfExport()) {
      pdfAbortRef.current?.abort();
      setNotice("正在本机生成 PDF…");
      try {
        const blob = await createDesktopPdfBlob();
        if (!blob) throw new Error("desktop bridge unavailable");
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = (title || "表格") + ".pdf";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice("PDF 已在本机生成并下载。");
      } catch {
        setNotice("本地 PDF 生成失败，已打开打印窗口作为备用。");
        window.print();
      }
      return;
    }
    pdfAbortRef.current?.abort();
    const controller = new AbortController();
    pdfAbortRef.current = controller;
    try {
      const blob = await downloadPdfJob("sheet", id, activePageId, (text) => setNotice(text), controller.signal);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = (title || "表格") + ".pdf";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("PDF 已生成并下载。");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNotice((error instanceof Error ? error.message : "PDF 生成失败") + "，已打开浏览器打印作为备用。");
      window.print();
    }
  }

  async function exportExcel() {
    if (!meta) return;
    try {
      setNotice("正在生成 Excel 文件…");
      const { downloadSheetExcel } = await import("../sheet-io");
      await downloadSheetExcel(meta.name, cols, rows, cells);
      setNotice("Excel 已导出。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Excel 导出失败。");
    }
  }

  async function selectRangeByPrompt() {
    const input = await askPrompt({
      title: "跳转或框选单元格",
      message: "输入单个单元格（如 B2）或范围（如 A1:D10），方便触控设备快速选区。",
      label: "单元格或范围",
      defaultValue: rangeLabel,
      placeholder: "例如 A1:C8",
      confirmLabel: "定位选区",
    });
    if (!input) return;
    const parts = input.trim().toUpperCase().split(":");
    const start = parseCellRef(parts[0] || "");
    const end = parts[1] ? parseCellRef(parts[1]) : start;
    if (!start || !end) {
      setNotice("请输入有效的单元格地址，例如 A1 或 A1:C8。");
      return;
    }
    const clampCol = (c: number) => Math.max(0, Math.min(cols - 1, c - 1));
    const clampRow = (r: number) => Math.max(0, Math.min(rows - 1, r - 1));
    const s = { col: clampCol(start.col), row: clampRow(start.row) };
    const e = { col: clampCol(end.col), row: clampRow(end.row) };
    setSelection(s);
    setRangeEnd(s.col === e.col && s.row === e.row ? null : e);
  }

  async function importSpreadsheet(file: File) {
    if (!meta || !canEdit || importing) return;
    const confirmed = await askConfirm({
      title: "覆盖导入表格",
      message: "导入会覆盖当前工作表的全部内容和格式，确定继续吗？",
      confirmLabel: "继续导入",
      danger: true,
    });
    if (!confirmed) {
      if (importInput.current) importInput.current.value = "";
      return;
    }
    setImporting(true);
    try {
      const { parseSheetFile } = await import("../sheet-io");
      const parsed = await parseSheetFile(file);
      const response = await fetch("/api/sheets/" + id + "/import" + pageSuffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "导入失败。");
      setNotice("已导入 " + parsed.cells.length + " 个单元格。");
      await load(true);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "导入失败。");
    } finally {
      setImporting(false);
      if (importInput.current) importInput.current.value = "";
    }
  }

  async function rename() {
    if (!meta || !canEdit) return;
    const name = title.trim();
    if (!name) { setTitle(meta.name); return; }
    if (name === meta.name) { setTitle(name); return; }
    try {
      const response = await fetch("/api/sheets/" + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const data = await response.json().catch(() => ({})) as { sheet?: SheetMeta; error?: string };
      if (!response.ok) throw new Error(data.error || "重命名失败。");
      if (data.sheet) {
        setMeta((previous) => previous ? { ...previous, ...data.sheet } : data.sheet!);
        setTitle(data.sheet.name);
      }
      setSaveState("saved");
    } catch (error) {
      setTitle(meta.name);
      setNotice(error instanceof Error ? error.message : "重命名失败。");
    }
  }

  function switchPage(pageId: string) {
    if (!meta || pageId === activePageId) return;
    if (pivotTimerRef.current) {
      clearTimeout(pivotTimerRef.current);
      pivotTimerRef.current = null;
    }
    pivotDirtyRef.current = false;
    snapshotFpRef.current = { meta: "", merges: "", conditional: "", validations: "", charts: "", pivot: "" };
    setPageBusy(true);
    setEditing(null);
    setSelection({ col: 0, row: 0 });
    setRangeEnd(null);
    setCells({});
    setMerges([]);
    setConditionalRules([]);
    setValidationRules([]);
    setCharts([]);
    setRulesMode(null);
    setChartsMode(false);
    setPivotMode(false);
    undoStack.current = [];
    redoStack.current = [];
    syncHistoryFlags();
    activePageRef.current = pageId;
    setActivePageId(pageId);
    void load(false, pageId).finally(() => setPageBusy(false));
  }

  async function addPage() {
    if (!meta || !canEdit || pageBusy) return;
    const rawName = await askPrompt({
      title: "新建工作表",
      label: "工作表名称",
      defaultValue: "Sheet" + (meta.pages.length + 1),
      maxLength: 60,
      confirmLabel: "创建",
    });
    const name = rawName?.trim();
    if (!name) return;
    setPageBusy(true);
    try {
      const response = await fetch("/api/sheets/" + id + "/pages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const data = await response.json().catch(() => ({})) as { page?: SheetPage; pages?: SheetPage[]; error?: string };
      if (!response.ok || !data.page || !data.pages) throw new Error(data.error || "新建工作表失败。");
      setMeta((previous) => previous ? { ...previous, pages: data.pages!, pageId: data.page!.id, pageName: data.page!.name, cols: data.page!.cols, rows: data.page!.rows } : previous);
      switchPage(data.page.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "新建工作表失败。");
    } finally {
      setPageBusy(false);
    }
  }

  async function renamePage(page: SheetPage) {
    if (!meta || !canEdit || pageBusy) return;
    const rawName = await askPrompt({
      title: "重命名工作表",
      label: "工作表名称",
      defaultValue: page.name,
      maxLength: 60,
      confirmLabel: "保存",
    });
    const name = rawName?.trim();
    if (!name || name === page.name) return;
    setPageBusy(true);
    try {
      const response = await fetch("/api/sheets/" + id + "/pages", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: page.id, name }) });
      const data = await response.json().catch(() => ({})) as { pages?: SheetPage[]; page?: SheetPage; error?: string };
      if (!response.ok || !data.pages) throw new Error(data.error || "重命名工作表失败。");
      setMeta((previous) => previous ? { ...previous, pages: data.pages!, pageName: activePageId === page.id ? name : previous.pageName } : previous);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "重命名工作表失败。");
    } finally {
      setPageBusy(false);
    }
  }

  async function deletePage(page: SheetPage) {
    if (!meta || !canEdit || pageBusy) return;
    if (meta.pages.length <= 1) { setNotice("至少保留一个工作表。"); return; }
    const confirmed = await askConfirm({
      title: "删除工作表",
      message: "删除工作表“" + page.name + "”及其全部内容？此操作不可撤销。",
      confirmLabel: "删除工作表",
      danger: true,
    });
    if (!confirmed) return;
    setPageBusy(true);
    try {
      const response = await fetch("/api/sheets/" + id + "/pages?id=" + encodeURIComponent(page.id), { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { pages?: SheetPage[]; error?: string };
      if (!response.ok || !data.pages) throw new Error(data.error || "删除工作表失败。");
      const pages = data.pages!;
      setMeta((previous) => previous ? { ...previous, pages } : previous);
      if (page.id === activePageId) switchPage((pages.find((item) => item.id !== page.id) || pages[0]).id);
      else setNotice("工作表已删除。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "删除工作表失败。");
    } finally {
      setPageBusy(false);
    }
  }

  const gridHandlersRef = useRef({
    startEdit,
    cellKeyDown,
    editKeyDown,
    commitEdit,
  });
  useEffect(() => {
    gridHandlersRef.current = { startEdit, cellKeyDown, editKeyDown, commitEdit };
  });

  const handleSelectCell = useCallback((col: number, row: number, shiftKey: boolean, target: HTMLDivElement) => {
    if (shiftKey) setRangeEnd({ col, row });
    else {
      setSelection({ col, row });
      setRangeEnd(null);
    }
    target.focus({ preventScroll: true });
  }, []);

  const handleStartEditCell = useCallback((cell: string, col: number, row: number) => {
    gridHandlersRef.current.startEdit(cell, col, row);
  }, []);

  const handleCellKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>, col: number, row: number, cell: string) => {
    gridHandlersRef.current.cellKeyDown(event, col, row, cell);
  }, []);

  const handleEditChange = useCallback((value: string) => {
    setEditing((previous) => (previous ? { ...previous, draft: value } : previous));
  }, []);

  const handleEditKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    gridHandlersRef.current.editKeyDown(event);
  }, []);

  const handleCommitEdit = useCallback(() => {
    gridHandlersRef.current.commitEdit(null);
  }, []);

  function retry() {
    setFatal(null);
    setRetryToken((value) => value + 1);
  }

  if (!meta) {
    return <div className="sheet-opening">
      <span className="sheet-opening-icon"><Table size={34} strokeWidth={1.6} /></span>
      <h1>云合表格</h1>
      <p>{fatal?.message || "正在读取表格与单元格…"}</p>
      {fatal?.kind === "auth" && <a className="sheet-opening-primary" href={"/login?return_to=" + encodeURIComponent("/sheets/" + id)}>登录并打开</a>}
      {fatal && <button type="button" className="sheet-opening-secondary" onClick={retry}><RefreshCw size={14} />重试</button>}
      <a className="sheet-opening-back" href="/">返回首页</a>
      {!fatal && <LoaderCircle className="spin" size={22} />}
    </div>;
  }

  function conditionalStyle(col: number, row: number, value: string) {
    const c = col + 1;
    const r = row + 1;
    for (const entry of parsedConditionalRules) {
      if (c >= entry.minCol && c <= entry.maxCol && r >= entry.minRow && r <= entry.maxRow && conditionalMatches(value, entry.rule)) {
        return entry.rule.style;
      }
    }
    return null;
  }

  async function saveCharts(next: SheetChart[]) {
    const response = await fetch("/api/sheets/" + id + "/charts" + pageSuffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ charts: next }) });
    const data = await response.json().catch(() => ({})) as { charts?: SheetChart[]; error?: string };
    if (!response.ok) throw new Error(data.error || "图表保存失败。");
    setCharts(data.charts ?? []);
    setNotice("图表已保存。");
  }

  async function saveRules(mode: "conditional" | "validation", rules: Array<ConditionalRule | ValidationRule>) {
    const type = mode === "conditional" ? "conditional" : "validations";
    const response = await fetch("/api/sheets/" + id + "/rules" + pageSuffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, rules }) });
    const data = await response.json().catch(() => ({})) as { conditional?: ConditionalRule[]; validations?: ValidationRule[]; error?: string };
    if (!response.ok) throw new Error(data.error || "规则保存失败。");
    if (mode === "conditional") setConditionalRules(data.conditional ?? []);
    else setValidationRules(data.validations ?? []);
    setNotice(mode === "conditional" ? "条件格式已保存。" : "数据验证已保存。");
  }

  const readOnly = !canEdit;
  const activePage = meta.pages.find((page) => page.id === meta.pageId) || meta.pages[0];
  const statusText = readOnly ? "只读" : saveState === "saving" ? "同步中…" : saveState === "error" ? "保存失败" : "已保存";
  const statusIcon = readOnly ? <Eye size={13} /> : saveState === "saving" ? <LoaderCircle className="spin" size={13} /> : saveState === "error" ? <AlertCircle size={13} /> : <CheckCheck size={13} />;

  return <div className="sheet-app">
    <header className="sheet-header">
      <a className="sheet-back" href="/" title="返回首页" aria-label="返回首页"><ArrowLeft size={19} /></a>
      <span className="sheet-logo"><Table size={21} strokeWidth={1.8} /></span>
      <div className="sheet-title-area">
        <input
          className="sheet-title"
          aria-label="表格标题"
          value={title}
          disabled={readOnly}
          maxLength={180}
          onFocus={() => { titleFocusedRef.current = true; }}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => { titleFocusedRef.current = false; void rename(); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") { setTitle(meta.name); titleFocusedRef.current = false; event.currentTarget.blur(); }
          }}
        />
        <span className={"sheet-save" + (readOnly ? " readonly" : saveState === "saving" ? " saving" : saveState === "error" ? " failed" : "")} role="status">{statusIcon}{statusText}</span>
      </div>
      <span className={"sheet-role " + meta.role}>{meta.role === "owner" ? "所有者" : meta.role === "editor" ? "可编辑" : "仅查看"}</span>
    </header>
    <div className="sheet-formula-bar">
      <button type="button" className="sheet-name-box" title="点击输入单元格或范围快速选区（如 A1:C8）" aria-label={"当前选区 " + rangeLabel + "，点击输入选区"} onClick={() => void selectRangeByPrompt()}>{rangeLabel}</button>
      <span className="sheet-fx" aria-hidden="true">fx</span>
      <input
        ref={formulaInputRef}
        className="sheet-formula-input"
        aria-label={"编辑 " + activeCell + " 的公式或内容"}
        title="可以直接编辑当前单元格；Enter 保存并下移，Esc 取消"
        value={editing?.cell === activeCell ? editing.draft : (formulaDraft ?? rawActiveValue)}
        disabled={readOnly || Boolean(editing)}
        onChange={(event) => { setFormulaEditing(true); setFormulaDraft(event.target.value); }}
        onFocus={() => { setFormulaEditing(true); if (formulaDraft === null) setFormulaDraft(rawActiveValue); }}
        onBlur={() => { if (formulaEditing) commitFormula(null); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); commitFormula("down"); }
          else if (event.key === "Escape") { event.preventDefault(); setFormulaDraft(null); setFormulaEditing(false); event.currentTarget.blur(); }
          else if (event.key === "Tab") { event.preventDefault(); commitFormula(event.shiftKey ? "left" : "right"); }
        }}
      />
      <span className="sheet-formula-note">支持 =SUM(A1:A3) 等公式</span>
    </div>
    <div className="sheet-toolbar" role="toolbar" aria-label="表格工具栏">
      <button type="button" className="sheet-tool" onClick={() => void resize({ rows: rows + 1 })} disabled={readOnly || resizing || rows >= 200} title={rows >= 200 ? "最多 200 行" : "在末尾加一行"}><Rows3 size={15} />加行</button>
      <button type="button" className="sheet-tool" onClick={undoCell} disabled={readOnly || !canUndo} title="撤销单元格编辑（Ctrl+Z）"><Undo2 size={15} />撤销</button>
      <button type="button" className="sheet-tool" onClick={redoCell} disabled={readOnly || !canRedo} title="重做单元格编辑（Ctrl+Shift+Z）"><Redo2 size={15} />重做</button>
      <button type="button" className="sheet-tool" onClick={() => void resize({ cols: cols + 1 })} disabled={readOnly || resizing || cols >= 26} title={cols >= 26 ? "最多 26 列" : "在右侧加一列"}><Columns3 size={15} />加列</button>
      <span className="sheet-tool-sep" aria-hidden="true" />
      <button type="button" className="sheet-tool" onClick={() => importInput.current?.click()} disabled={readOnly || importing} title="导入 Excel 或 CSV（会覆盖当前内容）"><Upload size={15} />导入</button>
      <input ref={importInput} type="file" accept=".xlsx,.csv,text/csv" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importSpreadsheet(file); }} />
      <button type="button" className="sheet-tool" onClick={() => void exportExcel()} disabled={importing} title="导出 Excel（.xlsx）"><FileSpreadsheet size={15} />导出 Excel</button>
      <button type="button" className="sheet-tool" onClick={() => downloadSheetCsvPure(meta.name, cols, rows, cells)} disabled={importing} title="导出 CSV"><Download size={15} />导出 CSV</button>
      <button type="button" className="sheet-tool" onClick={() => window.print()} title="打印当前表格，或在打印窗口选择“另存为 PDF”"><Printer size={15} />打印</button>
      <button type="button" className="sheet-tool" onClick={() => void downloadServerPdf()} title={hasDesktopPdfExport()?"使用桌面版本机引擎生成当前工作表的 PDF":"服务端生成 PDF（当前工作表）"}><Download size={15} />导出 PDF</button>
      <span className="sheet-size">{cols} 列 × {rows} 行</span>
      <span className="sheet-tool-sep" aria-hidden="true" />
      <div className="sheet-format-group" role="group" aria-label="单元格格式">
        <button type="button" className={"sheet-tool sheet-tool-icon" + (activeStyle?.bold ? " active" : "")} aria-label="加粗" aria-pressed={Boolean(activeStyle?.bold)} title="加粗" onClick={() => void applyStyle({ bold: !activeStyle?.bold })} disabled={readOnly}><Bold size={15} /></button>
        <button type="button" className={"sheet-tool sheet-tool-icon" + (activeStyle?.italic ? " active" : "")} aria-label="斜体" aria-pressed={Boolean(activeStyle?.italic)} title="斜体" onClick={() => void applyStyle({ italic: !activeStyle?.italic })} disabled={readOnly}><Italic size={15} /></button>
        <button type="button" className={"sheet-tool sheet-tool-icon" + (activeStyle?.align === "left" || !activeStyle?.align ? " active" : "")} aria-label="左对齐" title="左对齐" onClick={() => void applyStyle({ align: "left" })} disabled={readOnly}><AlignLeft size={15} /></button>
        <button type="button" className={"sheet-tool sheet-tool-icon" + (activeStyle?.align === "center" ? " active" : "")} aria-label="居中" title="居中" onClick={() => void applyStyle({ align: "center" })} disabled={readOnly}><AlignCenter size={15} /></button>
        <button type="button" className={"sheet-tool sheet-tool-icon" + (activeStyle?.align === "right" ? " active" : "")} aria-label="右对齐" title="右对齐" onClick={() => void applyStyle({ align: "right" })} disabled={readOnly}><AlignRight size={15} /></button>
        <label className="sheet-color" title="文字颜色"><Palette size={14} /><input type="color" aria-label="文字颜色" value={activeStyle?.color || "#2f3d36"} onChange={(event) => void applyStyle({ color: event.target.value })} disabled={readOnly} /></label>
        <label className="sheet-color" title="填充颜色"><PaintBucket size={14} /><input type="color" aria-label="填充颜色" value={activeStyle?.background || "#ffffff"} onChange={(event) => void applyStyle({ background: event.target.value })} disabled={readOnly} /></label>
        <select className="sheet-format-select" aria-label="数字格式" title="数字格式" value={activeStyle?.numberFormat || "general"} onChange={(event) => void applyStyle({ numberFormat: event.target.value as CellNumberFormat })} disabled={readOnly}><option value="general">常规</option><option value="number">数字</option><option value="percent">百分比</option><option value="currency">货币</option></select>
        <button type="button" className={"sheet-tool" + (activeStyle?.border ? " active" : "")} title="给选中的单元格加边框" onClick={() => void applyStyle({ border: !activeStyle?.border })} disabled={readOnly}>边框</button>
        <button type="button" className="sheet-tool" title="清除格式" onClick={() => void applyStyle({ bold: false, italic: false, color: null, background: null, align: "left", numberFormat: "general", border: false })} disabled={readOnly}>清除格式</button>
        <button type="button" className="sheet-tool" onClick={() => setRulesMode("conditional")} title="按选区设置条件格式">条件格式</button>
        <button type="button" className="sheet-tool" onClick={() => setRulesMode("validation")} title="按选区设置数据验证">数据验证</button>
        <button type="button" className="sheet-tool" onClick={() => setChartsMode(true)} title="用选区创建图表">图表</button>
        <button type="button" className="sheet-tool" onClick={() => setPivotMode(true)} title="按选区生成透视汇总">数据透视</button>
        <button type="button" className="sheet-tool" title="合并或取消合并选区" onClick={() => void toggleMerge()} disabled={readOnly}>{mergedAtSelection ? "取消合并" : "合并单元格"}</button>
      </div>
      <span className="sheet-tool-sep" aria-hidden="true" />
      <button type="button" className={"sheet-tool" + (freezeFirst ? " active" : "")} onClick={toggleFreeze} title="冻结/取消冻结第一行"><Pin size={15} />{freezeFirst ? "已冻结首行" : "冻结首行"}</button>
      <button type="button" className="sheet-tool" onClick={() => void sortSelection("asc")} disabled={readOnly} title="按选区第一列升序排列"><ArrowUp size={15} />升序</button>
      <button type="button" className="sheet-tool" onClick={() => void sortSelection("desc")} disabled={readOnly} title="按选区第一列降序排列"><ArrowDown size={15} />降序</button>
      <button type="button" className="sheet-tool" onClick={() => void copySelection()} title="复制选区（Ctrl+C）"><Copy size={15} />复制</button>
      <button type="button" className="sheet-tool" onClick={() => void pasteSelection()} disabled={readOnly} title="粘贴到当前单元格（Ctrl+V）"><ClipboardPaste size={15} />粘贴</button>
      <button type="button" className={"sheet-tool" + (filterOpen ? " active" : "")} onClick={() => { setFilterOpen((value) => !value); if (filterOpen) setFilterText(""); }} title="按当前选中列筛选行">筛选</button>
      {filterOpen && <><input className="sheet-filter-input" aria-label="筛选当前列" placeholder={"筛选 " + columnLabel(bounds.minCol) + " 列…"} value={filterText} onChange={(event) => setFilterText(event.target.value)} /><button type="button" className="sheet-tool" onClick={() => { setFilterText(""); setFilterOpen(false); }} title="清除筛选">清除筛选</button></>}
      <button type="button" className={"sheet-tool" + (findOpen ? " active" : "")} onClick={() => { setFindOpen((value) => !value); setTimeout(() => findInputRef.current?.focus(), 30); }} title="查找单元格（Ctrl+F）"><Search size={15} />查找</button>
      {findOpen && <input ref={findInputRef} className="sheet-find-input" aria-label="查找单元格内容" placeholder="查找内容，Enter 定位…" value={findText} onChange={(event) => setFindText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); findNextCell(); } else if (event.key === "Escape") { setFindOpen(false); setFindText(""); } }} />}
      {readOnly && <span className="sheet-readonly"><Eye size={14} />只读模式，单元格不可编辑</span>}
      <span className="sheet-toolbar-spacer" />
    </div>
    <main className="sheet-main">
      <div className="sheet-grid-wrap" ref={gridRef} tabIndex={0} role="region" aria-label={meta.name + " 表格滚动区域"}>
        <table className={"sheet-grid" + (freezeFirst ? " freeze-first" : "")} role="grid" aria-label={meta.name + " 表格"} aria-readonly={readOnly}>
          <thead>
            <tr>
              <th className="sheet-corner" scope="col" aria-label="行号与列标" />
              {Array.from({ length: cols }, (_, col) => <th key={col} scope="col" className={col >= bounds.minCol && col <= bounds.maxCol ? "active" : ""}>{columnLabel(col)}</th>)}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, row) => {
              const filterCell = cellName(bounds.minCol, row);
              const filterValue = ((shown[filterCell] || evaluated[filterCell] || cells[filterCell]?.value) ?? "").toLowerCase();
              if (filterOpen && filterText.trim() && !filterValue.includes(filterText.trim().toLowerCase())) return null;
              return <tr key={row}>
              <th scope="row" className={row >= bounds.minRow && row <= bounds.maxRow ? "active" : ""}>{row + 1}</th>
              {Array.from({ length: cols }, (_, col) => {
                const cell = cellName(col, row);
                if (mergeView.covered.has(cell)) return null;
                const merge = mergeView.starts.get(cell);
                const style = cells[cell];
                const raw = style?.value ?? "";
                const evalVal = evaluated[cell] ?? raw;
                const isEditing = editing?.cell === cell;
                const condition = parsedConditionalRules.length ? conditionalStyle(col, row, evalVal) : null;
                return (
                  <GridCell
                    key={cell}
                    cell={cell}
                    col={col}
                    row={row}
                    rowSpan={merge?.rowSpan}
                    colSpan={merge?.colSpan}
                    isMerged={Boolean(merge)}
                    style={style}
                    display={shown[cell] ?? ""}
                    condBg={condition?.background}
                    condColor={condition?.color}
                    condBold={condition?.bold}
                    isEditing={isEditing}
                    editDraft={isEditing ? editing.draft : ""}
                    isSelected={inSelection(col, row)}
                    isActive={selection.col === col && selection.row === row}
                    readOnly={readOnly}
                    onSelect={handleSelectCell}
                    onStartEdit={handleStartEditCell}
                    onCellKeyDown={handleCellKeyDown}
                    onEditChange={handleEditChange}
                    onEditKeyDown={handleEditKeyDown}
                    onCommitEdit={handleCommitEdit}
                  />
                );
              })}
            </tr>;
            })}
          </tbody>
        </table>
      </div>
    </main>
    <nav className="sheet-tabs" aria-label="工作表">
      <div className="sheet-tablist" role="tablist" aria-label="工作表标签">
        {meta.pages.map((page) => <button
          key={page.id}
          type="button"
          role="tab"
          aria-selected={page.id === meta.pageId}
          className={"sheet-tab" + (page.id === meta.pageId ? " active" : "")}
          onClick={() => switchPage(page.id)}
          onDoubleClick={() => void renamePage(page)}
          title="单击切换，双击重命名"
        >{page.name}</button>)}
      </div>
      {!readOnly && <button type="button" className="sheet-tab-add" onClick={() => void addPage()} disabled={pageBusy} title="新建工作表" aria-label="新建工作表">＋</button>}
      {activePage && !readOnly && <span className="sheet-tab-actions">
        <button type="button" onClick={() => void renamePage(activePage)} disabled={pageBusy}>重命名</button>
        <button type="button" onClick={() => void deletePage(activePage)} disabled={pageBusy}>删除</button>
      </span>}
    </nav>
    <footer className="sheet-statusbar">
      <span className="sheet-active-cell">{activeCell}</span>
      <span>{readOnly ? "查看权限" : "编辑权限"}</span>
      {selectionStats.count > 1 && <span className="sheet-selection-stats">计数 {selectionStats.count}{selectionStats.numeric > 0 ? " · 求和 " + selectionStats.sum.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " · 平均 " + (selectionStats.average ?? 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) : ""}</span>}
      <span className="sheet-status-spacer" />
      <span>Enter 下移 · Tab 右移 · 双击或直接输入编辑</span>
      <span>{meta.cols} × {meta.rows}</span>
    </footer>
    <Suspense fallback={null}>
      {pivotMode && <SheetPivotPanel range={cellName(bounds.minCol, bounds.minRow) + (bounds.minCol === bounds.maxCol && bounds.minRow === bounds.maxRow ? "" : ":" + cellName(bounds.maxCol, bounds.maxRow))} values={evaluated} config={pivotConfig} canEdit={canEdit} onChange={savePivot} onClose={() => setPivotMode(false)} />}
      {chartsMode && <SheetChartsPanel range={cellName(bounds.minCol, bounds.minRow) + (bounds.minCol === bounds.maxCol && bounds.minRow === bounds.maxRow ? "" : ":" + cellName(bounds.maxCol, bounds.maxRow))} charts={charts} values={evaluated} canEdit={canEdit} onClose={() => setChartsMode(false)} onSave={saveCharts} />}
      {rulesMode && <SheetRulesPanel mode={rulesMode} range={cellName(bounds.minCol, bounds.minRow) + (bounds.minCol === bounds.maxCol && bounds.minRow === bounds.maxRow ? "" : ":" + cellName(bounds.maxCol, bounds.maxRow))} conditional={conditionalRules} validations={validationRules} canEdit={canEdit} onClose={() => setRulesMode(null)} onSave={saveRules} />}
    </Suspense>
    <ActionDialog spec={dialogSpec} onDone={() => setDialogSpec(null)} />
    {notice && <div className="sheet-notice" role="status"><AlertCircle size={16} /><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice("")}><X size={14} /></button></div>}
  </div>;
}
