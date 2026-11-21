import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

import { createConfigStore } from '../../src/config-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { configFile, scopeDir } from '../../src/core/paths.js';
import { makeClock, makeRoot } from './helpers.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

test('B04 构造: 非法 StoreOptions → invalid-input（同步抛出）', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();

  const invalidCalls = [
    [],
    [null],
    [[]],
    [{}],
    [{ clock }],
    [{ root: '', clock }],
    [{ root: 42, clock }],
    [{ root, clock: {} }],
    [{ root, clock: { now: 1 } }],
    [{ root, clock: null }],
    [{ root, clock, logger: 1 }],
    [{ root, clock, logger: [] }],
  ];

  for (const args of invalidCalls) {
    assert.throws(
      () => createConfigStore(...args),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${JSON.stringify(args)}`,
    );
  }
});

test('B04 构造: 部分 logger 自动补 noop；getTask 非法 taskId 抛 invalid-input', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  /** @type {unknown[][]} */
  const captured = [];
  const store = createConfigStore({
    root,
    clock,
    logger: {
      error: (...args) => captured.push(args),
    },
  });
  t.after(() => store.close());

  const scope = await store.openScope('partial-logger');
  assert.equal(scope.getTask('missing'), undefined);
  for (const taskId of ['', 42, null, undefined, {}]) {
    assert.throws(
      () => scope.getTask(taskId),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${String(taskId)}`,
    );
  }

  for (const sessionId of ['', 42, undefined, {}, []]) {
    await assert.rejects(
      store.openScope(sessionId),
      (error) => isStoreError(error, 'invalid-input'),
      `openScope 应拒绝 ${JSON.stringify(sessionId)}`,
    );
  }

  // 只有 error 方法的 logger 也能在损坏隔离时收到日志。
  const sessionId = 'partial-logger-corrupt';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(configFile(root, sessionId), '{ broken');
  const corruptScope = await store.openScope(sessionId);
  assert.equal(corruptScope.size, 0);
  assert.equal(captured.length >= 1, true);
});
