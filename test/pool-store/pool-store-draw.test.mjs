import test from 'node:test';
import assert from 'node:assert/strict';

import { StoreError } from '../../src/core/errors.js';
import {
  makeClock,
  makeLogger,
  makeRandom,
  makeRoot,
  makeStore,
  readPoolsText,
} from './helpers.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

/**
 * 建一个池并写入条目。
 *
 * @param {import('../../src/contracts/index.js').PoolStore} store
 * @param {'prompt' | 'event'} kind
 * @param {{ value: string, weight: number }[]} specs
 */
async function makePool(store, kind, specs) {
  await store.createPool(kind, 'p');
  const entries = [];
  for (const spec of specs) {
    entries.push(await store.upsertEntry(kind, 'p', spec));
  }
  return entries;
}

test('B07 draw: count 默认 1、返回冻结数组、元素来自快照', async (t) => {
  const root = await makeRoot(t);
  const { random } = makeRandom([0.5]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  const entries = await makePool(store, 'prompt', [
    { value: 'a', weight: 1 },
    { value: 'b', weight: 1 },
  ]);

  const result = store.draw('prompt', 'p');
  assert.equal(result.length, 1);
  assert.equal(result[0], entries[1], 'random=0.5 在两等权条目中选第二条');
  assert.ok(Object.isFrozen(result), '结果数组冻结');
  assert.ok(Object.isFrozen(result[0]), '条目本身是快照里冻结的对象');
});

test('B07 draw: 固定 random 序列断言加权不放回的选中顺序', async (t) => {
  const root = await makeRoot(t);
  const { random, calls } = makeRandom([0, 0.9999999999999999]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  await makePool(store, 'prompt', [
    { value: 'a', weight: 1 },
    { value: 'b', weight: 2 },
    { value: 'c', weight: 3 },
  ]);

  const result = store.draw('prompt', 'p', 2);
  assert.deepEqual(result.map((entry) => entry.value), ['a', 'c']);
  assert.equal(calls(), 2, '不放回：两轮各取一次随机数');
});

test('B07 draw: random=0 选中权重>0 的第一条（跳过 weight=0）', async (t) => {
  const root = await makeRoot(t);
  const { random } = makeRandom([0]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  await makePool(store, 'prompt', [
    { value: 'zero', weight: 0 },
    { value: 'first', weight: 1 },
    { value: 'second', weight: 1 },
  ]);

  assert.deepEqual(store.draw('prompt', 'p').map((entry) => entry.value), ['first']);
});

test('B07 draw: random 接近 1 / 恰好 1 都选中最后一条', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock() });
  await store.open();
  await makePool(store, 'prompt', [
    { value: 'a', weight: 1 },
    { value: 'b', weight: 1 },
    { value: 'c', weight: 1 },
  ]);

  for (const value of [0.9999999999999999, 1]) {
    const { random } = makeRandom([value]);
    const storeWithRandom = makeStore(t, { root, clock: makeClock(), random });
    await storeWithRandom.open();
    assert.deepEqual(
      storeWithRandom.draw('prompt', 'p').map((entry) => entry.value),
      ['c'],
      `random=${value}`,
    );
  }
});

