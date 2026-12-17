import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IImageOptions,
  type ILevelsOptions,
  type INumberingOptions,
  type IParagraphOptions,
  type IRunOptions,
  type IStylesOptions,
  type NumberingDefinition,
  type ParagraphChild,
} from "docx";
import type { JSONContent } from "@tiptap/core";

/**
 * 把 Tiptap 的文档 JSON 转成 Word 文档（.docx）Blob。
 *
 * - 文档标题固定为 Heading 1，正文的一级标题顺延为 Heading 2，保持层级语义。
 * - 图片只读取本站文档图片接口（/api/documents/:id/images/:imageId）和 data URL，
 *   读取失败或格式不支持时跳过该图片，不影响其余内容。
 */

export type WordExportOptions = {
  /** 注入图片读取函数，默认用同源 fetch 读取文档图片接口。 */
  fetchImage?: (src: string) => Promise<ArrayBuffer | null>;
};

const FONT = "Microsoft YaHei";
const CODE_FONT = "Consolas";
const ALLOWED_TEXT_FONTS = new Set([
  "Microsoft YaHei", "SimSun", "SimHei", "KaiTi", "FangSong",
  "PingFang SC", "Songti SC", "Arial", "Georgia", "Consolas",
]);
const TITLE_FALLBACK = "未命名文档";
/** 正文图片最大宽度（px），按图片节点的 width 百分比折算。 */
const MAX_IMAGE_WIDTH = 600;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const BULLET_LIST_REFERENCE = "yunhe-bullet-list";
const orderedListReference = (start: number) => `yunhe-ordered-list-${start}`;

const DOCUMENT_IMAGE_SRC = /^\/api\/documents\/[^/?#]+\/images\/[^/?#]+(?:\?[^#\s]*)?$/i;
const DATA_IMAGE_SRC = /^data:image\/(png|jpe?g|gif);base64,/i;

const CJK_FONT = { ascii: FONT, hAnsi: FONT, eastAsia: FONT, cs: FONT };
const CODE_RUN_FONT = { ascii: CODE_FONT, hAnsi: CODE_FONT, eastAsia: CODE_FONT, cs: CODE_FONT };

type RasterKind = "png" | "jpg" | "gif" | "bmp";

type ResolvedImage = {
  data: Uint8Array;
  kind: RasterKind;
  width: number;
  height: number;
};

type ImageFetcher = (src: string) => Promise<ArrayBuffer | null>;

type ConversionContext = {
  fetchImage: ImageFetcher;
  images: Map<string, Promise<ResolvedImage | null>>;
  instances: Map<string, number>;
};

type ListFlow = {
  reference: string;
  level: number;
  instance: number;
};

type Flow = {
  quote?: boolean;
  list?: ListFlow;
};

const DOCUMENT_STYLES: IStylesOptions = {
  default: {
    document: {
      run: { font: CJK_FONT, size: 22 },
      paragraph: { spacing: { line: 360, after: 120 } },
    },
    heading1: {
      run: { font: CJK_FONT, size: 36, bold: true, color: "267958" },
      paragraph: { spacing: { before: 240, after: 240 } },
    },
    heading2: {
      run: { font: CJK_FONT, size: 30, bold: true, color: "385846" },
      paragraph: { spacing: { before: 220, after: 140 } },
    },
    heading3: {
      run: { font: CJK_FONT, size: 26, bold: true, color: "385846" },
      paragraph: { spacing: { before: 180, after: 120 } },
    },
    heading4: {
      run: { font: CJK_FONT, size: 24, bold: true, color: "385846" },
      paragraph: { spacing: { before: 160, after: 100 } },
    },
    hyperlink: { run: { color: "267958", underline: {} } },
  },
};

export async function createDocumentDocx(
  title: string,
  json: JSONContent,
  options: WordExportOptions = {},
): Promise<Blob> {
  const context: ConversionContext = {
    fetchImage: options.fetchImage ?? fetchDocumentImage,
    images: new Map(),
    instances: new Map(),
  };
  const body = await convertBlocks(json?.content ?? [], context, {});
  const documentTitle = cleanTitle(title);
  const document = new Document({
    creator: "云合文档",
    title: documentTitle,
    description: "由云合文档导出的 Word 文档",
    styles: DOCUMENT_STYLES,
    numbering: buildNumbering(json),
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(documentTitle)] }),
          ...body,
        ],
      },
    ],
  });
  return Packer.toBlob(document);
}

