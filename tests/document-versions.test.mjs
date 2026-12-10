import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import ts from "typescript";

// 历史版本的纯函数逻辑：不依赖浏览器，也不需要运行中的服务。
const temporaryModule = new URL('./.tmp-version-utils-' + crypto.randomUUID() + '.mjs', import.meta.url);
const source = await readFile(new URL("../app/docs/version-utils.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
await writeFile(temporaryModule, compiled);
const {
  versionText, versionChars, versionPreview, parseVersionContent, formatVersionTime, versionLabel, VERSION_KEEP, VERSION_MAX_CHARS,
} = await import(temporaryModule.href);
await unlink(temporaryModule);

let passed = 0;
function check(name, run) {
  run();
  console.log("PASS " + (++passed) + ": " + name);
}
const doc = (...content) => ({ type: "doc", content });
const paragraph = (...content) => ({ type: "paragraph", content });
const heading = (value, level = 2) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text: value }] });
const text = (value, marks) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const list = (...items) => ({ type: "bulletList", content: items.map(item => ({ type: "listItem", content: [paragraph(text(item))] })) });

check("块级节点按行拆分", () => {
  const value = doc(paragraph(text("第一段")), heading("小节标题"), paragraph(text("第二段")));
  assert.equal(versionText(value), "第一段\n小节标题\n第二段");
});

check("格式标记不影响文字提取", () => {
  const value = doc(paragraph(text("加粗", [{ type: "bold" }]), text("与"), text("链接", [{ type: "link", attrs: { href: "https://example.com/" } }])));
  assert.equal(versionText(value), "加粗与链接");
  assert.equal(versionChars(value), 5);
});

check("列表与引用保留换行结构", () => {
  const value = doc(list("第一项", "第二项"), { type: "blockquote", content: [paragraph(text("引用内容"))] });
  assert.equal(versionText(value), "第一项\n第二项\n引用内容");
});

check("硬换行与空文档安全", () => {
  const value = doc(paragraph(text("上一行"), { type: "hardBreak" }, text("下一行")));
  assert.equal(versionText(value), "上一行\n下一行");
  assert.equal(versionText(doc()), "");
  assert.equal(versionText(null), "");
  assert.equal(versionText("不是对象"), "");
  assert.equal(versionChars(undefined), 0);
});

check("字数只统计非空白字符", () => {
  const value = doc(paragraph(text("云合 文档 \n 协作")), heading("标题"));
  assert.equal(versionChars(value), 8);
  assert.equal(versionChars(doc(paragraph(text("   ")))), 0);
});

check("预览压缩空白并截断", () => {
  assert.equal(versionPreview(doc()), "（空白文档）");
  assert.equal(versionPreview(doc(paragraph(text("  a   b  ")))), "a b");
  const long = versionPreview(doc(paragraph(text("字".repeat(200)))), 20);
  assert.equal(long.length, 21);
  assert.ok(long.endsWith("…"));
});

check("版本内容解析只接受 Tiptap 文档", () => {
  assert.deepEqual(parseVersionContent(JSON.stringify(doc(paragraph(text("ok"))))), doc(paragraph(text("ok"))));
  assert.equal(parseVersionContent("{"), null);
  assert.equal(parseVersionContent("null"), null);
  assert.equal(parseVersionContent(JSON.stringify({ type: "paragraph" })), null);
  assert.equal(parseVersionContent(JSON.stringify({ type: "doc" })), null);
  assert.equal(parseVersionContent(JSON.stringify([1, 2, 3])), null);
});

check("时间格式化覆盖今天、昨天与更早", () => {
  const now = new Date(2026, 10, 1, 15, 30);
  const today = formatVersionTime(new Date(2026, 10, 1, 9, 5).toISOString(), now);
  const yesterday = formatVersionTime(new Date(2026, 9, 31, 22, 0).toISOString(), now);
  const older = formatVersionTime(new Date(2026, 8, 12, 8, 0).toISOString(), now);
  assert.ok(today.startsWith("今天"), today);
  assert.ok(yesterday.startsWith("昨天"), yesterday);
  assert.ok(!older.includes("今天") && !older.includes("昨天"), older);
  assert.ok(older.includes("9") && older.includes("12"), older);
  assert.equal(formatVersionTime("不是时间"), "不是时间");
});

check("版本类型与保留上限常量", () => {
  assert.equal(versionLabel("manual"), "手动保存");
  assert.equal(versionLabel("auto"), "自动保存");
  assert.equal(VERSION_KEEP, 40);
  assert.equal(VERSION_MAX_CHARS, 180000);
});

check("大文档提取保持稳定", () => {
  const blocks = Array.from({ length: 300 }, (_, index) => paragraph(text("第" + index + "段内容")));
  const value = doc(...blocks);
  const first = versionText(value);
  assert.equal(versionText(value), first);
  assert.equal(first.split("\n").length, 300);
  assert.equal(versionChars(value), 1990);
});

console.log("\n历史版本逻辑测试全部通过：" + passed + " 组");
