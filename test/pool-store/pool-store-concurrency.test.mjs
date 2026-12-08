import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod } from 'node:fs/promises';

import { StoreError } from '../../src/core/errors.js';
import { poolsDir } from '../../src/core/paths.js';
import {
  makeClock,
  makeRoot,
  makeStore,
  readPools,
  readPoolsText,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

function skipAsRoot(t) {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return true;
  }
  return false;
}

const FIXED_NOW = 1_763_730_000_000;

test('B07 revision: 每次成功写入 +1、失败不变、池快照携带变更时的 revision', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  assert.equal(store.getRevision('prompt'), 0);
  assert.equal(store.getRevision('event'), 0);

  await store.createPool('prompt', 'p1');
  assert.equal(store.getRevision('prompt'), 1);
  assert.equal(store.getRevision('event'), 1, 'revision 是 store 级共享计数');
  assert.equal(store.getPool('prompt', 'p1').revision, 1);

  await store.createPool('prompt', 'p2');
  assert.equal(store.getRevision('prompt'), 2);
  assert.equal(store.getPool('prompt', 'p1').revision, 1, '未变更的池保留旧 revision');
  assert.equal(store.getPool('prompt', 'p2').revision, 2);

  const entry = await store.upsertEntry('prompt', 'p1', { value: 'a', weight: 1 });
  assert.equal(store.getRevision('prompt'), 3);
  assert.equal(store.getPool('prompt', 'p1').revision, 3);
  assert.equal(store.getPool('prompt', 'p2').revision, 2);

  // 失败写入不前进。
  await assert.rejects(store.createPool('prompt', 'p1'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(store.upsertEntry('prompt', 'missing', { value: 'x', weight: 1 }), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(store.upsertEntry('prompt', 'p1', { value: 'x', weight: -1 }), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(store.updateEntry('prompt', 'p1', 'missing', { weight: 1 }), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(store.deleteEntry('prompt', 'p1', 'missing'), (error) =>
    isStoreError(error, 'not-found'),
  );
  assert.equal(store.getRevision('prompt'), 3);
  assert.equal(store.getPool('prompt', 'p1').revision, 3);

  await store.updateEntry('prompt', 'p1', entry.id, { weight: 2 });
  assert.equal(store.getRevision('prompt'), 4);
  assert.equal(store.getPool('prompt', 'p1').revision, 4);
  await store.deleteEntry('prompt', 'p1', entry.id);
  assert.equal(store.getRevision('prompt'), 5);
  await store.deletePool('prompt', 'p1');
  assert.equal(store.getRevision('prompt'), 6);
  assert.equal(store.getRevision('event'), 6);

  await store.createPool('event', 'ev');
  assert.equal(store.getRevision('event'), 7);
  assert.equal(store.getRevision('prompt'), 7);
});

test('B07 COW: 旧快照不变、每次写入产生新池对象、元素 deepFreeze', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const a = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });

  const oldPool = store.getPool('prompt', 'p');
  const oldEntry = oldPool.entries[0];
  assert.ok(Object.isFrozen(oldPool));
  assert.ok(Object.isFrozen(oldPool.entries));
  assert.ok(Object.isFrozen(oldEntry));

  const b = await store.upsertEntry('prompt', 'p', { value: 'b', weight: 2 });
  const newPool = store.getPool('prompt', 'p');
  assert.notEqual(newPool, oldPool, '池对象换新');
  assert.equal(newPool.entries[0], oldEntry, '未变更的冻结条目可复用');
  assert.equal(oldPool.entries.length, 1, '旧快照不前进');
  assert.equal(oldPool.weightSum, 1);
  assert.equal(oldPool.entries[0].weight, 1);

  const updated = await store.updateEntry('prompt', 'p', a.id, { value: 'a2', weight: 9 });
  assert.notEqual(updated, oldEntry);
  assert.equal(oldEntry.value, 'a');
  assert.equal(oldEntry.weight, 1);
  assert.equal(store.getPool('prompt', 'p').weightSum, 11);
  assert.equal(store.getPool('prompt', 'p').entries[0].value, 'a2');

  await store.deleteEntry('prompt', 'p', b.id);
  assert.equal(oldPool.entries.length, 1);
  assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.id), [a.id]);

  await store.deletePool('prompt', 'p');
  assert.equal(store.getPool('prompt', 'p'), undefined);
  assert.equal(oldPool.entries[0].value, 'a', '删除后旧快照仍可读');

  assert.throws(() => {
    oldPool.entries.push(oldEntry);
  }, TypeError);
  assert.throws(() => {
    oldEntry.weight = 5;
  }, TypeError);
});

