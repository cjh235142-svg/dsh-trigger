import test from 'node:test';
import assert from 'node:assert/strict';

import { StoreError } from '../../src/core/errors.js';
import { poolsDir } from '../../src/core/paths.js';
import {
  listNames,
  makeClock,
  makeRoot,
  makeStore,
  readPools,
  readPoolsText,
} from './helpers.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

const FIXED_NOW = 1_763_730_000_000;

test('B07 createPool: 新池可读、返回快照；重复池名 → invalid-input 且不改盘', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();

  const pool = await store.createPool('prompt', 'greeting');
  assert.equal(pool.name, 'greeting');
  assert.deepEqual(pool.entries, []);
  assert.equal(pool.weightSum, 0);
  assert.equal(pool.revision, store.getRevision('prompt'));
  assert.ok(Object.isFrozen(pool));
  assert.equal(store.getPool('prompt', 'greeting'), pool);

  const before = await readPoolsText('prompt', root);
  const beforeRevision = store.getRevision('prompt');
  await assert.rejects(store.createPool('prompt', 'greeting'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  assert.equal(store.getRevision('prompt'), beforeRevision);
  assert.equal(await readPoolsText('prompt', root), before, '失败不改盘');

  await assert.rejects(store.deletePool('prompt', 'missing'), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(store.deletePool('event', 'greeting'), (error) =>
    isStoreError(error, 'not-found'),
  );
});

test('B07 池名规则: 合法名接受、非法名 → invalid-input（写接口 reject）', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();

  const valid = ['a', 'A_1', '_x', 'a.b', 'a_b.c.1', 'Z9'];
  for (const [index, name] of valid.entries()) {
    const pool = await store.createPool('prompt', name);
    assert.equal(pool.name, name);
    assert.equal(index + 1, store.listPools('prompt').length);
  }

  const invalid = ['', '1abc', 'a-b', 'a b', 'a/b', 'a..b', 'a.', 'a:', '中文', null, 42];
  for (const name of invalid) {
    await assert.rejects(store.createPool('prompt', name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.deepEqual(store.listPools('prompt'), [...valid].sort());

  await assert.rejects(store.createPool('bogus', 'x'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  assert.throws(() => store.listPools('bogus'), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => store.getPool('bogus', 'x'), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => store.getPool('prompt', 'bad name'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
});

test('B07 upsertEntry: 无 id 新建并生成唯一 id；条目顺序 = 创建顺序', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');

  const first = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  const second = await store.upsertEntry('prompt', 'p', { value: 'b', weight: 2 });
  const third = await store.upsertEntry('prompt', 'p', { value: 'c', weight: 0 });
  assert.equal(typeof first.id, 'string');
  assert.ok(first.id.length > 0);
  assert.equal(new Set([first.id, second.id, third.id]).size, 3, 'id 唯一');
  assert.ok(Object.isFrozen(first));

  assert.deepEqual(
    store.getPool('prompt', 'p').entries.map((entry) => entry.value),
    ['a', 'b', 'c'],
  );
  assert.equal(store.getPool('prompt', 'p').weightSum, 3);
  assert.deepEqual(
    (await readPools('prompt', root)).pools[0].entries.map((entry) => ({
      id: entry.id,
      value: entry.value,
      weight: entry.weight,
    })),
    [
      { id: first.id, value: 'a', weight: 1 },
      { id: second.id, value: 'b', weight: 2 },
      { id: third.id, value: 'c', weight: 0 },
    ],
  );
});

test('B07 upsertEntry: 带 id 更新且保持位置；id 不存在 → not-found', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const first = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  const second = await store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
  const beforeRevision = store.getRevision('prompt');

  const updated = await store.upsertEntry('prompt', 'p', { id: first.id, value: 'a2', weight: 9 });
  assert.deepEqual(updated, { id: first.id, value: 'a2', weight: 9 });
  assert.equal(updated.id, first.id, 'id 不变');
  assert.deepEqual(
    store.getPool('prompt', 'p').entries.map((entry) => entry.value),
    ['a2', 'b'],
    '位置保持',
  );
  assert.equal(store.getPool('prompt', 'p').entries[1].id, second.id);
  assert.equal(store.getRevision('prompt'), beforeRevision + 1);

  const beforeText = await readPoolsText('prompt', root);
  await assert.rejects(
    store.upsertEntry('prompt', 'p', { id: 'no-such-id', value: 'x', weight: 1 }),
    (error) => isStoreError(error, 'not-found'),
  );
  assert.equal(await readPoolsText('prompt', root), beforeText);
  assert.equal(store.getRevision('prompt'), beforeRevision + 1);

  await assert.rejects(
    store.upsertEntry('prompt', 'missing', { value: 'x', weight: 1 }),
    (error) => isStoreError(error, 'not-found'),
  );
});

test('B07 upsertEntry: 权重校验（负数/NaN/Infinity/非数字/缺失）→ invalid-input、不改 revision/盘', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  await store.upsertEntry('prompt', 'p', { value: 'base', weight: 1 });

  const badWeights = [-1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null, undefined, {}];
  const beforeText = await readPoolsText('prompt', root);
  const beforeRevision = store.getRevision('prompt');
  for (const weight of badWeights) {
    await assert.rejects(
      store.upsertEntry('prompt', 'p', { value: 'x', weight }),
      (error) => isStoreError(error, 'invalid-input'),
      `weight=${String(weight)}`,
    );
    await assert.rejects(
      store.upsertEntry('prompt', 'p', { value: 'x' }),
      (error) => isStoreError(error, 'invalid-input'),
      'weight 缺失',
    );
  }
  assert.equal(store.getRevision('prompt'), beforeRevision);
  assert.equal(await readPoolsText('prompt', root), beforeText);

  // 0 是合法权重（只是不参与抽取）。
  const zero = await store.upsertEntry('prompt', 'p', { value: 'zero', weight: 0 });
  assert.equal(zero.weight, 0);
  assert.equal(store.getRevision('prompt'), beforeRevision + 1);

  const negativeZero = await store.upsertEntry('prompt', 'p', { value: 'neg-zero', weight: -0 });
  assert.equal(negativeZero.weight, 0);
});

test('B07 upsertEntry: value 必须字符串、entry 必须 plain object、id 形状非法 → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const beforeRevision = store.getRevision('prompt');
  const beforeText = await readPoolsText('prompt', root);

  const badEntries = [
    { value: 1, weight: 1 },
    { value: null, weight: 1 },
    { weight: 1 },
    { id: '', value: 'x', weight: 1 },
    { id: 42, value: 'x', weight: 1 },
    [],
    'x',
    null,
  ];
  for (const entry of badEntries) {
    await assert.rejects(
      store.upsertEntry('prompt', 'p', entry),
      (error) => isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(store.getRevision('prompt'), beforeRevision);
  assert.equal(await readPoolsText('prompt', root), beforeText);

  // 未知字段被忽略。
  const entry = await store.upsertEntry('prompt', 'p', {
    value: 'x',
    weight: 1,
    unknown: 'drop',
  });
  assert.deepEqual(Object.keys(entry).sort(), ['id', 'value', 'weight']);
});

test('B07 updateEntry: 只改 weight / 只改 value，部分字段更新', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const entry = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  await store.upsertEntry('prompt', 'p', { value: 'b', weight: 2 });

  const onlyWeight = await store.updateEntry('prompt', 'p', entry.id, { weight: 7 });
  assert.deepEqual(onlyWeight, { id: entry.id, value: 'a', weight: 7 });
  const onlyValue = await store.updateEntry('prompt', 'p', entry.id, { value: 'a2' });
  assert.deepEqual(onlyValue, { id: entry.id, value: 'a2', weight: 7 });

  assert.deepEqual(
    store.getPool('prompt', 'p').entries.map((e) => ({ id: e.id, value: e.value, weight: e.weight })),
    [
      { id: entry.id, value: 'a2', weight: 7 },
      { id: store.getPool('prompt', 'p').entries[1].id, value: 'b', weight: 2 },
    ],
  );
  assert.equal(store.getPool('prompt', 'p').weightSum, 9);
  assert.deepEqual((await readPools('prompt', root)).pools[0].entries[0], {
    id: entry.id,
    value: 'a2',
    weight: 7,
  });
});

test('B07 updateEntry: 池/条目不存在 → not-found；patch 非法 → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const entry = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });

  await assert.rejects(store.updateEntry('prompt', 'missing', entry.id, { weight: 2 }), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(store.updateEntry('prompt', 'p', 'missing', { weight: 2 }), (error) =>
    isStoreError(error, 'not-found'),
  );

  const invalidPatches = [
    null,
    'x',
    [],
    {},
    { unknown: 1 },
    { value: 1 },
    { weight: -1 },
    { weight: Number.NaN },
    { weight: Infinity },
    { value: 'ok', weight: 'nope' },
  ];
  const beforeRevision = store.getRevision('prompt');
  const beforeText = await readPoolsText('prompt', root);
  for (const patch of invalidPatches) {
    await assert.rejects(
      store.updateEntry('prompt', 'p', entry.id, patch),
      (error) => isStoreError(error, 'invalid-input'),
      JSON.stringify(patch),
    );
  }
  assert.equal(store.getRevision('prompt'), beforeRevision);
  assert.equal(await readPoolsText('prompt', root), beforeText);
  assert.deepEqual(store.getPool('prompt', 'p').entries[0], { id: entry.id, value: 'a', weight: 1 });
});

test('B07 deleteEntry: 落盘、后续条目顺序保持；不存在 → not-found', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const a = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  const b = await store.upsertEntry('prompt', 'p', { value: 'b', weight: 1 });
  const c = await store.upsertEntry('prompt', 'p', { value: 'c', weight: 1 });

  await store.deleteEntry('prompt', 'p', b.id);
  assert.deepEqual(store.getPool('prompt', 'p').entries.map((e) => e.id), [a.id, c.id]);
  assert.deepEqual((await readPools('prompt', root)).pools[0].entries.map((e) => e.id), [
    a.id,
    c.id,
  ]);

  const beforeRevision = store.getRevision('prompt');
  await assert.rejects(store.deleteEntry('prompt', 'p', b.id), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(store.deleteEntry('prompt', 'missing', b.id), (error) =>
    isStoreError(error, 'not-found'),
  );
  assert.equal(store.getRevision('prompt'), beforeRevision);
  await assert.rejects(store.deleteEntry('prompt', 'p', ''), (error) =>
    isStoreError(error, 'invalid-input'),
  );
});

test('B07 deletePool: 落盘；删光条目后池仍在（weightSum=0）；删池后条目不可见', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  const entry = await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  await store.deleteEntry('prompt', 'p', entry.id);

  const empty = store.getPool('prompt', 'p');
  assert.ok(empty, '删光条目后池仍在');
  assert.deepEqual(empty.entries, []);
  assert.equal(empty.weightSum, 0);
  assert.deepEqual((await readPools('prompt', root)).pools, [{ name: 'p', entries: [] }]);

  await store.deletePool('prompt', 'p');
  assert.equal(store.getPool('prompt', 'p'), undefined);
  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual((await readPools('prompt', root)).pools, []);
  assert.deepEqual(await listNames(poolsDir(root)), ['prompts.json']);
});

test('B07 池名排序: listPools 按名字字典序（大小写敏感）', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  for (const name of ['zeta', 'Alpha', 'alpha', 'Beta']) {
    await store.createPool('event', name);
  }
  assert.deepEqual(store.listPools('event'), ['Alpha', 'Beta', 'alpha', 'zeta']);
});

test('B07 未知字段写回丢弃: 加载未知池/条目字段后一次写入只保留规范字段', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'p');
  await store.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });

  const data = await readPools('prompt', root);
  assert.deepEqual(Object.keys(data), ['formatVersion', 'updatedAt', 'pools']);
  assert.deepEqual(Object.keys(data.pools[0]), ['name', 'entries']);
  assert.deepEqual(Object.keys(data.pools[0].entries[0]), ['id', 'value', 'weight']);
});
