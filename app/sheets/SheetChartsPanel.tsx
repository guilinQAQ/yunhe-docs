"use client";
import { useMemo, useState } from "react";
import { BarChart3, LineChart as LineChartIcon, PieChart as PieChartIcon, Plus, Trash2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { chartRangePoints, type SheetChart, type SheetChartType } from "./sheet-charts";
import { parseNumericDisplay } from "./sheet-pivot";
import "./sheet-charts.css";

const COLORS = ["#4f8f76", "#6b8fc4", "#d0a85c", "#b35a45", "#8c74b5", "#4f9b9b"];

function numberValue(value: string | undefined) {
  return parseNumericDisplay(value) ?? 0;
}

function columnLabelApi(index: number) {
  let label = "";
  let value = index;
  while (value > 0) {
    const rest = (value - 1) % 26;
    label = String.fromCharCode(65 + rest) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

function buildChartData(range: string, values: Record<string, string>) {
  const { startCol, startRow, endCol, endRow } = chartRangePoints(range);
  if (!startCol || !startRow || endCol < startCol || endRow < startRow) {
    return { data: [] as Record<string, string | number>[], series: [] as string[] };
  }
  const valueOf = (col: number, row: number) => values[columnLabelApi(col) + row] ?? "";
  if (startRow === endRow) {
    const series = ["值"];
    return {
      data: Array.from({ length: endCol - startCol + 1 }, (_, index) => ({
        label: valueOf(startCol + index, startRow),
        值: numberValue(valueOf(startCol + index, startRow)),
      })),
      series,
    };
  }
  if (startCol === endCol) {
    return {
      data: Array.from({ length: endRow - startRow }, (_, index) => ({
        label: valueOf(startCol, startRow + index + 1),
        值: numberValue(valueOf(startCol, startRow + index + 1)),
      })),
      series: ["值"],
    };
  }
  const series = Array.from({ length: endCol - startCol }, (_, index) => {
    const label = valueOf(startCol + index + 1, startRow).trim();
    return label || "系列" + (index + 1);
  });
  const data = Array.from({ length: endRow - startRow }, (_, index) => {
    const row = startRow + index + 1;
    const item: Record<string, string | number> = { label: valueOf(startCol, row) || String(row) };
    series.forEach((name, offset) => {
      item[name] = numberValue(valueOf(startCol + offset + 1, row));
    });
    return item;
  });
  return { data, series };
}

export default function SheetChartsPanel({
  range,
  charts,
  values,
  canEdit = true,
  onClose,
  onSave,
}: {
  range: string;
  charts: SheetChart[];
  values: Record<string, string>;
  canEdit?: boolean;
  onClose: () => void;
  onSave: (charts: SheetChart[]) => Promise<void>;
}) {
  const initial = charts[0] && !range.includes(":") ? charts[0] : null;
  const [list, setList] = useState<SheetChart[]>(charts);
  const [draftRange, setDraftRange] = useState(initial?.range ?? range);
  const [type, setType] = useState<SheetChartType>(initial?.type ?? "bar");
  const [title, setTitle] = useState(initial?.title ?? "销售趋势");
  const [previewId, setPreviewId] = useState(initial?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { data, series } = useMemo(() => buildChartData(draftRange, values), [draftRange, values]);

  function add() {
    if (!canEdit) return;
    if (!data.length) {
      setError("当前选区没有可用的数值数据。");
      return;
    }
    setList((previous) => [...previous, { id: crypto.randomUUID(), title: title.trim() || "图表", type, range: draftRange }]);
    setError("");
  }

  function preview(chart: SheetChart) {
    setPreviewId(chart.id);
    setDraftRange(chart.range);
    setType(chart.type);
    setTitle(chart.title);
  }

  async function save() {
    if (!canEdit) return;
    setSaving(true);
    setError("");
    try {
      await onSave(list);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "图表保存失败。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sheet-charts-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="sheet-charts-panel" role="dialog" aria-modal="true" aria-label="图表">
        <header>
          <div>
            <h2>图表</h2>
            <p>{canEdit ? "用当前选区生成柱状图、折线图或饼图，保存后随表格一起保留。" : "当前为只读模式，可预览已保存图表。"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>
        {canEdit && (
          <div className="sheet-charts-toolbar">
            <label>
              <span>标题</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={60} />
            </label>
            <label>
              <span>类型</span>
              <select value={type} onChange={(event) => setType(event.target.value as SheetChartType)}>
                <option value="bar">柱状图</option>
                <option value="line">折线图</option>
                <option value="pie">饼图</option>
              </select>
            </label>
            <span className="sheet-chart-range">选区 {draftRange}</span>
            <button
              type="button"
              className="sheet-chart-use-current"
              onClick={() => {
                setDraftRange(range);
                setTitle("销售趋势");
                setPreviewId("");
              }}
            >
              用当前选区
            </button>
            <button type="button" className="sheet-chart-add" onClick={add}>
              <Plus size={14} />
              添加图表
            </button>
          </div>
        )}
        <div className="sheet-chart-preview">
          {data.length ? (
            <ResponsiveContainer width="100%" height={260}>
              {type === "pie" ? (
                <PieChart>
                  <Pie data={data} dataKey={series[0] || "值"} nameKey="label" outerRadius={92} label>
                    {data.map((_, index) => (
                      <Cell key={index} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              ) : type === "line" ? (
                <LineChart data={data}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7eee9" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  {series.map((name, index) => (
                    <Line key={name} type="monotone" dataKey={name} stroke={COLORS[index % COLORS.length]} strokeWidth={2} dot={{ r: 3 }} />
                  ))}
                </LineChart>
              ) : (
                <BarChart data={data}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7eee9" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  {series.map((name, index) => (
                    <Bar key={name} dataKey={name} fill={COLORS[index % COLORS.length]} radius={[4, 4, 0, 0]} />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          ) : (
            <div className="sheet-chart-empty">
              <BarChart3 size={24} />
              <p>当前选区还没有数值数据</p>
            </div>
          )}
        </div>
        <div className="sheet-chart-list">
          <div className="sheet-chart-list-head">
            <span>已保存图表</span>
            <span>{list.length}/20</span>
          </div>
          {list.length ? (
            list.map((chart) => (
              <button
                type="button"
                key={chart.id}
                className={"sheet-chart-item" + (chart.id === previewId ? " active" : "")}
                onClick={() => preview(chart)}
              >
                {chart.type === "bar" ? <BarChart3 size={15} /> : chart.type === "line" ? <LineChartIcon size={15} /> : <PieChartIcon size={15} />}
                <span>{chart.title}</span>
                <small>{chart.range}</small>
                {canEdit && (
                  <span
                    className="sheet-chart-delete"
                    role="button"
                    tabIndex={0}
                    aria-label={"删除图表 " + chart.title}
                    onClick={(event) => {
                      event.stopPropagation();
                      setList((previous) => previous.filter((item) => item.id !== chart.id));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.stopPropagation();
                        setList((previous) => previous.filter((item) => item.id !== chart.id));
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </span>
                )}
              </button>
            ))
          ) : (
            <p className="sheet-chart-empty-line">还没有图表，选择数据区域后点“添加图表”。</p>
          )}
        </div>
        {error && <p className="sheet-chart-error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="sheet-chart-cancel" onClick={onClose}>
            {canEdit ? "取消" : "关闭"}
          </button>
          {canEdit && (
            <button type="button" className="sheet-chart-save" onClick={() => void save()} disabled={saving}>
              {saving ? "保存中…" : "保存图表"}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
