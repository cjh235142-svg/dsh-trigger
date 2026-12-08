import test from 'node:test';
import { assertMode } from '../helpers/platform.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';

import { createPoolStore } from '../../src/pool-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { eventPoolsFile, poolsDir, promptPoolsFile } from '../../src/core/paths.js';
import {
  exists,
  listNames,
  makeClock,
  makeLogger,
  makeRoot,
  makeStore,
  modeOf,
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

test('B07 open: 两个文件都缺省 → 空池集、open 幂等、不创建 pools 目录', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW), logger: makeLogger().logger });

  await store.open();
  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual(store.listPools('event'), []);
  assert.equal(store.getPool('prompt', 'anything'), undefined);
  assert.deepEqual(store.draw('prompt', 'anything'), []);
  assert.equal(store.getRevision('prompt'), 0);
  assert.equal(store.getRevision('event'), 0);
  assert.equal(await exists(poolsDir(root)), false, 'open 只读，不建目录');

  await store.open();
  await store.open();
  assert.deepEqual(store.listPools('prompt'), []);
  assert.equal(await exists(poolsDir(root)), false);
});

test('B07 open: 加载既有文件 → 池/条目/weightSum/revision=0、deepFreeze、未知字段忽略', async (t) => {
  const root = await makeRoot(t);
  await mkdir(poolsDir(root), { recursive: true, mode: 0o700 });
  await writeFile(
    promptPoolsFile(root),
    `${JSON.stringify(
      {
        formatVersion: 1,
        updatedAt: 42,
        unknownTopLevel: { keep: false },
        pools: [
          {
            name: 'greeting',
            unknownPoolField: 'drop',
            entries: [
              { id: 'e-1', value: '早上好', weight: 2, unknownEntryField: true },
              { id: 'e-2', value: '晚上好', weight: 1 },
            ],
          },
          { name: 'empty', entries: [] },
        ],
      },
      null,
      2,
    )}\n`,
  );

  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();

  assert.deepEqual(store.listPools('prompt'), ['empty', 'greeting'], '按名字排序');
  assert.deepEqual(store.listPools('event'), []);

  const pool = store.getPool('prompt', 'greeting');
  assert.ok(pool);
  assert.equal(pool.name, 'greeting');
  assert.equal(pool.revision, 0, '加载后 revision 从 0 开始');
  assert.equal(pool.weightSum, 3);
  assert.deepEqual(
    pool.entries.map((entry) => ({ id: entry.id, value: entry.value, weight: entry.weight })),
    [
      { id: 'e-1', value: '早上好', weight: 2 },
      { id: 'e-2', value: '晚上好', weight: 1 },
    ],
  );
  assert.deepEqual(Object.keys(pool.entries[0]).sort(), ['id', 'value', 'weight'], '未知字段丢弃');
  assert.deepEqual(
    Object.keys(pool).sort(),
    ['entries', 'name', 'revision', 'weightSum'],
    '未知池字段丢弃',
  );

  const empty = store.getPool('prompt', 'empty');
  assert.ok(empty);
  assert.deepEqual(empty.entries, []);
  assert.equal(empty.weightSum, 0);

  assert.ok(Object.isFrozen(pool), '池冻结');
  assert.ok(Object.isFrozen(pool.entries), '条目数组冻结');
  assert.ok(Object.isFrozen(pool.entries[0]), '条目冻结');
  assert.ok(Object.isFrozen(empty.entries), '空条目数组冻结');
  assert.ok(Object.isFrozen(store.listPools('prompt')), '池名列表冻结');

  assert.equal(
    await readPoolsText('prompt', root),
    `${JSON.stringify(
      {
        formatVersion: 1,
        updatedAt: 42,
        unknownTopLevel: { keep: false },
        pools: [
          {
            name: 'greeting',
            unknownPoolField: 'drop',
            entries: [
              { id: 'e-1', value: '早上好', weight: 2, unknownEntryField: true },
              { id: 'e-2', value: '晚上好', weight: 1 },
            ],
          },
          { name: 'empty', entries: [] },
        ],
      },
      null,
      2,
    )}\n`,
    'open 不改写文件',
  );
});

