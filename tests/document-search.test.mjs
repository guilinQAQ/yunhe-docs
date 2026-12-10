import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { history, undo } from "@tiptap/pm/history";
import ts from "typescript";

const temporary = new URL(`./.tmp-document-search-${crypto.randomUUID()}.mjs`, import.meta.url);
await writeFile(temporary, ts.transpileModule(await readFile(new URL("../app/docs/document-search.ts", import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
try {
  const { findDocumentMatches: find, replaceAllDocumentMatches: replaceAll } = await import(temporary.href);
  const schema = new Schema({ nodes: { doc: { content: "paragraph+" }, paragraph: { content: "inline*", group: "block" }, text: { group: "inline" }, hardBreak: { inline: true, group: "inline", selectable: false } }, marks: { bold: {} } });
  const p = children => schema.node("paragraph", null, children);
  const text = (value, bold = false) => schema.text(value, bold ? [schema.mark("bold")] : []);
  let passed = 0;
  const pass = name => console.log(`PASS ${++passed}: ${name}`);

  const marked = schema.node("doc", null, [p([text("Hello "), text("world", true), text(" and world")])]);
  assert.deepEqual(find(marked, "lo world"), [{ from: 4, to: 12 }]);
  assert.equal(marked.textBetween(find(marked, "lo world")[0].from, find(marked, "lo world")[0].to), "lo world");
  pass("matches use real ProseMirror positions across formatting marks");

  const boundaries = schema.node("doc", null, [p([text("red"), schema.node("hardBreak"), text("blue")]), p([text("green")])]);
  assert.equal(find(boundaries, "redblue").length, 0);
  assert.equal(find(boundaries, "bluegreen").length, 0);
  const blue = find(boundaries, "blue")[0];
  assert.equal(boundaries.textBetween(blue.from, blue.to), "blue");
  pass("hard breaks and block boundaries are never searched as adjacent text");

  const unicode = schema.node("doc", null, [p([text("🙂中文 a+b [x] AbC abc 中文")])]);
  for (const query of ["🙂中文", "a+b", "[x]", "中文"]) {
    const matches = find(unicode, query, true);
    assert.ok(matches.length);
    for (const match of matches) assert.equal(unicode.textBetween(match.from, match.to), query);
  }
  assert.equal(find(unicode, "ABC").length, 2);
  assert.equal(find(unicode, "AbC", true).length, 1);
  assert.equal(find(unicode, "").length, 0);
  pass("Unicode positions, literal regex characters, case sensitivity and empty queries work");

  const source = schema.node("doc", null, [p([text("cat "), text("cat", true), text(" cat")])]);
  let state = EditorState.create({ schema, doc: source, plugins: [history()] });
  const changed = replaceAll(state.tr, "cat", "kitten");
  assert.equal(changed.count, 3);
  state = state.apply(changed.transaction);
  assert.equal(state.doc.textContent, "kitten kitten kitten");
  assert.ok(undo(state, transaction => { state = state.apply(transaction); }));
  assert.ok(state.doc.eq(source));
  const deleted = replaceAll(state.tr, "cat", "");
  state = state.apply(deleted.transaction);
  assert.equal(state.doc.textContent, "  ");
  pass("replace-all adjusts offsets, supports deletion and is undone as one action");

  let concurrent = EditorState.create({ schema, doc: schema.node("doc", null, [p([text("cat cat")])]) });
  const stale = find(concurrent.doc, "cat");
  concurrent = concurrent.apply(concurrent.tr.insertText("remote ", 1));
  assert.notEqual(find(concurrent.doc, "cat")[0].from, stale[0].from);
  concurrent = concurrent.apply(replaceAll(concurrent.tr, "cat", "dog").transaction);
  assert.equal(concurrent.doc.textContent, "remote dog dog");
  assert.equal(replaceAll(concurrent.tr, "", "x").count, 0);
  pass("replacement scans the latest document after a remote-position shift");
  const large = EditorState.create({schema,doc:schema.node("doc",null,[p([text("cat ".repeat(30))])])});
  const untouched = large.tr;
  assert.throws(()=>replaceAll(untouched,"cat","文".repeat(1000)),/一次替换内容过多/);
  assert.equal(untouched.docChanged,false);
  pass("oversized replace-all is rejected before changing the document");
  console.log(`\nAll ${passed} document search groups passed.`);
} finally { await unlink(temporary); }
