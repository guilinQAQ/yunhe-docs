
import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import ts from "typescript";

// 密码哈希与校验：纯函数，不需要浏览器或服务。
const temporaryModule = new URL('./.tmp-password-' + crypto.randomUUID() + '.mjs', import.meta.url);
const source = await readFile(new URL("../app/server/password.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
await writeFile(temporaryModule, compiled);
const { hashPassword, verifyPassword, validatePassword, randomToken, randomSalt } = await import(temporaryModule.href);
await unlink(temporaryModule);

let passed = 0;
async function check(name, run) {
  await run();
  console.log("PASS " + (++passed) + ": " + name);
}

await check("哈希与校验：正确密码通过，错误密码不通过", async () => {
  const { salt, hash } = await hashPassword("yunhe-pass-123");
  assert.ok(salt.length >= 16, "salt 长度");
  assert.ok(hash.length >= 32, "hash 长度");
  assert.equal(await verifyPassword("yunhe-pass-123", salt, hash), true);
  assert.equal(await verifyPassword("yunhe-pass-124", salt, hash), false);
  assert.equal(await verifyPassword("", salt, hash), false);
  assert.equal(await verifyPassword("yunhe-pass-123", salt, hash.slice(0, -2) + "AA"), false);
});

await check("同一密码每次生成不同盐和哈希", async () => {
  const first = await hashPassword("same-password");
  const second = await hashPassword("same-password");
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(await verifyPassword("same-password", first.salt, first.hash), true);
  assert.equal(await verifyPassword("same-password", second.salt, second.hash), true);
});

await check("随机 token 是 URL 安全且不重复", () => {
  const seen = new Set();
  for (let index = 0; index < 50; index += 1) {
    const token = randomToken(32);
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.ok(token.length >= 40);
    assert.ok(!seen.has(token));
    seen.add(token);
  }
  assert.notEqual(randomSalt(), randomSalt());
});

await check("密码长度校验：至少 8 位，最多 128 位", () => {
  assert.equal(validatePassword("12345678"), "12345678");
  assert.throws(() => validatePassword("1234567"), /至少需要 8 个字符/);
  assert.throws(() => validatePassword(""), /至少需要 8 个字符/);
  assert.throws(() => validatePassword(12345678), /请输入密码/);
  assert.throws(() => validatePassword("x".repeat(129)), /不能超过 128 个字符/);
});

await check("空参数校验不会抛异常", async () => {
  assert.equal(await verifyPassword("", "", ""), false);
  assert.equal(await verifyPassword("password", "", "hash"), false);
  assert.equal(await verifyPassword(undefined, "salt", "hash"), false);
});

console.log("\n密码与会话基础函数测试全部通过：" + passed + " 组");
