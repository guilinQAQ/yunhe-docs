import assert from "node:assert/strict";
import { markdownToTiptap, plainTextToTiptap } from "../app/import/markdown-import.ts";
import { documentUpdateFromJson, validateImportedContent } from "../app/server/import-document.ts";

const markdown = [
  "# 项目周报",
  "",
  "正文 **加粗**、*斜体*、~~删除~~、`行内代码` 和 [安全链接](https://example.com/a?b=1)。",
  "第二行带 [危险链接](javascript:alert(1))。",
  "",
  "- [x] 已完成发布",
  "- [ ] 跟进反馈",
  "  - 嵌套子项",
  "",
  "1. 第一步",
  "2. 第二步",
  "",
  "> 引用的一段话",
  "",
  "```js",
  "const answer = 42;",
  "```",
  "",
  "| 名称 | 数量 |",
  "| --- | --- |",
  "| 文件 | **3** |",
  "",
  "---",
  "",
  "![远程图片](https://example.com/a.png) <span>原始 HTML</span>",
].join("\n");

const result = markdownToTiptap(markdown);
const nodes = result.json.content;
const byType = (type) => nodes.filter((node) => node.type === type);
const textOf = (node) => (node.content || []).map((child) => child.text || "").join("");

assert.equal(byType("heading")[0].attrs.level, 1);
assert.equal(textOf(byType("heading")[0]), "项目周报");
const paragraph = byType("paragraph")[0];
const marked = (text) => paragraph.content.find((child) => child.text === text);
assert.deepEqual(marked("加粗").marks, [{ type: "bold" }]);
assert.deepEqual(marked("斜体").marks, [{ type: "italic" }]);
assert.deepEqual(marked("删除").marks, [{ type: "strike" }]);
assert.deepEqual(marked("行内代码").marks, [{ type: "code" }]);
assert.deepEqual(marked("安全链接").marks, [{ type: "link", attrs: { href: "https://example.com/a?b=1" } }]);
assert.equal(marked("危险链接").marks, undefined, "javascript 链接必须被丢弃");
assert.ok(paragraph.content.some((child) => child.type === "hardBreak"));
console.log("PASS 1: Markdown 标题、段落、强调、行内代码、安全链接与换行正确转换");

const tasks = byType("taskList")[0];
assert.equal(tasks.content[0].attrs.checked, true);
assert.equal(textOf(tasks.content[0].content[0]), "已完成发布");
assert.equal(tasks.content[1].attrs.checked, false);
assert.equal(tasks.content[1].content[1].type, "bulletList");
assert.equal(byType("orderedList")[0].content.length, 2);
assert.equal(byType("blockquote")[0].content[0].type, "paragraph");
assert.equal(byType("codeBlock")[0].content[0].text, "const answer = 42;");
assert.equal(byType("horizontalRule").length, 1);
assert.equal(result.images, 1, "图片应计入跳过提示");
assert.ok(result.unsupported >= 1, "原始 HTML 应计入跳过提示");
const table = byType("table")[0];
assert.equal(table.content[0].content[0].type, "tableHeader");
assert.equal(table.content[1].content[1].content[0].content[0].marks[0].type, "bold");
console.log("PASS 2: 任务清单、嵌套列表、引用、代码、分割线与表格正确转换");

assert.doesNotThrow(() => validateImportedContent(result.json));
const update = documentUpdateFromJson(validateImportedContent(result.json));
assert.ok(update.length > 20, "转换结果应可编码为协作文档初始更新");
console.log("PASS 3: Markdown 转换结果通过服务端导入白名单并生成 Yjs 初始更新");

const plain = plainTextToTiptap("第一行\n\n第三行\n");
assert.equal(plain.content.length, 3);
assert.equal(plain.content[0].content[0].text, "第一行");
assert.deepEqual(plain.content[1], { type: "paragraph" });
assert.equal(plain.content[2].content[0].text, "第三行");
assert.deepEqual(plainTextToTiptap("").content, [{ type: "paragraph" }]);
console.log("PASS 4: 纯文本按行导入并保留空行");