test('B07 文件格式: pretty JSON + 末尾换行、formatVersion/updatedAt、目录 0700 / 文件 0600', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const store = makeStore(t, { root, clock });
  await store.open();
  await store.createPool('prompt', 'greeting');
  clock.advance(250);
  await store.upsertEntry('prompt', 'greeting', { value: 'hi', weight: 2 });

  const text = await readPoolsText('prompt', root);
  assert.ok(text.startsWith('{\n'), 'pretty JSON');
  assert.ok(text.endsWith('\n'), '末尾换行');
  const data = JSON.parse(text);
  assert.deepEqual(Object.keys(data), ['formatVersion', 'updatedAt', 'pools']);
  assert.equal(data.formatVersion, 1);
  assert.equal(data.updatedAt, clock.value);
  assert.deepEqual(data.pools, [
    { name: 'greeting', entries: [{ id: data.pools[0].entries[0].id, value: 'hi', weight: 2 }] },
  ]);

  assertMode(await modeOf(poolsDir(root)), 0o700, 'pools 目录 0700');
  assertMode(await modeOf(promptPoolsFile(root)), 0o600, '池文件 0600');
  const dirMode = (await stat(poolsDir(root))).mode & 0o777; // 仅 POSIX 有意义
  assertMode(dirMode, 0o700);
});

test('B07 重启读回: 关闭后新实例 open 读到相同的池/条目/权重', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const first = makeStore(t, { root, clock });
  await first.open();
  await first.createPool('prompt', 'p');
  const e1 = await first.upsertEntry('prompt', 'p', { value: 'a', weight: 1 });
  await first.upsertEntry('prompt', 'p', { value: 'b', weight: 0 });
  await first.createPool('event', 'ev');
  await first.upsertEntry('event', 'ev', { value: 'weather.rain', weight: 5 });
  await first.close();

  const second = makeStore(t, { root, clock });
  await second.open();
  assert.deepEqual(second.listPools('prompt'), ['p']);
  const pool = second.getPool('prompt', 'p');
  assert.ok(pool);
  assert.deepEqual(
    pool.entries.map((entry) => ({ id: entry.id, value: entry.value, weight: entry.weight })),
    [
      { id: e1.id, value: 'a', weight: 1 },
      { id: pool.entries[1].id, value: 'b', weight: 0 },
    ],
  );
  assert.equal(pool.revision, 0);
  assert.equal(pool.weightSum, 1);
  assert.deepEqual(second.getPool('event', 'ev').entries.map((entry) => entry.value), [
    'weather.rain',
  ]);
  assert.equal(second.getRevision('prompt'), 0);
});

test('B07 空条目池合法: entries: [] 加载后 weightSum=0、draw 返回 []', async (t) => {
  const root = await makeRoot(t);
  await mkdir(poolsDir(root), { recursive: true, mode: 0o700 });
  await writeFile(
    promptPoolsFile(root),
    `${JSON.stringify({ formatVersion: 1, updatedAt: 0, pools: [{ name: 'empty', entries: [] }] })}\n`,
  );
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  assert.equal(store.getPool('prompt', 'empty').weightSum, 0);
  assert.deepEqual(store.draw('prompt', 'empty', 3), []);
});

