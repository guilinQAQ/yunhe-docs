import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import * as Y from "yjs";

// No server or real network is used. Compile the actual TypeScript sync engine,
// then exercise its public lifecycle with real Yjs updates and browser doubles.
const temporaryModule = new URL(`./.tmp-document-sync-${crypto.randomUUID()}.mjs`, import.meta.url);
const source = await readFile(new URL("../app/docs/document-sync.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
await writeFile(temporaryModule, compiled);

const encode = update => Buffer.from(update).toString("base64");
const decode = update => new Uint8Array(Buffer.from(update, "base64"));
let passed = 0;

class MemoryStorage {
  entries = new Map();
  failWrites = false;
  beforeRemove = null;
  get length() { return this.entries.size; }
  key(index) { return [...this.entries.keys()][index] ?? null; }
  getItem(key) { return this.entries.get(key) ?? null; }
  setItem(key, value) { if (this.failWrites) throw new Error("QuotaExceeded"); this.entries.set(String(key), String(value)); }
  removeItem(key) { this.beforeRemove?.(key); this.entries.delete(key); }
}

class Clock {
  now = 0;
  nextId = 0;
  jobs = new Map();
  setTimeout = (callback, delay = 0) => {
    const id = ++this.nextId;
    this.jobs.set(id, { at: this.now + delay, callback });
    return id;
  };
  clearTimeout = id => this.jobs.delete(id);
  async advance(milliseconds) {
    const end = this.now + milliseconds;
    while (true) {
      const next = [...this.jobs].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, job] = next;
      this.jobs.delete(id);
      this.now = job.at;
      await job.callback();
      await nextTurn();
    }
    this.now = end;
    await nextTurn();
  }
}

class Server {
  id = crypto.randomUUID();
  userId = "test-editor";
  role = "editor";
  readOnline = true;
  writeOnline = true;
  calls = [];
  updates = [];
  doc = new Y.Doc();
  beforeNextWrite = null;
  loseNextAck = false;
  constructor() {
    this.doc.getText("body").insert(0, "开始");
    this.append(encode(Y.encodeStateAsUpdate(this.doc)));
  }
  append(update, updateId = crypto.randomUUID()) {
    const previous = this.updates.find(row => row.updateId === updateId);
    if (previous) return previous;
    const row = { seq: this.updates.length + 1, updateId, update };
    this.updates.push(row);
    Y.applyUpdate(this.doc, decode(update));
    return row;
  }
  remoteInsert(text) {
    let update;
    const capture = bytes => { update = encode(bytes); };
    this.doc.once("update", capture);
    this.doc.getText("body").insert(this.doc.getText("body").length, text);
    assert.ok(update);
    return this.append(update);
  }
  fetch = async (path, options = {}) => {
    const url = new URL(path, "http://127.0.0.1");
    const method = options.method || "GET";
    this.calls.push({ method, path: url.pathname, after: Number(url.searchParams.get("after")), body: options.body ? JSON.parse(options.body) : null });
    if (!this.readOnline) throw new TypeError("Network unavailable");
    if (method === "GET" && url.pathname === `/api/documents/${this.id}`) {
      const after = Number(url.searchParams.get("after"));
      const remaining = this.updates.filter(row => row.seq > after);
      const updates = remaining.slice(0, Number(url.searchParams.get("limit")) || 100);
      return Response.json({
        document: { id: this.id, name: "同步测试", version: 1, updatedAt: "2026-10-28T00:00:00.000Z" },
        user: { id: this.userId }, workspace: { name: "测试空间" }, role: this.role,
        updates, cursor: updates.at(-1)?.seq ?? after, hasMore: remaining.length > updates.length, presence: [],
      });
    }
    if (method === "POST" && url.pathname === `/api/documents/${this.id}/presence`) return Response.json({ ok: true });
    if (method === "POST" && url.pathname === `/api/documents/${this.id}/updates`) {
      if (!this.writeOnline) throw new TypeError("Network unavailable");
      if (this.role === "viewer") return Response.json({ error: "当前只读" }, { status: 403 });
      const hook = this.beforeNextWrite;
      this.beforeNextWrite = null;
      await hook?.();
      const item = JSON.parse(options.body);
      const duplicate = this.updates.some(row => row.updateId === item.updateId);
      const row = this.append(item.update, item.updateId);
      if (this.loseNextAck) { this.loseNextAck = false; throw new TypeError("Response lost after server commit"); }
      return Response.json({ ok: true, seq: row.seq, duplicate });
    }
    throw new Error(`Unexpected request: ${method} ${path}`);
  };
  get writes() { return this.calls.filter(call => call.method === "POST" && call.path.endsWith("/updates")); }
}

async function until(predicate, label) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (predicate()) return;
    await nextTurn();
  }
  assert.ok(predicate(), label);
}

