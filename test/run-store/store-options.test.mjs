import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';

import { createRunStore } from '../../src/run-store/index.js';
import { FakeClock } from './fake-clock.mjs';
import { BASE_TIME, PLUGIN_VERSION, isStoreError, makeRoot } from './helpers.mjs';

test('B06 构造: 非法 StoreOptions → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);

  const invalid = [
    [],
    [{}],
    [{ clock, pluginVersion: PLUGIN_VERSION }],
    [{ root: '', clock, pluginVersion: PLUGIN_VERSION }],
    [{ root: 42, clock, pluginVersion: PLUGIN_VERSION }],
    [{ root, clock: {}, pluginVersion: PLUGIN_VERSION }],
    [{ root, clock: { now: 1 }, pluginVersion: PLUGIN_VERSION }],
    [{ root, clock, pluginVersion: '' }],
    [{ root, clock, pluginVersion: 42 }],
  ];
  for (const args of invalid) {
    assert.throws(
      () => createRunStore(...args),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${JSON.stringify(args)}`,
    );
  }
});

test('B06 openScope: 非法 sessionId → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());

  for (const sessionId of ['', 42, undefined, {}, []]) {
    await assert.rejects(
      store.openScope(sessionId),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${JSON.stringify(sessionId)}`,
    );
  }

  const scope = await store.openScope(null);
  assert.equal(scope.sessionId, null);
});

test('B06 openScope: 并发 open 同一 scope 共享实例', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());

  const [first, second] = await Promise.all([
    store.openScope('session-a'),
    store.openScope('session-a'),
  ]);
  assert.equal(first, second);

  const [globalFirst, globalSecond] = await Promise.all([
    store.openScope(null),
    store.openScope(null),
  ]);
  assert.equal(globalFirst, globalSecond);
  assert.notEqual(first, globalFirst);
});

test('B06 openScope: 打开失败不缓存，修复后可重试', async (t) => {
  const root = await makeRoot(t);
  // 用普通文件占据 root，让 mkdir(runsDir) 失败
  await rm(root, { recursive: true, force: true });
  await writeFile(root, 'not a directory', 'utf8');

  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());

  await assert.rejects(store.openScope('session-a'), (error) => {
    return isStoreError(error, 'storage-error') && error.cause instanceof Error;
  });

  // 修复 root 后同一个 scope 可重新打开
  await rm(root, { force: true });
  await mkdir(root, { recursive: true });
  const scope = await store.openScope('session-a');
  assert.equal(scope.sessionId, 'session-a');
  await scope.append({ taskId: 't', result: 'executed' });
  assert.equal((await scope.read()).records.length, 1);
});

test('B06 构造: null/字符串/数组 options 与非法 logger → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);

  for (const options of [null, 'x', 42, []]) {
    assert.throws(
      () => createRunStore(options),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 options=${JSON.stringify(options)}`,
    );
  }
  for (const logger of [1, null, [], 'log']) {
    assert.throws(
      () => createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger }),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 logger=${JSON.stringify(logger)}`,
    );
  }
});
