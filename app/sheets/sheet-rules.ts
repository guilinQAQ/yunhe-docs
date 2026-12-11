export type ConditionalOperator = "gt" | "gte" | "lt" | "lte" | "eq" | "neq" | "between" | "contains";
export type ConditionalStyle = { background?: string; color?: string; bold?: boolean };
export type ConditionalRule = { id: string; range: string; operator: ConditionalOperator; value1: string; value2?: string; style: ConditionalStyle };
export type ValidationType = "number" | "textLength" | "list";
export type ValidationRule = { id: string; range: string; type: ValidationType; min?: number; max?: number; list?: string[]; message?: string; allowBlank?: boolean };

const CELL = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/;
const COLOR = /^#[0-9a-f]{6}$/i;
export const CONDITIONAL_OPERATORS: { value: ConditionalOperator; label: string }[] = [
  { value: "gt", label: "大于" }, { value: "gte", label: "大于等于" }, { value: "lt", label: "小于" }, { value: "lte", label: "小于等于" },
  { value: "eq", label: "等于" }, { value: "neq", label: "不等于" }, { value: "between", label: "介于" }, { value: "contains", label: "包含" },
];
export const VALIDATION_TYPES: { value: ValidationType; label: string }[] = [
  { value: "number", label: "数字范围" }, { value: "textLength", label: "文本长度" }, { value: "list", label: "下拉列表" },
];

function parseCell(cell: string) {
  const match = CELL.exec(cell.toUpperCase());
  if (!match) return null;
  let col = 0;
  for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
  return { col, row: Number(match[2]) };
}

export function validRuleRange(value: unknown): string {
  const raw = String(value ?? "").trim().toUpperCase();
  const [start, end = start] = raw.split(":");
  const a = parseCell(start), b = parseCell(end);
  if (!a || !b) throw new Error("应用范围无效，应为 A1 或 A1:B5。");
  return start + (raw.includes(":") ? ":" + end : "");
}

export function cellInRange(cell: string, range: string): boolean {
  const [start, end = start] = range.toUpperCase().split(":");
  const a = parseCell(start), b = parseCell(end), target = parseCell(cell);
  if (!a || !b || !target) return false;
  return target.col >= Math.min(a.col, b.col) && target.col <= Math.max(a.col, b.col) && target.row >= Math.min(a.row, b.row) && target.row <= Math.max(a.row, b.row);
}

function numberValue(value: string): number | null {
  const trimmed = value.trim().replace(/^[¥￥$]\s*/, "").replace(/,/g, "");
  if (!trimmed) return null;
  if (trimmed.endsWith("%")) {
    const pct = Number(trimmed.slice(0, -1).trim());
    return Number.isFinite(pct) ? pct : null;
  }
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

export function conditionalMatches(value: string, rule: ConditionalRule): boolean {
  const a = numberValue(value);
  const b = numberValue(rule.value1);
  const c = numberValue(rule.value2 ?? "");
  const left = a === null ? value.trim() : a;
  const right = b === null ? rule.value1.trim() : b;
  switch (rule.operator) {
    case "gt": return a !== null && b !== null && a > b;
    case "gte": return a !== null && b !== null && a >= b;
    case "lt": return a !== null && b !== null && a < b;
    case "lte": return a !== null && b !== null && a <= b;
    case "eq": return value.trim() !== "" && (typeof left === "number" && typeof right === "number" ? left === right : String(left).toLowerCase() === String(right).toLowerCase());
    case "neq": return value.trim() !== "" && (typeof left === "number" && typeof right === "number" ? left !== right : String(left).toLowerCase() !== String(right).toLowerCase());
    case "between": return a !== null && b !== null && c !== null && a >= Math.min(b, c) && a <= Math.max(b, c);
    case "contains": return Boolean(rule.value1) && Boolean(value) && value.toLowerCase().includes(rule.value1.toLowerCase());
    default: return false;
  }
}

export function validationError(value: string, rule: ValidationRule): string | null {
  const raw = value.trim();
  if (!raw) return rule.allowBlank === false ? (rule.message || "此单元格不能为空。") : null;
  if (raw.startsWith("=")) return null;
  if (rule.type === "number") {
    const number = numberValue(raw);
    if (number === null) return rule.message || "请输入数字。";
    if (rule.min !== undefined && number < rule.min) return rule.message || "数值不能小于 " + rule.min + "。";
    if (rule.max !== undefined && number > rule.max) return rule.message || "数值不能大于 " + rule.max + "。";
  } else if (rule.type === "textLength") {
    const length = [...raw].length;
    if (rule.min !== undefined && length < rule.min) return rule.message || "文本长度不能少于 " + rule.min + " 个字符。";
    if (rule.max !== undefined && length > rule.max) return rule.message || "文本长度不能超过 " + rule.max + " 个字符。";
  } else if (rule.type === "list") {
    if (!(rule.list || []).some((item) => item.trim().toLowerCase() === raw.toLowerCase())) return rule.message || "请选择列表中的值。";
  }
  return null;
}

export function validationErrorForCell(cell: string, value: string, rules: ValidationRule[]): string | null {
  for (const rule of rules) {
    if (cellInRange(cell, rule.range)) {
      const error = validationError(value, rule);
      if (error) return error;
    }
  }
  return null;
}

export function sanitizeConditionalRules(input: unknown): ConditionalRule[] {
  if (!Array.isArray(input)) throw new Error("条件格式规则无效。");
  if (input.length > 50) throw new Error("最多 50 条条件格式。");
  return input.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error("条件格式规则无效。");
    const item = raw as Record<string, unknown>;
    const operator = String(item.operator || "") as ConditionalOperator;
    if (!CONDITIONAL_OPERATORS.some((option) => option.value === operator)) throw new Error("条件格式运算符无效。");
    if (typeof item.value1 !== "string" || item.value1.length > 120) throw new Error("条件格式值无效。");
    const style = (item.style || {}) as Record<string, unknown>;
    const cleanStyle: ConditionalStyle = {};
    if (typeof style.background === "string" && COLOR.test(style.background)) cleanStyle.background = style.background.toLowerCase();
    if (typeof style.color === "string" && COLOR.test(style.color)) cleanStyle.color = style.color.toLowerCase();
    if (typeof style.bold === "boolean") cleanStyle.bold = style.bold;
    if (!cleanStyle.background && !cleanStyle.color && cleanStyle.bold === undefined) throw new Error("条件格式至少需要一种样式。");
    return {
      id: typeof item.id === "string" && item.id.length <= 80 ? item.id : "rule_" + index,
      range: validRuleRange(item.range),
      operator,
      value1: item.value1,
      value2: typeof item.value2 === "string" ? item.value2.slice(0, 120) : undefined,
      style: cleanStyle,
    };
  });
}