test('B07 并发写: 同池 Promise.all 串行、文件顺序 = 调用顺序、全部落盘', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');

  const total = 12;
  const promises = [];
  for (let index = 0; index < total; index += 1) {
    promises.push(
      store.upsertEntry('prompt', 'p', {
        value: `v${String(index).padStart(2, '0')}`,
        weight: index === 0 ? 0 : 1,
      }),
    );
  }
  const results = await Promise.all(promises);

  assert.equal(results.length, total);
  assert.equal(new Set(results.map((entry) => entry.id)).size, total);
  assert.deepEqual(
    store.getPool('prompt', 'p').entries.map((entry) => entry.value),
    promises.map((_, index) => `v${String(index).padStart(2, '0')}`),
  );
  assert.deepEqual(
    (await readPools('prompt', root)).pools[0].entries.map((entry) => entry.value),
    Array.from({ length: total }, (_, index) => `v${String(index).padStart(2, '0')}`),
  );
  assert.equal(store.getRevision('prompt'), total + 1);
  assert.equal(store.getPool('prompt', 'p').weightSum, total - 1);
});

test('B07 并发写: 同池并发 createPool 只有一个成功，另一个 invalid-input', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();

  const outcome = await Promise.allSettled([
    store.createPool('prompt', 'race'),
    store.createPool('prompt', 'race'),
    store.createPool('prompt', 'race'),
  ]);
  const fulfilled = outcome.filter((item) => item.status === 'fulfilled');
  const rejected = outcome.filter((item) => item.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 2);
  for (const item of rejected) {
    isStoreError(item.reason, 'invalid-input');
  }
  assert.deepEqual(store.listPools('prompt'), ['race']);
  assert.equal(store.getRevision('prompt'), 1);
  assert.equal((await readPools('prompt', root)).pools.length, 1);
});

test('B07 并发写: prompt/event 两个队列互不等待、都落盘、共享 revision 计数', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();

  const promptWrites = [];
  const eventWrites = [];
  const promptPool = store.createPool('prompt', 'p');
  const eventPool = store.createPool('event', 'p');
  await Promise.all([promptPool, eventPool]);
  for (let index = 0; index < 5; index += 1) {
    promptWrites.push(store.upsertEntry('prompt', 'p', { value: `p${index}`, weight: 1 }));
    eventWrites.push(store.upsertEntry('event', 'p', { value: `e${index}`, weight: 1 }));
  }
  await Promise.all([...promptWrites, ...eventWrites]);

  assert.deepEqual(
    store.getPool('prompt', 'p').entries.map((entry) => entry.value),
    ['p0', 'p1', 'p2', 'p3', 'p4'],
  );
  assert.deepEqual(
    store.getPool('event', 'p').entries.map((entry) => entry.value),
    ['e0', 'e1', 'e2', 'e3', 'e4'],
  );
  assert.equal(store.getRevision('prompt'), 12);
  assert.equal(store.getRevision('event'), 12);
  assert.equal((await readPools('prompt', root)).pools[0].entries.length, 5);
  assert.equal((await readPools('event', root)).pools[0].entries.length, 5);
});