function cleanTitle(title: string) {
  const value = String(title ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  return value || TITLE_FALLBACK;
}

type Block = Paragraph | Table;

async function convertBlocks(
  nodes: readonly JSONContent[],
  context: ConversionContext,
  flow: Flow,
): Promise<Block[]> {
  const blocks: Block[] = [];
  for (const node of nodes) blocks.push(...(await convertBlock(node, context, flow)));
  return blocks;
}

async function convertBlock(
  node: JSONContent,
  context: ConversionContext,
  flow: Flow,
): Promise<Block[]> {
  const alignment = paragraphAlignment(node.attrs?.textAlign);
  switch (node.type) {
    case "doc":
      return convertBlocks(node.content ?? [], context, flow);
    case "paragraph":
      return [new Paragraph({ ...flowParagraphOptions(flow), ...(alignment ? { alignment } : {}), children: await inlineChildren(node.content ?? [], context) })];
    case "heading":
      return [new Paragraph({ ...flowParagraphOptions(flow), ...(alignment ? { alignment } : {}), heading: bodyHeadingLevel(node.attrs?.level), children: await inlineChildren(node.content ?? [], context) })];
    case "table":
      return [await tableFromNode(node, context)];
    case "blockquote":
      return convertBlocks(node.content ?? [], context, { ...flow, quote: true });
    case "bulletList":
    case "orderedList":
      return convertList(node, context, flow);
    case "taskList":
      return convertTaskList(node, context, flow);
    case "codeBlock":
      return codeBlockParagraphs(node);
    case "horizontalRule":
      return [new Paragraph({ ...flowParagraphOptions(flow), border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CCCCCC", space: 1 } } })];
    case "image": {
      const paragraph = await imageParagraph(node, context);
      return paragraph ? [paragraph] : [];
    }
    case "hardBreak":
      return [new Paragraph({ children: [new TextRun({ break: 1 })] })];
    case "text":
      return [new Paragraph({ children: [new TextRun(node.text ?? "")] })];
    default:
      return node.content ? convertBlocks(node.content, context, flow) : [];
  }
}

function paragraphAlignment(value: unknown): (typeof AlignmentType)[keyof typeof AlignmentType] | null {
  switch (value) {
    case "center": return AlignmentType.CENTER;
    case "right": return AlignmentType.RIGHT;
    case "justify": return AlignmentType.JUSTIFIED;
    case "left": return AlignmentType.LEFT;
    default: return null;
  }
}

async function tableFromNode(node: JSONContent, context: ConversionContext): Promise<Table> {
  const rows: TableRow[] = [];
  for (const row of node.content ?? []) {
    if (row.type !== "tableRow") continue;
    const cells: TableCell[] = [];
    for (const cell of row.content ?? []) {
      const header = cell.type === "tableHeader";
      const children = await convertBlocks(cell.content ?? [], context, {});
      cells.push(new TableCell({
        children: children.length ? children : [new Paragraph({})],
        shading: header ? { fill: "F2F7F3", type: ShadingType.CLEAR } : undefined,
        margins: { top: 60, bottom: 60, left: 90, right: 90 },
      }));
    }
    if (cells.length) rows.push(new TableRow({ children: cells, tableHeader: rows.length === 0 }));
  }
  return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } });
}

function bodyHeadingLevel(level: unknown) {
  const value = Number(level);
  if (!Number.isFinite(value) || value <= 1) return HeadingLevel.HEADING_2;
  if (value === 2) return HeadingLevel.HEADING_3;
  if (value === 3) return HeadingLevel.HEADING_4;
  return HeadingLevel.HEADING_4;
}

function flowParagraphOptions(flow: Flow): IParagraphOptions {
  const list = flow.list;
  const quote = flow.quote === true;
  return {
    spacing: list ? { after: 60, line: 340 } : { after: quote ? 60 : 120, line: 360 },
    ...(list
      ? {
          numbering: {
            reference: list.reference,
            level: Math.min(8, Math.max(0, list.level)),
            instance: list.instance,
          },
        }
      : {}),
    ...(quote
      ? {
          border: { left: { style: BorderStyle.SINGLE, size: 12, color: "99B5A7", space: 10 } },
          indent: { left: 360 },
          shading: { fill: "F5F9F6", type: ShadingType.CLEAR },
        }
      : {}),
  };
}

async function convertList(
  node: JSONContent,
  context: ConversionContext,
  flow: Flow,
): Promise<Block[]> {
  const ordered = node.type === "orderedList";
  const start = ordered ? listStart(node.attrs?.start) : 1;
  const reference = ordered ? orderedListReference(start) : BULLET_LIST_REFERENCE;
  const parent = flow.list;
  const instance = parent && parent.reference === reference
    ? parent.instance
    : nextListInstance(context, reference);
  const level = Math.min(8, (parent?.level ?? -1) + 1);
  const listFlow: Flow = { quote: flow.quote, list: { reference, level, instance } };
  const blocks: Block[] = [];
  for (const item of node.content ?? []) {
    const content = item.type === "listItem" ? item.content ?? [] : [item];
    blocks.push(...(await convertBlocks(content, context, listFlow)));
  }
  return blocks;
}

function nextListInstance(context: ConversionContext, reference: string) {
  const next = (context.instances.get(reference) ?? 0) + 1;
  context.instances.set(reference, next);
  return next;
}

async function convertTaskList(
  node: JSONContent,
  context: ConversionContext,
  flow: Flow,
): Promise<Block[]> {
  const blocks: Block[] = [];
  for (const item of node.content ?? []) {
    if (item.type !== "taskItem") {
      blocks.push(...(await convertBlock(item, context, flow)));
      continue;
    }
    const marker = new TextRun({ text: item.attrs?.checked === true ? "☑ " : "☐ " });
    let prefixed = false;
    for (const child of item.content ?? []) {
      if (!prefixed && child.type === "paragraph") {
        blocks.push(new Paragraph({
          ...flowParagraphOptions(flow),
          ...(paragraphAlignment(child.attrs?.textAlign) ? { alignment: paragraphAlignment(child.attrs?.textAlign)! } : {}),
          children: [marker, ...(await inlineChildren(child.content ?? [], context))],
        }));
        prefixed = true;
      } else {
        blocks.push(...(await convertBlock(child, context, flow)));
      }
    }
    if (!prefixed) blocks.push(new Paragraph({ children: [marker] }));
  }
  return blocks;
}

function listStart(value: unknown) {
  const start = Number(value);
  return Number.isSafeInteger(start) && start > 0 ? start : 1;
}

async function inlineChildren(
  nodes: readonly JSONContent[],
  context: ConversionContext,
): Promise<ParagraphChild[]> {
  const children: ParagraphChild[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      children.push(...textChildren(node));
    } else if (node.type === "hardBreak") {
      children.push(new TextRun({ break: 1 }));
    } else if (node.type === "image") {
      const run = await imageRun(node, context);
      if (run) children.push(run);
    } else if (node.content) {
      children.push(...(await inlineChildren(node.content, context)));
    }
  }
  return children;
}

