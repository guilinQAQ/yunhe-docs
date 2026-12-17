import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import ts from "typescript";
import * as Y from "yjs";

// Word 导入的纯函数逻辑：不依赖浏览器或运行中的服务。
const temporaryModule = new URL('./.tmp-import-document-' + crypto.randomUUID() + '.mjs', import.meta.url);
const source = await readFile(new URL("../app/server/import-document.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
await writeFile(temporaryModule, compiled);
const { validateImportedContent, documentUpdateFromJson, ImportError } = await import(temporaryModule.href);
await unlink(temporaryModule);

let passed = 0;
function check(name, run) {
  try { run(); console.log("PASS " + (++passed) + ": " + name); }
  catch (error) { console.error("FAIL: " + name); throw error; }
}
const doc = (...content) => ({ type: "doc", content });
const paragraph = (...content) => ({ type: "paragraph", content });
const heading = (text, level = 2) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const text = (value, marks) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });

function build(json) {
  const update = documentUpdateFromJson(validateImportedContent(json));
  const document = new Y.Doc();
  Y.applyUpdate(document, Uint8Array.from(atob(update), c => c.charCodeAt(0)));
  return document;
}
const textOf = fragment => plain(fragment).replace(/\n{2,}/g, "\n").trim();
// 注意：Y.XmlElement 继承自 Y.XmlFragment，必须先判断元素类型。
const plain = node => {
  if (node instanceof Y.XmlText) return node.toDelta().map(delta => delta.insert).join("");
  if (node instanceof Y.XmlElement) return node.toArray().map(plain).join("") + (["paragraph", "heading", "listItem", "blockquote"].includes(node.nodeName) ? "\n" : "");
  if (node instanceof Y.XmlFragment) return node.toArray().map(plain).join("");
  return "";
};

check("段落与标题转换后结构与文字一致", () => {
  const document = build(doc(paragraph(text("第一段")), heading("小节标题", 2), paragraph(text("第二段"))));
  const children = document.getXmlFragment("default").toArray();
  assert.equal(children.length, 3);
  assert.equal(children[1].nodeName, "heading");
  assert.equal(children[1].getAttribute("level"), 2);
  assert.equal(textOf(document.getXmlFragment("default")), "第一段\n小节标题\n第二段");
  document.destroy();
});

check("行内格式与安全链接被保留", () => {
  const document = build(doc(paragraph(
    text("加粗", [{ type: "bold" }]),
    text("链接", [{ type: "link", attrs: { href: "https://example.com/" } }]),
    text("危险", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]),
    text("未知格式", [{ type: "highlight" }]),
  )));
  const paragraphNode = document.getXmlFragment("default").get(0);
  const delta = paragraphNode.toArray().flatMap(node => node.toDelta());
  assert.deepEqual(delta[0].attributes, { bold: {} });
  assert.equal(delta[1].attributes.link.href, "https://example.com/");
  assert.equal(delta[1].attributes.link.target, "_blank");
  assert.equal(delta[1].attributes.link.rel, "noopener noreferrer nofollow");
  assert.equal(delta.map(item => item.insert).join(""), "加粗链接危险未知格式");
  assert.equal(delta[2].attributes, undefined, "不安全链接与未知格式必须被丢弃");
  document.destroy();
});

check("列表与引用保持层级", () => {
  const document = build(doc({
    type: "bulletList",
    content: [
      { type: "listItem", content: [paragraph(text("第一项"))] },
      { type: "listItem", content: [paragraph(text("第二项"))] },
    ],
  }, { type: "blockquote", content: [paragraph(text("引用"))] }));
  const children = document.getXmlFragment("default").toArray();
  assert.equal(children[0].nodeName, "bulletList");
  assert.equal(children[0].length, 2);
  assert.equal(textOf(document.getXmlFragment("default")), "第一项\n第二项\n引用");
  document.destroy();
});

check("空段落与空文档安全", () => {
  const empty = build(doc());
  assert.equal(empty.getXmlFragment("default").length, 0);
  empty.destroy();
  const blank = build(doc(paragraph()));
  assert.equal(blank.getXmlFragment("default").length, 1);
  blank.destroy();
});

check("标题层级被限制在 1–3", () => {
  const document = build(doc(heading("很大的标题", 9), heading("没有层级", 0)));
  const children = document.getXmlFragment("default").toArray();
  assert.equal(children[0].getAttribute("level"), 3);
  assert.equal(children[1].getAttribute("level"), 1);
  document.destroy();
});

check("表格节点被接受", () => {
  const document = build(doc({ type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2 }, content: [paragraph(text("表头"))] }] }] }));
  const table = document.getXmlFragment("default").toArray()[0];
  assert.equal(table.nodeName, "table");
  assert.equal(table.toArray()[0].nodeName, "tableRow");
  assert.equal(table.toArray()[0].toArray()[0].nodeName, "tableHeader");
  assert.equal(table.toArray()[0].toArray()[0].getAttribute("colspan"), 2);
  document.destroy();
});

check("任务清单节点与勾选状态被保留", () => {
  const document = build(doc({
    type: "taskList",
    content: [
      { type: "taskItem", attrs: { checked: true }, content: [paragraph(text("已经完成"))] },
      { type: "taskItem", attrs: { checked: false, unexpected: "ignored" }, content: [paragraph(text("还要继续"))] },
    ],
  }));
  const taskList = document.getXmlFragment("default").toArray()[0];
  assert.equal(taskList.nodeName, "taskList");
  assert.equal(taskList.length, 2);
  assert.equal(taskList.get(0).nodeName, "taskItem");
  assert.equal(taskList.get(0).getAttribute("checked"), true);
  assert.equal(taskList.get(1).getAttribute("checked"), false);
  assert.equal(textOf(taskList), "已经完成\n还要继续");
  document.destroy();
});

check("未知节点类型被拒绝", () => {
  assert.throws(() => validateImportedContent(doc({ type: "image", content: [] })), ImportError);
  assert.throws(() => validateImportedContent({ type: "paragraph" }), ImportError);
  assert.throws(() => validateImportedContent(null), ImportError);
  assert.throws(() => validateImportedContent([]), ImportError);
});

check("超过层级上限的嵌套被拒绝", () => {
  let node = paragraph(text("底层内容"));
  for (let index = 0; index < 20; index++) node = { type: "blockquote", content: [node] };
  assert.throws(() => validateImportedContent(doc(node)), ImportError);
});

check("超大文档被拒绝", () => {
  const nodes = Array.from({ length: 9000 }, () => paragraph(text("内容")));
  assert.throws(() => validateImportedContent(doc(...nodes)), ImportError);
});

console.log("\nWord 导入逻辑测试全部通过：" + passed + " 组");