async function scenario(name, action, DocumentSync) {
  const globals = ["fetch", "window", "localStorage", "setTimeout", "clearTimeout"];
  const previous = new Map(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const server = new Server(), storage = new MemoryStorage(), clock = new Clock(), engines = [];
  const replace = (key, value) => Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  replace("fetch", server.fetch);
  replace("window", new EventTarget());
  replace("localStorage", storage);
  replace("setTimeout", clock.setTimeout);
  replace("clearTimeout", clock.clearTimeout);
  const create = () => {
    const engine = new DocumentSync(server.id, () => {});
    engines.push(engine);
    return engine;
  };
  try {
    await action({ server, storage, clock, create });
    console.log(`PASS ${++passed}: ${name}`);
  } finally {
    for (const engine of engines) { engine.stop(); engine.doc.destroy(); }
    server.doc.destroy();
    for (const key of globals) {
      const descriptor = previous.get(key);
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

try {
  const { DocumentSync } = await import(temporaryModule.href);

  await scenario("offline edits remain in local drafts and sync after reconnect", async ({ server, storage, clock, create }) => {
    const engine = create();
    await engine.start();
    assert.ok(engine.state.ready && engine.state.connected);
    server.readOnline = false;
    engine.doc.getText("body").insert(2, "离线修改");
    assert.equal(engine.state.pending, 1);
    assert.equal(storage.length, 1);
    const draftBeforeRetry = storage.getItem(storage.key(0));
    await clock.advance(250);
    assert.equal(engine.state.connected, false);
    assert.deepEqual(JSON.parse(storage.getItem(storage.key(0))), { ...JSON.parse(draftBeforeRetry), sealed: true });
    assert.equal(server.doc.getText("body").toString(), "开始");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    assert.equal(unload.defaultPrevented, true, "unacknowledged changes warn before closing");
    server.readOnline = true;
    window.dispatchEvent(new Event("online"));
    await until(() => engine.state.pending === 0, "reconnect must drain the pending queue");
    assert.equal(server.doc.getText("body").toString(), "开始离线修改");
    assert.equal(storage.length, 0);
    assert.equal(engine.state.connected, true);
  }, DocumentSync);

  await scenario("a POST acknowledgement never skips an earlier remote update", async ({ server, clock, create }) => {
    const engine = create();
    await engine.start();
    server.beforeNextWrite = () => server.remoteInsert("远端");
    engine.doc.getText("body").insert(2, "本地");
    await clock.advance(250);
    await until(() => engine.state.pending === 0, "local update must be acknowledged");
    assert.equal(server.updates.length, 3);
    assert.equal(engine.doc.getText("body").toString(), "开始本地", "remote update is not in the POST response");
    engine.retry();
    await until(() => engine.doc.getText("body").toString().includes("远端"), "the next pull must fetch the remote update preceding the local write");
    assert.equal(engine.doc.getText("body").toString(), server.doc.getText("body").toString());
    assert.equal(server.calls.filter(call => call.method === "GET").at(-1).after, 1);
  }, DocumentSync);

  await scenario("refresh recovers only this user's document drafts and later saves them", async ({ server, storage, create }) => {
    const first = create();
    await first.start();
    first.doc.getText("body").insert(2, "刷新前草稿");
    first.stop();
    const otherKey = `yunhe-draft:other-user:${server.id}:unrelated`;
    storage.setItem(otherKey, JSON.stringify({ updateId: crypto.randomUUID(), update: encode(Y.encodeStateAsUpdate(server.doc)) }));
    server.writeOnline = false;
    const refreshed = create();
    await refreshed.start();
    assert.equal(refreshed.doc.getText("body").toString(), "开始刷新前草稿");
    assert.equal(refreshed.state.pending, 1);
    assert.equal(storage.length, 2, "unrelated user's draft remains untouched");
    server.writeOnline = true;
    refreshed.retry();
    await until(() => refreshed.state.pending === 0, "recovered draft must eventually be acknowledged");
    assert.equal(server.doc.getText("body").toString(), "开始刷新前草稿");
    assert.equal(storage.length, 1);
    assert.ok(storage.getItem(otherKey));
  }, DocumentSync);

  await scenario("losing edit permission retains drafts, blocks writes and clearly warns", async ({ server, storage, clock, create }) => {
    const engine = create();
    await engine.start();
    engine.doc.getText("body").insert(2, "待保存");
    server.role = "viewer";
    engine.retry();
    await until(() => engine.state.role === "viewer" && engine.state.connected, "permission change must reach the client");
    await clock.advance(250);
    assert.equal(server.writes.length, 0);
    assert.equal(engine.state.pending, 1);
    assert.equal(storage.length, 1);
    assert.match(engine.state.error, /只读/);
    assert.match(engine.state.error, /尚未同步/);
    assert.equal(server.doc.getText("body").toString(), "开始");
    server.role = "editor";
    engine.retry();
    await until(() => engine.state.pending === 0, "restored permission must allow the retained draft to sync");
    assert.equal(server.doc.getText("body").toString(), "开始待保存");
    assert.equal(storage.length, 0);
    assert.equal(engine.state.error, "");
  }, DocumentSync);

  await scenario("identity changes never upload the previous account's queued draft", async ({ server, storage, create }) => {
    const engine = create();
    await engine.start();
    engine.doc.getText("body").insert(2, "原账号草稿");
    server.userId = "different-account";
    engine.retry();
    await until(() => engine.state.role === "viewer" && !engine.state.connected, "changed identity must stop editing");
    assert.equal(server.writes.length, 0);
    assert.equal(engine.state.pending, 1);
    assert.equal(storage.length, 1);
    assert.equal(engine.state.userId, "test-editor");
  }, DocumentSync);

  await scenario("continuous typing persists every change then sends one bounded batch", async ({ server, storage, clock, create }) => {
    const engine = create(); await engine.start();
    const originalKeys = [];
    for (let i = 0; i < 30; i++) {
      engine.doc.getText("body").insert(engine.doc.getText("body").length, String(i % 10));
      assert.equal(storage.length, i + 1, "each edit reaches durable draft storage immediately");
    }
    originalKeys.push(...storage.entries.keys());
    storage.beforeRemove = key => {
      if (originalKeys.includes(key)) {
        assert.ok([...storage.entries].some(([storedKey, value]) => !originalKeys.includes(storedKey) && JSON.parse(value).sealed), "replacement is durable before deleting any original draft");
      }
    };
    await clock.advance(250);
    await until(() => engine.state.pending === 0, "batch must finish saving");
    assert.equal(server.writes.length, 1);
    assert.equal(server.doc.getText("body").toString(), engine.doc.getText("body").toString());
    assert.equal(storage.length, 0);
  }, DocumentSync);

  await scenario("a lost batch acknowledgement reuses its exact ID after refresh", async ({ server, storage, clock, create }) => {
    const first = create(); await first.start();
    for (const value of ["甲", "乙", "丙"]) first.doc.getText("body").insert(first.doc.getText("body").length, value);
    server.loseNextAck = true;
    await clock.advance(250);
    assert.equal(first.state.pending, 1);
    const requestBeforeRefresh = server.writes.at(-1).body;
    assert.equal(server.updates.length, 2, "the server already committed the batch");
    assert.equal(storage.length, 1);
    assert.equal(JSON.parse(storage.getItem(storage.key(0))).sealed, true);
    first.stop();
    const refreshed = create(); await refreshed.start();
    assert.equal(refreshed.state.pending, 0);
    assert.deepEqual(server.writes.at(-1).body, requestBeforeRefresh);
    assert.equal(server.updates.length, 2, "retry is deduplicated, not reissued with a new identity");
    assert.equal(refreshed.doc.getText("body").toString(), "开始甲乙丙");
    assert.equal(storage.length, 0);
  }, DocumentSync);

  await scenario("typing while a batch is in flight is saved as a separate batch", async ({ server, storage, clock, create }) => {
    const engine = create(); await engine.start();
    for (const value of ["甲", "乙"]) engine.doc.getText("body").insert(engine.doc.getText("body").length, value);
    server.beforeNextWrite = () => {
      for (const value of ["丙", "丁"]) engine.doc.getText("body").insert(engine.doc.getText("body").length, value);
    };
    await clock.advance(250);
    await until(() => engine.state.pending === 0, "edits arriving during a request must not be discarded");
    assert.equal(server.writes.length, 2);
    assert.notEqual(server.writes[0].body.updateId, server.writes[1].body.updateId);
    assert.equal(server.doc.getText("body").toString(), "开始甲乙丙丁");
    assert.equal(storage.length, 0);
  }, DocumentSync);

  await scenario("large draft updates split before the server's 128 KiB limit", async ({ server, storage, clock, create }) => {
    const engine = create(); await engine.start();
    for (const value of ["a", "b", "c"]) engine.doc.getText("body").insert(engine.doc.getText("body").length, value.repeat(70000));
    await clock.advance(250);
    await until(() => engine.state.pending === 0, "large drafts must drain in valid batches");
    assert.equal(server.writes.length, 3);
    for (const call of server.writes) assert.ok(decode(call.body.update).byteLength <= 128 * 1024);
    assert.equal(server.doc.getText("body").toString(), engine.doc.getText("body").toString());
    assert.equal(storage.length, 0);
  }, DocumentSync);

  await scenario("failed replacement persistence preserves original drafts and stable retries", async ({ server, storage, clock, create }) => {
    const engine = create(); await engine.start();
    for (const value of ["甲", "乙"]) engine.doc.getText("body").insert(engine.doc.getText("body").length, value);
    const originals = [...storage.entries];
    storage.failWrites = true; server.writeOnline = false;
    await clock.advance(250);
    assert.deepEqual([...storage.entries], originals, "failed coalescing must never remove source drafts");
    assert.equal(engine.state.pending, 2);
    const failedRequest = server.writes.at(-1).body;
    storage.failWrites = false; server.writeOnline = true;
    engine.retry();
    await until(() => engine.state.pending === 0, "original drafts remain sendable when storage recovers");
    assert.deepEqual(server.writes[1].body, failedRequest);
    assert.equal(server.doc.getText("body").toString(), "开始甲乙");
    assert.equal(storage.length, 0);
  }, DocumentSync);

  console.log(`\n${passed} document sync scenarios passed (real Yjs; mocked browser, clock and transport).`);
} finally {
  await unlink(fileURLToPath(temporaryModule));
}
