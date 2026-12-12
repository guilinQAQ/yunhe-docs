"use client";
import { useMemo, useRef, useState } from "react";
import { Copy, X } from "lucide-react";
import { chartRangePoints } from "./sheet-charts";
import { computePivotRows, type PivotAggregation, type PivotConfig } from "./sheet-pivot";
import { useDialogTrap } from "../useDialogTrap";
import "./sheet-pivot.css";

function columnLabel(index: number) {
  let label = "";
  let value = index;
  while (value > 0) {
    const rest = (value - 1) % 26;
    label = String.fromCharCode(65 + rest) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

export default function SheetPivotPanel({
  range,
  values,
  config,
  canEdit,
  onChange,
  onClose,
}: {
  range: string;
  values: Record<string, string>;
  config: PivotConfig | null;
  canEdit: boolean;
  onChange: (config: PivotConfig) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  useDialogTrap(panelRef, onClose);
  const { headers, rows } = useMemo(() => {
    const { startCol, startRow, endCol, endRow } = chartRangePoints(range);
    if (!startCol || !startRow || endCol <= startCol || endRow <= startRow) {
      return { headers: [] as string[], rows: [] as string[][] };
    }
    const header = Array.from(
      { length: endCol - startCol + 1 },
      (_, index) => values[columnLabel(startCol + index) + startRow] || columnLabel(startCol + index),
    );
    const body = Array.from({ length: endRow - startRow }, (_, index) =>
      Array.from(
        { length: endCol - startCol + 1 },
        (_, offset) => values[columnLabel(startCol + offset) + (startRow + index + 1)] ?? "",
      ),
    );
    return { headers: header, rows: body };
  }, [range, values]);

  const maxColIndex = Math.max(0, headers.length - 1);
  const [rowIndex, setRowIndex] = useState(() => Math.min(Math.max(0, config?.rowIndex ?? 0), maxColIndex));
  const [valueIndex, setValueIndex] = useState(() => Math.min(Math.max(0, config?.valueIndex ?? maxColIndex), maxColIndex));
  const [aggregation, setAggregation] = useState<PivotAggregation>(config?.aggregation || "sum");
  const [copied, setCopied] = useState(false);

  const safeRowIndex = Math.min(Math.max(0, rowIndex), maxColIndex);
  const safeValueIndex = Math.min(Math.max(0, valueIndex), maxColIndex);

  function update(next: Partial<PivotConfig>) {
    const value: PivotConfig = {
      rowIndex: safeRowIndex,
      valueIndex: safeValueIndex,
      aggregation,
      ...next,
    };
    if (next.rowIndex !== undefined) setRowIndex(next.rowIndex);
    if (next.valueIndex !== undefined) setValueIndex(next.valueIndex);
    if (next.aggregation !== undefined) setAggregation(next.aggregation);
    if (canEdit) onChange(value);
  }

  const result = useMemo(
    () => computePivotRows(rows, safeRowIndex, safeValueIndex, aggregation),
    [rows, safeRowIndex, safeValueIndex, aggregation],
  );

  async function copy() {
    const text = [["分组", "结果"].join("\t"), ...result.map((row) => [row.label, row.value].join("\t"))].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="sheet-pivot-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={panelRef} className="sheet-pivot-panel" role="dialog" aria-modal="true" aria-label="数据透视">
        <header>
          <div>
            <h2>数据透视</h2>
            <p>
              把选区第一行当作表头，按一列分组并汇总另一列。
              {canEdit ? "配置会保存到云端，换设备可恢复。" : "当前为只读，只有编辑者可以修改配置。"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>
        {headers.length < 2 || rows.length === 0 ? (
          <div className="sheet-pivot-empty">请先选择一个包含表头和至少一行数据的矩形区域，例如 A1:C10。</div>
        ) : (
          <>
            <div className="sheet-pivot-controls">
              <label>
                <span>按行分组</span>
                <select
                  disabled={!canEdit}
                  value={safeRowIndex}
                  onChange={(event) => update({ rowIndex: Number(event.target.value) })}
                >
                  {headers.map((header, index) => (
                    <option key={index} value={index}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>汇总列</span>
                <select
                  disabled={!canEdit}
                  value={safeValueIndex}
                  onChange={(event) => update({ valueIndex: Number(event.target.value) })}
                >
                  {headers.map((header, index) => (
                    <option key={index} value={index}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>计算</span>
                <select
                  disabled={!canEdit}
                  value={aggregation}
                  onChange={(event) => update({ aggregation: event.target.value as PivotAggregation })}
                >
                  <option value="sum">求和</option>
                  <option value="count">计数</option>
                  <option value="average">平均值</option>
                </select>
              </label>
            </div>
            <div className="sheet-pivot-table-wrap">
              <table className="sheet-pivot-table">
                <thead>
                  <tr>
                    <th>{headers[safeRowIndex] || "分组"}</th>
                    <th>
                      {aggregation === "sum" ? "求和" : aggregation === "count" ? "计数" : "平均值"} ·{" "}
                      {headers[safeValueIndex] || "值"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label || "（空白）"}</td>
                      <td>{row.value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <span>
                共 {result.length} 组 · {rows.length} 行数据
              </span>
              <div>
                <button type="button" onClick={() => void copy()}>
                  {copied ? (
                    "已复制"
                  ) : (
                    <>
                      <Copy size={13} />
                      复制结果
                    </>
                  )}
                </button>
                <button type="button" onClick={onClose}>
                  关闭
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