export function sanitizeValidationRules(input: unknown): ValidationRule[] {
  if (!Array.isArray(input)) throw new Error("数据验证规则无效。");
  if (input.length > 50) throw new Error("最多 50 条数据验证。");
  return input.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error("数据验证规则无效。");
    const item = raw as Record<string, unknown>;
    const type = String(item.type || "") as ValidationType;
    if (!VALIDATION_TYPES.some((option) => option.value === type)) throw new Error("数据验证类型无效。");
    const rule: ValidationRule = {
      id: typeof item.id === "string" && item.id.length <= 80 ? item.id : "validation_" + index,
      range: validRuleRange(item.range),
      type,
      allowBlank: item.allowBlank !== false,
    };
    if (type === "list") {
      const list = Array.isArray(item.list) ? item.list.map((value) => String(value).trim()).filter(Boolean) : String(item.list || "").split(/[,，\n]/).map((value) => value.trim()).filter(Boolean);
      if (!list.length || list.length > 100) throw new Error("下拉列表需要 1–100 个选项。");
      rule.list = [...new Set(list)].slice(0, 100);
    } else {
      rule.min = item.min === undefined || item.min === null || item.min === "" ? undefined : Number(item.min);
      rule.max = item.max === undefined || item.max === null || item.max === "" ? undefined : Number(item.max);
      if (rule.min === undefined && rule.max === undefined) throw new Error("请至少填写一个范围值。");
      if ((rule.min !== undefined && !Number.isFinite(rule.min)) || (rule.max !== undefined && !Number.isFinite(rule.max))) throw new Error("范围值必须是数字。");
      if (rule.min !== undefined && rule.max !== undefined && rule.min > rule.max) throw new Error("最小值不能大于最大值。");
    }
    if (item.message !== undefined && (typeof item.message !== "string" || item.message.length > 160)) throw new Error("提示文字不能超过 160 个字符。");
    if (typeof item.message === "string" && item.message.trim()) rule.message = item.message.trim();
    return rule;
  });
}

export function parseConditionalRules(raw: unknown): ConditionalRule[] {
  if (typeof raw !== "string" || !raw) return [];
  try { return sanitizeConditionalRules(JSON.parse(raw)); } catch { return []; }
}

export function parseValidationRules(raw: unknown): ValidationRule[] {
  if (typeof raw !== "string" || !raw) return [];
  try { return sanitizeValidationRules(JSON.parse(raw)); } catch { return []; }
}