test('B07 draw: weight=0 永不选中，即使 count 大于有效条目数', async (t) => {
  const root = await makeRoot(t);
  const { random } = makeRandom([0, 0.5, 0.999999]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  await makePool(store, 'prompt', [
    { value: 'zero', weight: 0 },
    { value: 'a', weight: 2 },
    { value: 'b', weight: 1 },
  ]);

  const result = store.draw('prompt', 'p', 99);
  assert.deepEqual(result.map((entry) => entry.value).sort(), ['a', 'b'], '返回全部有效条目');
  assert.equal(result.length, 2);
});

test('B07 draw: 不放回（结果不重复）、count > size 返回全部、clamp 到有效条目数', async (t) => {
  const root = await makeRoot(t);
  const { random } = makeRandom([0.1, 0.7, 0.3, 0.9]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  await makePool(store, 'prompt', [
    { value: 'a', weight: 1 },
    { value: 'b', weight: 1 },
    { value: 'c', weight: 1 },
    { value: 'zero', weight: 0 },
  ]);

  const two = store.draw('prompt', 'p', 2);
  assert.equal(two.length, 2);
  assert.equal(new Set(two.map((entry) => entry.id)).size, 2);

  const all = store.draw('prompt', 'p', 99);
  assert.deepEqual(all.map((entry) => entry.value).sort(), ['a', 'b', 'c']);
  assert.equal(new Set(all.map((entry) => entry.id)).size, 3);
});

test('B07 draw: 空池 / 全零权重 / 不存在的池 → []，不抛错、不记日志', async (t) => {
  const root = await makeRoot(t);
  const { logger, entries } = makeLogger();
  const store = makeStore(t, { root, clock: makeClock(), logger });
  await store.open();
  await store.createPool('prompt', 'empty');
  await store.createPool('prompt', 'zero');
  await store.upsertEntry('prompt', 'zero', { value: 'a', weight: 0 });
  await store.upsertEntry('prompt', 'zero', { value: 'b', weight: 0 });

  assert.deepEqual(store.draw('prompt', 'empty'), []);
  assert.deepEqual(store.draw('prompt', 'zero'), []);
  assert.deepEqual(store.draw('prompt', 'missing'), []);
  assert.deepEqual(store.draw('event', 'missing', 5), []);
  assert.deepEqual(entries, [], '空池不是错误，不写日志');
});

test('B07 draw: 不写盘、不改 revision、不改池快照', async (t) => {
  const root = await makeRoot(t);
  const { random } = makeRandom([0.25]);
  const store = makeStore(t, { root, clock: makeClock(), random });
  await store.open();
  const poolEntries = await makePool(store, 'prompt', [
    { value: 'a', weight: 1 },
    { value: 'b', weight: 2 },
  ]);
  const beforeText = await readPoolsText('prompt', root);
  const beforeRevision = store.getRevision('prompt');
  const beforePool = store.getPool('prompt', 'p');

  for (let i = 0; i < 5; i += 1) {
    store.draw('prompt', 'p', 2);
  }

  assert.equal(store.getRevision('prompt'), beforeRevision);
  assert.equal(store.getPool('prompt', 'p'), beforePool, '池快照对象不变');
  assert.equal(await readPoolsText('prompt', root), beforeText, 'draw 不写盘');
  assert.deepEqual(store.getPool('prompt', 'p').entries, poolEntries);
});

test('B07 draw: count 非法 / kind 非法 / 池名非法 → 同步抛 invalid-input', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(), random: () => 0 });
  await store.open();
  await store.createPool('prompt', 'p');

  for (const count of [0, -1, 1.5, Number.NaN, Infinity, '2', null]) {
    assert.throws(
      () => store.draw('prompt', 'p', count),
      (error) => isStoreError(error, 'invalid-input'),
      `count=${String(count)}`,
    );
  }
  assert.throws(() => store.draw('bogus', 'p'), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => store.draw('prompt', 'bad name'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  assert.equal(store.draw('prompt', 'p', 1).length, 0, '空池合法');
});

test('B07 draw: 等权重时 random 决定位置（确定性分布）', async (t) => {
  const root = await makeRoot(t);
  const expectations = [
    [0, 'a'],
    [0.3, 'a'],
    [0.5, 'b'],
    [0.9999999999999999, 'c'],
  ];
  for (const [value, expected] of expectations) {
    const store = makeStore(t, {
      root,
      clock: makeClock(),
      random: makeRandom([value]).random,
    });
    await store.open();
    await store.createPool('event', 'ev');
    for (const name of ['a', 'b', 'c']) {
      await store.upsertEntry('event', 'ev', { value: name, weight: 1 });
    }
    assert.deepEqual(
      store.draw('event', 'ev').map((entry) => entry.value),
      [expected],
      `random=${value}`,
    );
    await store.deletePool('event', 'ev');
  }
});
