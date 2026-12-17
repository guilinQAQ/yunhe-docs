import assert from "node:assert/strict";
import {readFile,writeFile,unlink} from "node:fs/promises";
import {inflateRawSync} from "node:zlib";
import ts from "typescript";

// 离线测试：用项目里的 TypeScript 转译 word-export.ts，放到 tests/ 下执行，
// 这样浏览器包 "docx" 的裸模块说明符可以按项目 node_modules 正常解析。
const buildPath = new URL("./.word-export.test-build-" + process.pid + ".mjs", import.meta.url);
const source = await readFile(new URL("../app/docs/word-export.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
await writeFile(buildPath, compiled, "utf8");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function readZipEntries(buffer) {
  const entries = new Map();
  let eocd = -1;
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  assert.ok(eocd >= 0, "缺少 ZIP 结束目录");
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50, "ZIP 中央目录损坏");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    assert.ok(method === 0 || method === 8, "不支持的 ZIP 压缩方式: " + method);
    entries.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const text = (value, marks = []) => ({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
const heading = (level, value) => ({ type: "heading", attrs: { level }, content: [text(value)] });
const paragraph = (...content) => ({ type: "paragraph", content });
const listItem = (...content) => ({ type: "listItem", content });
const document = {
  type: "doc",
  content: [
    heading(1, "一、项目背景"),
    heading(2, "1.1 目标"),
    heading(3, "1.1.1 细节"),
    paragraph(
      text("加粗文字", [{ type: "bold" }]),
      text("、"),
      text("斜体文字", [{ type: "italic" }]),
      text("、"),
      text("下划线文字", [{ type: "underline" }]),
      text("、"),
      text("删除文字", [{ type: "strike" }]),
      text("、"),
      text("行内代码", [{ type: "code" }]),
      text("以及"),
      text("外部链接", [{ type: "link", attrs: { href: "https://example.com/docs?q=1" } }]),
      text("、"),
      text("邮件联系", [{ type: "link", attrs: { href: "mailto:hello@example.com" } }]),
      text("、"),
      text("站内链接", [{ type: "link", attrs: { href: "/docs/1" } }]),
      text("。"),
      { type: "hardBreak" },
      text("换行后的中文继续显示。"),
    ),
    paragraph(text("恶意链接", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])),
    {
      type: "bulletList",
      content: [
        listItem(
          paragraph(text("无序项目一")),
          {
            type: "bulletList",
            content: [listItem(paragraph(text("嵌套项目")))],
          },
        ),
        listItem(paragraph(text("无序项目二"))),
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 3 },
      content: [
        listItem(paragraph(text("有序项目一"))),
        listItem(paragraph(text("有序项目二"))),
      ],
    },
    { type: "blockquote", content: [paragraph(text("引用内容"))] },
    { type: "codeBlock", content: [text('const message = "你好";\nconsole.log(message);')] },
    { type: "horizontalRule" },
    { type: "image", attrs: { src: "/api/documents/doc-123/images/img-456", alt: "测试图片", width: 50, align: "center" } },
    { type: "image", attrs: { src: "/api/documents/doc-123/images/missing-image", alt: "缺失图片", width: 80, align: "left" } },
    { type: "image", attrs: { src: "/api/documents/doc-123/images/error-image", alt: "出错图片" } },
    { type: "image", attrs: { src: "https://evil.example.com/tracker.png", alt: "远程图片" } },
    paragraph(text("结尾段落")),
  ],
};

const fetched = [];
let createDocumentDocx;
try {
  ({ createDocumentDocx } = await import(buildPath.href));
  const blob = await createDocumentDocx("云合文档导出验收", document, {
    fetchImage: async (src) => {
      fetched.push(src);
      if (src.includes("missing")) return null;
      if (src.includes("error")) throw new Error("模拟图片读取失败");
      return PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength);
    },
  });

  assert.ok(blob instanceof Blob, "应返回 Blob");
  assert.ok(blob.size > 0, "docx Blob 大小应大于 0");
  assert.ok(blob.type.includes("wordprocessingml"), "MIME 类型应为 docx");
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString("hex"), "504b0304", "文件应以 PK 压缩包头开始");
  console.log("PASS 1: 生成非空 docx Blob（" + blob.size + " 字节），并带正确 ZIP 头");

  assert.deepEqual(fetched, [
    "/api/documents/doc-123/images/img-456",
    "/api/documents/doc-123/images/missing-image",
    "/api/documents/doc-123/images/error-image",
  ], "应为每个本机文档图片调用 fetchImage，并跳过外站图片");
  console.log("PASS 2: 只抓取本站图片，读取为空或抛错时继续导出");

  const entries = readZipEntries(bytes);
  for (const required of ["word/document.xml", "word/styles.xml", "word/numbering.xml", "word/media/image1.png"]) {
    assert.ok(entries.has(required), "缺少 " + required);
  }
  assert.equal([...entries.keys()].filter(name => /^word\/media\//.test(name)).length, 1, "只应嵌入一张可用图片");
  const xml = entries.get("word/document.xml").toString("utf8");
  const styles = entries.get("word/styles.xml").toString("utf8");
  const numbering = entries.get("word/numbering.xml").toString("utf8");
  const rels = entries.get("word/_rels/document.xml.rels").toString("utf8");

  for (const expected of [
    "云合文档导出验收", "一、项目背景", "1.1 目标", "1.1.1 细节", "加粗文字", "斜体文字", "下划线文字",
    "删除文字", "行内代码", "外部链接", "邮件联系", "站内链接", "换行后的中文继续显示。", "恶意链接", "无序项目一",
    "嵌套项目", "无序项目二", "有序项目一", "有序项目二", "引用内容", "const message",
    "console.log(message);", "结尾段落",
  ]) {
    assert.ok(xml.includes(expected), "document.xml 缺少文字: " + expected);
  }
  console.log("PASS 3: 解压 document.xml 后包含标题、正文、列表、代码和段落文字");

  assert.ok(xml.includes('<w:pStyle w:val="Heading1"/>'), "文档标题应为 Heading1");
  assert.ok(xml.includes('<w:pStyle w:val="Heading2"/>'), "正文一级标题应映射为 Heading2");
  assert.ok(xml.includes('<w:pStyle w:val="Heading3"/>'), "正文二级标题应映射为 Heading3");
  assert.ok(xml.includes('<w:pStyle w:val="Heading4"/>'), "正文三级标题应映射为 Heading4");
  assert.ok(styles.includes('w:eastAsia="Microsoft YaHei"'), "样式应设置中文字体");
  console.log("PASS 4: 标题层级与中文字体设置正确");

  assert.ok(xml.includes("<w:b/>"), "缺少加粗");
  assert.ok(xml.includes("<w:i/>"), "缺少斜体");
  assert.ok(/<w:u w:val="single"\/>/.test(xml), "缺少下划线");
  assert.ok(xml.includes("<w:strike/>"), "缺少删除线");
  assert.ok(xml.includes('w:ascii="Consolas"'), "行内代码应使用等宽字体");
  assert.equal((xml.match(/<w:hyperlink /g) || []).length, 2, "只应输出 http/https/mailto 链接");
  assert.ok(rels.includes("https://example.com/docs?q=1"), "https 外链关系缺失");
  assert.ok(rels.includes("mailto:hello@example.com"), "mailto 链接关系缺失");
  assert.ok(!rels.includes("/docs/1"), "相对链接不应导出为外链");
  assert.ok(!xml.includes("javascript:"), "javascript: 链接不应进入文档");
  assert.ok(xml.includes("<w:br/>"), "缺少硬换行");
  console.log("PASS 5: 加粗/斜体/下划线/删除线/行内代码/安全链接/硬换行正确");

  assert.equal((xml.match(/<w:numPr>/g) || []).length, 5, "5 个列表段落应带编号属性");
  assert.ok(xml.includes('<w:ilvl w:val="1"/>'), "缺少嵌套列表层级");
  assert.ok(numbering.includes('<w:start w:val="3"/>'), "有序列表应从 3 开始编号");
  assert.equal((xml.match(/<w:numId w:val="\d+"\/>/g) || []).length >= 5, true, "列表应引用编号定义");
  console.log("PASS 6: 无序/有序列表及嵌套层级正确");

  assert.ok(xml.includes('<w:shd w:fill="F5F9F6"'), "引用缺少底色");
  assert.ok(/<w:pBdr><w:left /.test(xml), "引用缺少左边框");
  assert.ok(xml.includes('<w:shd w:fill="F3F5F7"'), "代码块缺少底色");
  assert.ok(/<w:pBdr><w:bottom /.test(xml), "分割线缺少下边框");
  console.log("PASS 7: 引用、代码块与分割线样式正确");

  assert.equal((xml.match(/<w:drawing>/g) || []).length, 1, "应只嵌入一张图片");
  assert.equal(entries.get("word/media/image1.png").subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "图片应为 PNG");
  assert.ok(xml.includes('<wp:extent cx="2857500"'), "50% 宽度应折算为 300px（2857500 EMU）");
  assert.ok(xml.includes('<w:jc w:val="center"/>'), "图片应保持居中对齐");
  console.log("PASS 8: 图片按 width% 折算嵌入，缺失/出错图片跳过");

  const empty = await createDocumentDocx("   ", { type: "doc", content: [] }, { fetchImage: async () => null });
  const emptyXml = readZipEntries(Buffer.from(await empty.arrayBuffer())).get("word/document.xml").toString("utf8");
  assert.ok(emptyXml.includes("未命名文档"), "空标题应回退为未命名文档");
  console.log("PASS 9: 空标题回退为“未命名文档”");

  const styled = {
    type: "doc",
    content: [
      { type: "paragraph", attrs: { textAlign: "center" }, content: [text("居中红字", [{ type: "textStyle", attrs: { color: "#d93025", fontSize: "22px" } }])] },
      { type: "table", content: [
        { type: "tableRow", content: [
          { type: "tableHeader", content: [{ type: "paragraph", content: [text("表头")] }] },
          { type: "tableHeader", content: [{ type: "paragraph", content: [text("数值")] }] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", content: [{ type: "paragraph", content: [text("合计")] }] },
          { type: "tableCell", content: [{ type: "paragraph", content: [text("30")] }] },
        ] },
      ] },
    ],
  };
  const styledBlob = await createDocumentDocx("表格与样式", styled, { fetchImage: async () => null });
  const styledXml = readZipEntries(Buffer.from(await styledBlob.arrayBuffer())).get("word/document.xml").toString("utf8");
  assert.ok(styledXml.includes("<w:tbl>"), "Word 应包含表格");
  assert.ok(styledXml.includes("<w:tblGrid>"), "表格应包含网格定义");
  assert.ok(styledXml.includes("表头") && styledXml.includes("合计"), "表格文字应写入单元格");
  assert.ok(/<w:color w:val="#?D93025"\/>/i.test(styledXml), "文字颜色应导出到 Word");
  assert.ok(styledXml.includes('<w:sz w:val="33"/>'), "22px 字号应折算为 33 半磅");
  assert.ok(styledXml.includes('<w:jc w:val="center"/>'), "段落对齐应导出到 Word");
  console.log("PASS 10: Word 导出保留表格、文字颜色、字号与对齐");

  const rich = {
    type: "doc",
    content: [
      { type: "paragraph", content: [
        text("楷体文字", [{ type: "textStyle", attrs: { fontFamily: "KaiTi" } }]),
        text("危险字体", [{ type: "textStyle", attrs: { fontFamily: "Arial;color:red" } }]),
      ] },
      { type: "taskList", content: [
        { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [text("已经完成")] }] },
        { type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [text("还要继续")] }] },
      ] },
    ],
  };
  const richBlob = await createDocumentDocx("字体与任务清单", rich, { fetchImage: async () => null });
  const richXml = readZipEntries(Buffer.from(await richBlob.arrayBuffer())).get("word/document.xml").toString("utf8");
  assert.ok(richXml.includes('w:ascii="KaiTi"'), "文字字体应写入 Word run");
  assert.ok(!richXml.includes("color:red"), "不在白名单中的字体样式不应写入 Word");
  assert.ok(richXml.includes("☑ ") && richXml.includes("已经完成"), "已完成任务应带勾选标记");
  assert.ok(richXml.includes("☐ ") && richXml.includes("还要继续"), "未完成任务应带空复选框");
  console.log("PASS 11: Word 导出保留安全字体与任务清单勾选状态");
} finally {
  await unlink(buildPath).catch(() => {});
}
