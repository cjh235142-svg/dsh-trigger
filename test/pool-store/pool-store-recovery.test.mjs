import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';

import { StoreError } from '../../src/core/errors.js';
import { eventPoolsFile, poolsDir, promptPoolsFile } from '../../src/core/paths.js';
import {
  exists,
  listNames,
  makeClock,
  makeLogger,
  makeRoot,
  makeStore,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

const FIXED_NOW = 1_763_730_000_000;

/**
 * 在 pools/ 下写入原始文本（测试损坏输入）。
 *
 * @param {string} root
 * @param {'prompt' | 'event'} kind
 * @param {string} content
 */
async function writeRaw(root, kind, content) {
  await mkdir(poolsDir(root), { recursive: true, mode: 0o700 });
  await writeFile(kind === 'prompt' ? promptPoolsFile(root) : eventPoolsFile(root), content);
}

const corruptCases = [
  { name: 'JSON 坏', content: '{ not json' },
  { name: '顶层数组', content: '[]' },
  { name: '顶层标量', content: '"hello"' },
  { name: '顶层 null', content: 'null' },
  { name: '缺少 formatVersion', content: JSON.stringify({ pools: [] }) },
  { name: 'pools 不是数组', content: JSON.stringify({ formatVersion: 1, pools: {} }) },
  { name: 'pools 缺失', content: JSON.stringify({ formatVersion: 1, updatedAt: 1 }) },
  { name: '池不是对象', content: JSON.stringify({ formatVersion: 1, pools: [null] }) },
  { name: '池缺 name', content: JSON.stringify({ formatVersion: 1, pools: [{ entries: [] }] }) },
  {
    name: '池名带空格',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: 'bad name', entries: [] }] }),
  },
  {
    name: '池名首字符为数字',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: '1abc', entries: [] }] }),
  },
  {
    name: '池名空串',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: '', entries: [] }] }),
  },
  {
    name: '池名点结尾',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: 'a.', entries: [] }] }),
  },
  {
    name: '池名重复',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [
        { name: 'dup', entries: [] },
        { name: 'dup', entries: [] },
      ],
    }),
  },
  {
    name: 'entries 不是数组',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: 'p', entries: {} }] }),
  },
  {
    name: 'entries 缺失',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: 'p' }] }),
  },
  {
    name: '条目不是对象',
    content: JSON.stringify({ formatVersion: 1, pools: [{ name: 'p', entries: [null] }] }),
  },
  {
    name: '条目缺 id',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ value: 'x', weight: 1 }] }],
    }),
  },
  {
    name: '条目 id 空串',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: '', value: 'x', weight: 1 }] }],
    }),
  },
  {
    name: '条目 id 非字符串',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 1, value: 'x', weight: 1 }] }],
    }),
  },
  {
    name: '同一池条目 id 重复',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [
        {
          name: 'p',
          entries: [
            { id: 'e', value: 'a', weight: 1 },
            { id: 'e', value: 'b', weight: 1 },
          ],
        },
      ],
    }),
  },
  {
    name: '跨池条目 id 重复',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [
        { name: 'p1', entries: [{ id: 'e', value: 'a', weight: 1 }] },
        { name: 'p2', entries: [{ id: 'e', value: 'b', weight: 1 }] },
      ],
    }),
  },
  {
    name: '条目 value 非字符串',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 1, weight: 1 }] }],
    }),
  },
  {
    name: '条目缺 value',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', weight: 1 }] }],
    }),
  },
  {
    name: '条目 weight 负数',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 'x', weight: -1 }] }],
    }),
  },
  {
    name: '条目 weight 字符串',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 'x', weight: '1' }] }],
    }),
  },
  {
    name: '条目 weight 非数字',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 'x', weight: null }] }],
    }),
  },
  {
    name: '条目 weight Infinity',
    content:
      '{"formatVersion":1,"pools":[{"name":"p","entries":[{"id":"e","value":"x","weight":1e999}]}]}',
  },
  {
    name: '条目缺 weight',
    content: JSON.stringify({
      formatVersion: 1,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 'x' }] }],
    }),
  },
];

test('B07 损坏隔离: JSON/形状/池名/条目/权重非法 → 改名隔离 + 空池集 + logger.error', async (t) => {
  for (const item of corruptCases) {
    await t.test(item.name, async (t) => {
      const root = await makeRoot(t);
      const clock = makeClock(FIXED_NOW);
      await writeRaw(root, 'prompt', item.content);
      const { logger, errors } = makeLogger();
      const store = makeStore(t, { root, clock, logger });

      await store.open();
      assert.deepEqual(store.listPools('prompt'), [], '损坏后空池集');
      assert.equal(store.getRevision('prompt'), 0);
      assert.equal(errors().length >= 1, true, '应记录 logger.error');

      const corruptName = `prompts.json.corrupt-${clock.now()}`;
      assert.deepEqual(await listNames(poolsDir(root)), [corruptName], '原文件改名隔离');
      assert.equal(await exists(promptPoolsFile(root)), false);
      assert.equal(
        await readFile(`${poolsDir(root)}/${corruptName}`, 'utf8'),
        item.content,
        '隔离文件保留原始内容',
      );
    });
  }
});

