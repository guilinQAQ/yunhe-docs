"use client";
import { useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { CONDITIONAL_OPERATORS, VALIDATION_TYPES, type ConditionalOperator, type ConditionalRule, type ValidationRule, type ValidationType } from "./sheet-rules";
import { useDialogTrap } from "../useDialogTrap";
import "./sheet-rules.css";

type Props = {
  mode: "conditional" | "validation";
  range: string;
  conditional: ConditionalRule[];
  validations: ValidationRule[];
  canEdit?: boolean;
  onClose: () => void;
  onSave: (mode: "conditional" | "validation", rules: Array<ConditionalRule | ValidationRule>) => Promise<void>;
};

export default function SheetRulesPanel({ mode, range, conditional, validations, canEdit = true, onClose, onSave }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  useDialogTrap(panelRef, onClose);
  const [operator, setOperator] = useState<ConditionalOperator>("gt");
  const [value1, setValue1] = useState("");
  const [value2, setValue2] = useState("");
  const [background, setBackground] = useState("#fff1b8");
  const [color, setColor] = useState("#7a4d12");
  const [bold, setBold] = useState(false);
  const [validationType, setValidationType] = useState<ValidationType>("number");
  const [minimum, setMinimum] = useState("");
  const [maximum, setMaximum] = useState("");
  const [list, setList] = useState("");
  const [message, setMessage] = useState("");
  const [allowBlank, setAllowBlank] = useState(true);
  const [ruleList, setRuleList] = useState<Array<ConditionalRule | ValidationRule>>(mode === "conditional" ? conditional : validations);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function addRule() {
    setError("");
    try {
      if (mode === "conditional") {
        if (!value1.trim()) throw new Error("请填写判断值。");
        setRuleList((previous) => [...previous, {
          id: crypto.randomUUID(),
          range,
          operator,
          value1: value1.trim(),
          value2: operator === "between" ? value2.trim() : undefined,
          style: { background, color, ...(bold ? { bold: true } : {}) },
        } as ConditionalRule]);
        setValue1(""); setValue2("");
      } else {
        const rule: ValidationRule = { id: crypto.randomUUID(), range, type: validationType, allowBlank };
        if (validationType === "list") {
          const options = list.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean);
          if (!options.length) throw new Error("请填写至少一个列表选项。");
          rule.list = [...new Set(options)];
        } else {
          if (minimum === "" && maximum === "") throw new Error("请填写最小值或最大值。");
          rule.min = minimum === "" ? undefined : Number(minimum);
          rule.max = maximum === "" ? undefined : Number(maximum);
          if ((rule.min !== undefined && !Number.isFinite(rule.min)) || (rule.max !== undefined && !Number.isFinite(rule.max))) throw new Error("范围值必须是数字。");
          if (rule.min !== undefined && rule.max !== undefined && rule.min > rule.max) throw new Error("最小值不能大于最大值。");
        }
        if (message.trim()) rule.message = message.trim();
        setRuleList((previous) => [...previous, rule]);
        setMinimum(""); setMaximum(""); setList(""); setMessage("");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "规则无效。");
    }
  }

  async function save() {
    setSaving(true); setError("");
    try { await onSave(mode, ruleList); onClose(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "保存失败，请重试。"); }
    finally { setSaving(false); }
  }

  function describe(rule: ConditionalRule | ValidationRule) {
    if ("operator" in rule) {
      const label = CONDITIONAL_OPERATORS.find((item) => item.value === rule.operator)?.label || rule.operator;
      return rule.range + " · " + label + " " + rule.value1 + (rule.operator === "between" ? "–" + (rule.value2 || "") : "");
    }
    const label = VALIDATION_TYPES.find((item) => item.value === rule.type)?.label || rule.type;
    return rule.range + " · " + label + (rule.type === "list" ? "：" + (rule.list || []).join(" / ") : (rule.min !== undefined || rule.max !== undefined ? "：" + (rule.min ?? "…") + "–" + (rule.max ?? "…") : ""));
  }

  return <div className="sheet-rules-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={panelRef} className="sheet-rules-panel" role="dialog" aria-modal="true" aria-label={mode === "conditional" ? "条件格式" : "数据验证"}>
      <header><div><h2>{mode === "conditional" ? "条件格式" : "数据验证"}</h2><p>应用范围 <b>{range}</b>，可继续调整选区后重新打开。</p></div><button type="button" onClick={onClose} aria-label="关闭"><X size={18}/></button></header>
      <div className="sheet-rules-list">
        {ruleList.length ? ruleList.map((rule) => <div className="sheet-rules-item" key={rule.id}>
          <span className={"sheet-rule-dot " + (mode === "conditional" ? "conditional" : "validation")}/>
          <span className="sheet-rule-label">{describe(rule)}</span>
          {canEdit && <button type="button" onClick={() => setRuleList((previous) => previous.filter((item) => item.id !== rule.id))} title="删除规则" aria-label="删除规则"><Trash2 size={14}/></button>}
        </div>) : <p className="sheet-rules-empty">{canEdit ? "还没有规则。设置一条规则后点“保存规则”。" : "当前工作表暂未设置规则。"}</p>}
      </div>
      {canEdit && <div className="sheet-rules-form">
        {mode === "conditional" ? <>
          <div className="sheet-rules-grid">
            <label><span>运算符</span><select value={operator} onChange={(event) => setOperator(event.target.value as ConditionalOperator)}>{CONDITIONAL_OPERATORS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label><span>值</span><input value={value1} onChange={(event) => setValue1(event.target.value)} placeholder="例如 60" /></label>
            {operator === "between" && <label><span>到</span><input value={value2} onChange={(event) => setValue2(event.target.value)} placeholder="例如 100" /></label>}
          </div>
          <div className="sheet-rules-style-row">
            <label><span>背景色</span><input type="color" value={background} onChange={(event) => setBackground(event.target.value)} /></label>
            <label><span>文字色</span><input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
            <label className="sheet-rules-check"><input type="checkbox" checked={bold} onChange={(event) => setBold(event.target.checked)} />加粗</label>
            <button type="button" className="sheet-rules-add" onClick={addRule}><Plus size={14}/>添加规则</button>
          </div>
        </> : <>
          <div className="sheet-rules-grid">
            <label><span>类型</span><select value={validationType} onChange={(event) => setValidationType(event.target.value as ValidationType)}>{VALIDATION_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            {validationType === "list" ? <label className="sheet-rules-wide"><span>选项（逗号分隔）</span><input value={list} onChange={(event) => setList(event.target.value)} placeholder="待办, 进行中, 已完成" /></label> : <>
              <label><span>最小值</span><input type="number" value={minimum} onChange={(event) => setMinimum(event.target.value)} placeholder="可留空" /></label>
              <label><span>最大值</span><input type="number" value={maximum} onChange={(event) => setMaximum(event.target.value)} placeholder="可留空" /></label>
            </>}
          </div>
          <div className="sheet-rules-grid">
            <label className="sheet-rules-wide"><span>不符合时的提示（可选）</span><input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="例如：请输入 0–100 的分数" maxLength={160} /></label>
            <label className="sheet-rules-check"><input type="checkbox" checked={allowBlank} onChange={(event) => setAllowBlank(event.target.checked)} />允许空白</label>
            <button type="button" className="sheet-rules-add" onClick={addRule}><Plus size={14}/>添加规则</button>
          </div>
        </>}
        {error && <p className="sheet-rules-error" role="alert">{error}</p>}
      </div>}
      <footer><button type="button" className="sheet-rules-cancel" onClick={onClose}>{canEdit ? "取消" : "关闭"}</button>{canEdit && <button type="button" className="sheet-rules-save" onClick={() => void save()} disabled={saving}>{saving ? "保存中…" : "保存规则"}</button>}</footer>
    </section>
  </div>;
}