function textChildren(node: JSONContent): ParagraphChild[] {
  const text = node.text ?? "";
  if (!text) return [];
  let bold = false;
  let italics = false;
  let underline = false;
  let strike = false;
  let code = false;
  let href: string | null = null;
  let color: string | null = null;
  let size: number | null = null;
  let font: string | null = null;
  let highlight: string | null = null;
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case "bold":
        bold = true;
        break;
      case "italic":
        italics = true;
        break;
      case "underline":
        underline = true;
        break;
      case "strike":
        strike = true;
        break;
      case "code":
        code = true;
        break;
      case "link":
        href = safeLinkHref(mark.attrs?.href);
        break;
      case "textStyle": {
        const value = mark.attrs as Record<string, unknown> | undefined;
        if (typeof value?.color === "string" && /^#[0-9a-f]{6}$/i.test(value.color)) color = value.color;
        const fontSize = String(value?.fontSize || "");
        const match = /^(\d{1,2})px$/.exec(fontSize);
        if (match) size = Math.round(Number(match[1]) * 1.5);
        const fontFamily = String(value?.fontFamily || "").replace(/["']/g, "").split(",")[0].trim();
        if (ALLOWED_TEXT_FONTS.has(fontFamily)) font = fontFamily;
        break;
      }
      case "highlight": {
        const value = mark.attrs as Record<string, unknown> | undefined;
        if (typeof value?.color === "string" && /^#[0-9a-f]{6}$/i.test(value.color)) highlight = value.color;
        break;
      }
      default:
        break;
    }
  }
  const options: IRunOptions = {
    text,
    ...(bold ? { bold: true } : {}),
    ...(italics ? { italics: true } : {}),
    ...(underline ? { underline: {} } : {}),
    ...(strike ? { strike: true } : {}),
    ...(code ? { font: CODE_RUN_FONT, shading: { fill: "F1F3F4", type: ShadingType.CLEAR } } : {}),
    ...(font && !code ? { font } : {}),
    ...(color ? { color } : {}),
    ...(size ? { size } : {}),
    ...(highlight ? { shading: { fill: highlight, type: ShadingType.CLEAR } } : {}),
  };
  const run = new TextRun(options);
  return href ? [new ExternalHyperlink({ link: href, children: [run] })] : [run];
}

/** 与 app/docs/link-utils.ts 保持一致：只导出可安全打开的外链。 */
function safeLinkHref(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      if (!url.hostname || url.username || url.password || value.includes("\\")) return null;
      return url.href;
    }
    if (url.protocol === "mailto:") {
      if (/%0[ad]/i.test(value) || !/^[^@\s/?#]+@[^@\s/?#]+\.[^@\s/?#]+$/.test(url.pathname)) return null;
      return url.href;
    }
  } catch {
    /* 非法链接按普通文字导出。 */
  }
  return null;
}

function codeBlockParagraphs(node: JSONContent): Paragraph[] {
  const text = (node.content ?? []).map(child => child.text ?? "").join("").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  if (!lines.length) lines.push("");
  return lines.map(line => new Paragraph({
    spacing: { after: 0, line: 300 },
    shading: { fill: "F3F5F7", type: ShadingType.CLEAR },
    children: [new TextRun({ text: line, font: CODE_RUN_FONT, size: 20, color: "3B4A45" })],
  }));
}

async function imageParagraph(node: JSONContent, context: ConversionContext): Promise<Paragraph | null> {
  const run = await imageRun(node, context);
  if (!run) return null;
  const align = String(node.attrs?.align ?? "center");
  return new Paragraph({
    alignment: align === "left" ? AlignmentType.LEFT : align === "right" ? AlignmentType.RIGHT : AlignmentType.CENTER,
    spacing: { before: 120, after: 120 },
    children: [run],
  });
}

async function imageRun(node: JSONContent, context: ConversionContext): Promise<ImageRun | null> {
  const attrs = node.attrs ?? {};
  const src = typeof attrs.src === "string" ? attrs.src : "";
  const image = await resolveImage(src, context);
  if (!image) return null;
  const percent = clamp(Number(attrs.width) || 100, 20, 100);
  const width = Math.max(40, Math.round((MAX_IMAGE_WIDTH * percent) / 100));
  const height = image.width > 0 && image.height > 0
    ? Math.max(20, Math.round((width * image.height) / image.width))
    : Math.round(width * 0.75);
  const alt = String(attrs.alt ?? "").trim();
  const options: IImageOptions = {
    type: image.kind,
    data: image.data,
    transformation: { width, height },
    ...(alt ? { altText: { name: alt, title: alt, description: alt } } : {}),
  };
  return new ImageRun(options);
}

function resolveImage(src: string, context: ConversionContext): Promise<ResolvedImage | null> {
  const cached = context.images.get(src);
  if (cached) return cached;
  const loading = loadImage(src, context.fetchImage);
  context.images.set(src, loading);
  return loading;
}

async function loadImage(src: string, fetchImage: ImageFetcher): Promise<ResolvedImage | null> {
  try {
    let buffer: ArrayBuffer | null = null;
    if (DATA_IMAGE_SRC.test(src)) {
      buffer = decodeDataUrl(src);
    } else if (DOCUMENT_IMAGE_SRC.test(src)) {
      buffer = await fetchImage(src);
    }
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) return null;
    return detectRaster(new Uint8Array(buffer));
  } catch {
    // 单张图片失败不应中断整个文档导出。
    return null;
  }
}

async function fetchDocumentImage(src: string): Promise<ArrayBuffer | null> {
  try {
    // 相对路径按当前站点解析，浏览器会自动携带同源会话 cookie。
    const response = await fetch(src, { cache: "no-store" });
    if (!response.ok) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  }
}

function decodeDataUrl(src: string): ArrayBuffer | null {
  const comma = src.indexOf(",");
  if (comma < 0) return null;
  try {
    const binary = atob(src.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  } catch {
    return null;
  }
}

function detectRaster(bytes: Uint8Array): ResolvedImage | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { data: bytes, kind: "png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { data: bytes, kind: "gif", width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (bytes.length > 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { data: bytes, kind: "bmp", width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const size = jpegSize(bytes);
    if (size) return { data: bytes, kind: "jpg", width: size.width, height: size.height };
  }
  // webp / avif 等 Word 不支持的格式按“图片不可用”跳过。
  return null;
}

function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += 2 + length;
  }
  return null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function buildNumbering(json: JSONContent): INumberingOptions {
  const starts = new Set<number>([1]);
  collectOrderedStarts(json, starts);
  const configs: NumberingDefinition[] = [
    {
      reference: BULLET_LIST_REFERENCE,
      levels: numberingLevels(level => ({
        format: LevelFormat.BULLET,
        text: ["•", "◦", "▪"][level % 3],
      })),
    },
  ];
  for (const start of [...starts].sort((left, right) => left - right)) {
    configs.push({
      reference: orderedListReference(start),
      levels: numberingLevels(level => ({
        format: level === 0 ? LevelFormat.DECIMAL : level === 1 ? LevelFormat.LOWER_LETTER : LevelFormat.LOWER_ROMAN,
        text: `%${level + 1}.`,
        start: level === 0 ? start : 1,
      })),
    });
  }
  return { config: configs };
}

function numberingLevels(make: (level: number) => Partial<ILevelsOptions>): ILevelsOptions[] {
  return Array.from({ length: 9 }, (_, level) => ({ level, alignment: AlignmentType.LEFT, ...make(level) }));
}

function collectOrderedStarts(node: JSONContent, starts: Set<number>) {
  if (node.type === "orderedList") {
    const start = listStart(node.attrs?.start);
    if (start !== 1) starts.add(start);
  }
  for (const child of node.content ?? []) collectOrderedStarts(child, starts);
}