test('B07 写失败: reject storage-error（保留 cause）、内存/磁盘/revision 停在旧版本、恢复后可写', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (skipAsRoot(t)) {
    return;
  }
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const entry = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });

  const beforeText = await readPoolsText('prompt', root);
  const beforePool = store.getPool('prompt', 'p');
  const beforeRevision = store.getRevision('prompt');
  await chmod(poolsDir(root), 0o500);
  try {
    await assert.rejects(
      store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 }),
      (error) => {
        isStoreError(error, 'storage-error');
        assert.ok(error.cause, '写入失败应保留底层 cause');
        return true;
      },
    );
    await assert.rejects(store.createPool('prompt', 'q'), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(store.updateEntry('prompt', 'p', entry.id, { weight: 9 }), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(store.deleteEntry('prompt', 'p', entry.id), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(store.deletePool('prompt', 'p'), (error) =>
      isStoreError(error, 'storage-error'),
    );

    assert.equal(store.getPool('prompt', 'p'), beforePool, '内存不前进');
    assert.equal(store.getRevision('prompt'), beforeRevision);
    assert.equal(await readPoolsText('prompt', root), beforeText, '磁盘不动');
    assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.value), ['a']);
  } finally {
    await chmod(poolsDir(root), 0o700);
  }

  await store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
  assert.equal(store.getRevision('prompt'), beforeRevision + 1);
  assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.value), ['a', 'b']);
  assert.deepEqual((await readPools('prompt', root)).pools[0].entries.map((e) => e.value), [
    'a',
    'b',
  ]);
});

test('B07 flush: 等待在途写完成；失败写已 queue 时 flush 仍 resolve', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (skipAsRoot(t)) {
    return;
  }
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');

  const pending = store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  await store.flush();
  assert.equal(store.getPool('prompt', 'p').entries.length, 1);
  await pending;

  await chmod(poolsDir(root), 0o500);
  try {
    const failing = store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
    const rejection = assert.rejects(failing, (error) => isStoreError(error, 'storage-error'));
    await store.flush();
    await rejection;
  } finally {
    await chmod(poolsDir(root), 0o700);
  }
  assert.equal(store.getPool('prompt', 'p').entries.length, 1);
});

test('B07 close: drain 后无丢失、关闭后写 reject、读可用、重复 close 幂等、open 拒绝', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW), random: () => 0 });
  await store.open();
  await store.createPool('prompt', 'p');

  const first = store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  const second = store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
  const third = store.upsertEntry('prompt', 'p', { value: 'c', weight: 1 });
  const closing = store.close();
  assert.equal(store.close(), closing, '重复 close 返回同一个 promise');
  await closing;
  await Promise.all([first, second, third]);

  assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.value), ['a', 'b', 'c']);
  assert.equal(store.getRevision('prompt'), 4);
  assert.deepEqual(store.listPools('prompt'), ['p']);
  assert.deepEqual(
    store.draw('prompt', 'p', 2).map((entry) => entry.value).sort(),
    ['a', 'b'],
  );

  assert.deepEqual((await readPools('prompt', root)).pools[0].entries.map((e) => e.value), [
    'a',
    'b',
    'c',
  ]);

  for (const operation of [
    () => store.createPool('prompt', 'q'),
    () => store.createPool('event', 'q'),
    () => store.upsertEntry('prompt', 'p', { value: 'd', weight: 1 }),
    () => store.updateEntry('prompt', 'p', 'x', { weight: 1 }),
    () => store.deleteEntry('prompt', 'p', 'x'),
    () => store.deletePool('prompt', 'p'),
  ]) {
    await assert.rejects(operation(), (error) => isStoreError(error, 'storage-error'));
  }
  await assert.rejects(store.open(), (error) => isStoreError(error, 'storage-error'));
  await store.close();
  await store.flush();
  assert.equal(store.getRevision('prompt'), 4);
});

test('B07 close: 队列里有失败写时 close 仍能 drain 完成', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (skipAsRoot(t)) {
    return;
  }
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });

  await chmod(poolsDir(root), 0o500);
  try {
    const failing = store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
    const failure = assert.rejects(failing, (error) => isStoreError(error, 'storage-error'));
    await store.close();
    await failure;
  } finally {
    await chmod(poolsDir(root), 0o700);
  }

  assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.value), ['a']);
  assert.deepEqual((await readPools('prompt', root)).pools[0].entries.map((e) => e.value), ['a']);
});