test('B07 prompt/event 隔离: 同名池、各自文件、各自删除互不影响', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  await store.createPool('prompt', 'shared');
  await store.createPool('event', 'shared');
  const promptEntry = await store.upsertEntry('prompt', 'shared', {
    value: 'prompt-value',
    weight: 1,
  });
  const eventEntry = await store.upsertEntry('event', 'shared', {
    value: 'event-value',
    weight: 1,
  });

  assert.deepEqual(store.getPool('prompt', 'shared').entries.map((e) => e.value), ['prompt-value']);
  assert.deepEqual(store.getPool('event', 'shared').entries.map((e) => e.value), ['event-value']);
  assert.notEqual(promptEntry.id, eventEntry.id);

  const promptData = await readPools('prompt', root);
  const eventData = await readPools('event', root);
  assert.deepEqual(promptData.pools.map((pool) => pool.name), ['shared']);
  assert.deepEqual(eventData.pools.map((pool) => pool.name), ['shared']);
  assert.deepEqual(promptData.pools[0].entries.map((entry) => entry.value), ['prompt-value']);
  assert.deepEqual(eventData.pools[0].entries.map((entry) => entry.value), ['event-value']);

  await store.deletePool('prompt', 'shared');
  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual(store.getPool('event', 'shared').entries.map((e) => e.value), ['event-value']);
  assert.deepEqual((await readPools('event', root)).pools[0].entries[0].value, 'event-value');
  assert.deepEqual((await readPools('prompt', root)).pools, []);
});

test('B07 未 open 时读接口可用: 空池集、revision 0、不会自动创建文件', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  assert.deepEqual(store.listPools('prompt'), []);
  assert.equal(store.getPool('event', 'x'), undefined);
  assert.deepEqual(store.draw('event', 'x'), []);
  assert.equal(store.getRevision('prompt'), 0);
  assert.equal(await exists(poolsDir(root)), false);
});

test('B07 未 open 时写接口 reject storage-error（避免覆盖磁盘旧池）', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });

  const calls = [
    () => store.createPool('prompt', 'p'),
    () => store.deletePool('prompt', 'p'),
    () => store.upsertEntry('prompt', 'p', { value: 'x', weight: 1 }),
    () => store.updateEntry('prompt', 'p', 'e1', { weight: 2 }),
    () => store.deleteEntry('prompt', 'p', 'e1'),
  ];
  for (const call of calls) {
    await assert.rejects(call(), (error) => isStoreError(error, 'storage-error'));
  }
  assert.equal(await exists(poolsDir(root)), false, '失败的写不能创建任何池文件');

  await store.open();
  assert.deepEqual(store.listPools('prompt'), []);
});

test('B07 加载: 两个文件缺失与只有 events 存在时，互不影响', async (t) => {
  const root = await makeRoot(t);
  await mkdir(poolsDir(root), { recursive: true, mode: 0o700 });
  await writeFile(
    eventPoolsFile(root),
    `${JSON.stringify({
      formatVersion: 1,
      updatedAt: 1,
      pools: [{ name: 'onlyEvent', entries: [{ id: 'e1', value: 'a.b', weight: 1 }] }],
    })}\n`,
  );
  const store = makeStore(t, { root, clock: makeClock(FIXED_NOW) });
  await store.open();
  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual(store.listPools('event'), ['onlyEvent']);
  assert.equal(await exists(promptPoolsFile(root)), false, 'open 不创建缺失文件');
  assert.deepEqual(await listNames(poolsDir(root)), ['events.json']);
  assert.equal(await readFile(eventPoolsFile(root), 'utf8'), await readPoolsText('event', root));
});

test('B07 构造参数: root/clock/random 非法 → invalid-input（同步抛）', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const cases = [
    { label: 'options 非对象', options: null },
    { label: 'root 缺失', options: { clock } },
    { label: 'root 非字符串', options: { root: 42, clock } },
    { label: 'clock 缺失', options: { root } },
    { label: 'clock.now 非函数', options: { root, clock: {} } },
    { label: 'random 非函数', options: { root, clock, random: 'x' } },
    { label: 'logger 非对象', options: { root, clock, logger: 7 } },
  ];
  for (const item of cases) {
    assert.throws(
      () => createPoolStore(item.options),
      (error) => isStoreError(error, 'invalid-input'),
      item.label,
    );
  }
});

test('B07 默认 random: 不注入 random 时仍可抽取', async (t) => {
  const root = await makeRoot(t);
  const store = makeStore(t, { root, clock: makeClock() });
  await store.open();
  await store.createPool('prompt', 'p');
  await store.upsertEntry('prompt', 'p', { value: 'only', weight: 1 });
  assert.deepEqual(store.draw('prompt', 'p').map((entry) => entry.value), ['only']);
});