test('B07 损坏隔离: 重名时追加序号，旧隔离文件保留', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  await writeRaw(root, 'prompt', '{ broken');
  const older = `${promptPoolsFile(root)}.corrupt-${clock.now()}`;
  await writeFile(older, 'older corrupt file');

  const { logger, errors } = makeLogger();
  const store = makeStore(t, { root, clock, logger });
  await store.open();

  assert.deepEqual(store.listPools('prompt'), []);
  assert.equal(errors().length >= 1, true);
  assert.equal(await readFile(older, 'utf8'), 'older corrupt file');
  assert.equal(
    await readFile(`${promptPoolsFile(root)}.corrupt-${clock.now()}-1`, 'utf8'),
    '{ broken',
  );
  assert.deepEqual(await listNames(poolsDir(root)), [
    `prompts.json.corrupt-${clock.now()}`,
    `prompts.json.corrupt-${clock.now()}-1`,
  ]);
});

test('B07 formatVersion: 非 1 抛 format-version、不改文件、不隔离；修复后可重试', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const futurePrompt = `${JSON.stringify(
    {
      formatVersion: 2,
      updatedAt: 123,
      pools: [{ name: 'p', entries: [{ id: 'e', value: 'x', weight: 1 }] }],
    },
    null,
    2,
  )}\n`;
  const eventContent = `${JSON.stringify({
    formatVersion: 1,
    updatedAt: 9,
    pools: [{ name: 'ev', entries: [{ id: 'ee', value: 'a.b', weight: 1 }] }],
  })}\n`;
  await writeRaw(root, 'prompt', futurePrompt);
  await writeRaw(root, 'event', eventContent);

  const { logger, errors } = makeLogger();
  const store = makeStore(t, { root, clock, logger });

  await assert.rejects(store.open(), (error) => isStoreError(error, 'format-version'));
  assert.equal(await readFile(promptPoolsFile(root), 'utf8'), futurePrompt, '不改文件');
  assert.equal(await readFile(eventPoolsFile(root), 'utf8'), eventContent, '不碰另一个文件');
  assert.deepEqual(
    await listNames(poolsDir(root)),
    ['events.json', 'prompts.json'],
    '不隔离、不额外建文件',
  );
  assert.equal(errors().length, 0, '版本不匹配不是损坏，不记 error');
  assert.deepEqual(store.listPools('prompt'), [], '失败的 open 不提交部分加载');

  await writeFile(promptPoolsFile(root), `${JSON.stringify({ formatVersion: 1, pools: [] })}\n`);
  await store.open();
  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual(store.listPools('event'), ['ev'], '修复后重新加载两个文件');
  assert.equal(store.getRevision('event'), 0);
});

test('B07 formatVersion: 字符串 "1" 按版本不匹配拒绝，不隔离', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  await writeRaw(root, 'prompt', JSON.stringify({ formatVersion: '1', pools: [] }));
  const { logger } = makeLogger();
  const store = makeStore(t, { root, clock, logger });
  await assert.rejects(store.open(), (error) => isStoreError(error, 'format-version'));
  assert.equal(await exists(promptPoolsFile(root)), true, '版本不匹配不隔离');
});

test('B07 损坏隔离: 一个文件损坏不影响另一个文件正常加载', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  await writeRaw(root, 'prompt', '{ broken');
  const eventContent = `${JSON.stringify({
    formatVersion: 1,
    updatedAt: 1,
    pools: [{ name: 'ev', entries: [{ id: 'e1', value: 'keep', weight: 2 }] }],
  })}\n`;
  await writeRaw(root, 'event', eventContent);
  const { logger, errors } = makeLogger();
  const store = makeStore(t, { root, clock, logger });
  await store.open();

  assert.deepEqual(store.listPools('prompt'), []);
  assert.deepEqual(store.listPools('event'), ['ev']);
  assert.equal(store.getPool('event', 'ev').weightSum, 2);
  assert.equal(errors().length >= 1, true);
  assert.deepEqual(await listNames(poolsDir(root)), [
    `prompts.json.corrupt-${clock.now()}`,
    'events.json',
  ].sort());
  assert.equal(await readFile(eventPoolsFile(root), 'utf8'), eventContent, '事件文件不动');
});

test('B07 损坏隔离: rename 失败 → storage-error（保留 cause），原文件不动', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const content = '{ still broken';
  await writeRaw(root, 'prompt', content);
  const { logger } = makeLogger();
  const store = makeStore(t, { root, clock, logger });

  await chmod(poolsDir(root), 0o500);
  try {
    await assert.rejects(store.open(), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause, 'storage-error 应保留底层 cause');
      return true;
    });
    assert.equal(await readFile(promptPoolsFile(root), 'utf8'), content);
    assert.deepEqual(await listNames(poolsDir(root)), ['prompts.json']);
  } finally {
    await chmod(poolsDir(root), 0o700);
  }
});

test('B07 加载: 文件不可读 → storage-error、不隔离；修复后重新 open 成功', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下文件权限不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const content = `${JSON.stringify({
    formatVersion: 1,
    updatedAt: 1,
    pools: [{ name: 'p', entries: [{ id: 'e', value: 'x', weight: 1 }] }],
  })}\n`;
  await writeRaw(root, 'prompt', content);
  const { logger } = makeLogger();
  const store = makeStore(t, { root, clock, logger });
  await chmod(promptPoolsFile(root), 0o000);
  try {
    await assert.rejects(store.open(), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause);
      return true;
    });
    assert.deepEqual(await listNames(poolsDir(root)), ['prompts.json'], 'I/O 失败不隔离');
  } finally {
    await chmod(promptPoolsFile(root), 0o600);
  }

  await store.open();
  assert.deepEqual(store.listPools('prompt'), ['p']);
  assert.deepEqual(store.draw('prompt', 'p').map((entry) => entry.value), ['x']);
});
