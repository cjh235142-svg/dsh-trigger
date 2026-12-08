import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createConfigStore } from '../../src/config-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { configFile, scopeDir } from '../../src/core/paths.js';
import {
  exists,
  listNames,
  makeClock,
  makeLogger,
  makeRoot,
  readConfig,
  readConfigText,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

const FIXED_NOW = 1_763_730_000_000;

test('B04 损坏隔离: JSON 坏 / 形状非法 / taskId 重复 → 改名隔离、空 scope、logger.error', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const cases = [
    { name: 'bad-json', content: '{ not json' },
    { name: 'top-level-array', content: '[]' },
    { name: 'top-level-scalar', content: '"hello"' },
    { name: 'missing-format-version', content: JSON.stringify({ tasks: [] }) },
    {
      name: 'tasks-not-array',
      content: JSON.stringify({ formatVersion: 1, updatedAt: 1, tasks: {} }),
    },
    {
      name: 'element-not-object',
      content: JSON.stringify({ formatVersion: 1, updatedAt: 1, tasks: [null] }),
    },
    {
      name: 'missing-task-id',
      content: JSON.stringify({ formatVersion: 1, updatedAt: 1, tasks: [{ name: 'x' }] }),
    },
    {
      name: 'empty-task-id',
      content: JSON.stringify({ formatVersion: 1, updatedAt: 1, tasks: [{ taskId: '' }] }),
    },
    {
      name: 'duplicate-task-id',
      content: JSON.stringify({
        formatVersion: 1,
        updatedAt: 1,
        tasks: [{ taskId: 'dup' }, { taskId: 'dup' }],
      }),
    },
  ];

  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const sessionId = `corrupt-${item.name}`;
      const dir = scopeDir(root, sessionId);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(configFile(root, sessionId), item.content);

      const { logger, errors } = makeLogger();
      const store = createConfigStore({ root, clock, logger });
      t.after(() => store.close());

      const scope = await store.openScope(sessionId);
      assert.equal(scope.size, 0);
      assert.deepEqual(scope.listTasks(), []);
      assert.equal(errors().length >= 1, true, '应记录 logger.error');

      const corruptName = `tasks.json.corrupt-${clock.now()}`;
      assert.deepEqual(await listNames(dir), [corruptName], '原文件改名隔离');
      assert.equal(await exists(configFile(root, sessionId)), false);
      assert.equal(await readFile(path.join(dir, corruptName), 'utf8'), item.content);
    });
  }
});

test('B04 损坏隔离: 隔离文件名重名时追加序号，旧隔离文件保留', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const sessionId = 'corrupt-collision';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const garbage = '{ broken';
  await writeFile(configFile(root, sessionId), garbage);
  const firstCorrupt = path.join(dir, `tasks.json.corrupt-${clock.now()}`);
  await writeFile(firstCorrupt, 'older corrupt file');

  const { logger, errors } = makeLogger();
  const store = createConfigStore({ root, clock, logger });
  t.after(() => store.close());

  const scope = await store.openScope(sessionId);
  assert.equal(scope.size, 0);
  assert.equal(errors().length >= 1, true);
  assert.equal(await readFile(firstCorrupt, 'utf8'), 'older corrupt file');
  assert.equal(
    await readFile(path.join(dir, `tasks.json.corrupt-${clock.now()}-1`), 'utf8'),
    garbage,
  );
});

test('B04 损坏隔离: rename 失败 → storage-error（保留 cause），原文件不动', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const sessionId = 'corrupt-rename-fail';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const content = '{ still broken';
  await writeFile(configFile(root, sessionId), content);

  const { logger } = makeLogger();
  const store = createConfigStore({ root, clock, logger });
  t.after(() => store.close());

  await chmod(dir, 0o500);
  try {
    await assert.rejects(store.openScope(sessionId), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause, 'storage-error 应保留底层 cause');
      return true;
    });
    assert.equal(await readFile(configFile(root, sessionId), 'utf8'), content);
  } finally {
    await chmod(dir, 0o700);
  }
});

test('B04 formatVersion: 非 1 抛 format-version 且不改文件，修复后可重试', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const sessionId = 'future-format';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const original = `${JSON.stringify(
    {
      formatVersion: 2,
      updatedAt: 123,
      tasks: [{ taskId: 't1', from: 'future' }],
    },
    null,
    2,
  )}\n`;
  await writeFile(configFile(root, sessionId), original);

  const { logger, errors } = makeLogger();
  const store = createConfigStore({ root, clock, logger });
  t.after(() => store.close());

  await assert.rejects(store.openScope(sessionId), (error) =>
    isStoreError(error, 'format-version'),
  );
  assert.equal(await readFile(configFile(root, sessionId), 'utf8'), original);
  assert.deepEqual(await listNames(dir), ['tasks.json'], '不隔离、不额外建文件');
  assert.equal(errors().length, 0, '版本不匹配不是损坏，不记 error');

  // 并发 open 失败后从去重表移除，修复文件后可以重试成功。
  await writeFile(
    configFile(root, sessionId),
    `${JSON.stringify(
      { formatVersion: 1, updatedAt: 1, tasks: [{ taskId: 't1' }] },
      null,
      2,
    )}\n`,
  );
  const scope = await store.openScope(sessionId);
  assert.deepEqual(scope.listTasks(), [{ taskId: 't1' }]);
});

test('B04 写失败: reject storage-error、内存/磁盘停在旧版本、后续写恢复', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  t.after(() => store.close());

  const sessionId = 'write-failure';
  const scope = await store.openScope(sessionId);
  await scope.insertTask({ taskId: 't1', value: 1 });
  const beforeText = await readConfigText(root, sessionId);
  const beforeTask = scope.getTask('t1');
  const dir = scopeDir(root, sessionId);

  await chmod(dir, 0o500);
  try {
    await assert.rejects(scope.insertTask({ taskId: 't2' }), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause, '写入失败应保留底层 cause');
      return true;
    });
    await assert.rejects(scope.updateTask('t1', { taskId: 't1', value: 2 }), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(scope.deleteTask('t1'), (error) =>
      isStoreError(error, 'storage-error'),
    );

    assert.equal(scope.size, 1, '内存不前进');
    assert.equal(scope.getTask('t1'), beforeTask, '读到的仍是旧冻结快照');
    assert.deepEqual(scope.getTask('t1'), { taskId: 't1', value: 1 });
    assert.equal(await readConfigText(root, sessionId), beforeText, '磁盘不动');
  } finally {
    await chmod(dir, 0o700);
  }

  // 队列内的失败不阻塞后续写。
  await scope.insertTask({ taskId: 't2', value: 2 });
  assert.equal(scope.size, 2);
  const file = await readConfig(root, sessionId);
  assert.deepEqual(
    file.tasks.map((task) => task.taskId),
    ['t1', 't2'],
  );
});

test('B04 close: drain 队列、关闭后写 reject、读仍可用、重复 close 幂等', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });

  const scope = await store.openScope(null);
  const first = scope.insertTask({ taskId: 't1' });
  const second = scope.insertTask({ taskId: 't2' });
  const third = scope.insertTask({ taskId: 't3' });

  await store.close();
  await Promise.all([first, second, third]);

  assert.equal(scope.size, 3, '关闭后读仍可用');
  assert.deepEqual(
    scope.listTasks().map((task) => task.taskId),
    ['t1', 't2', 't3'],
  );
  assert.deepEqual(
    (await readConfig(root)).tasks.map((task) => task.taskId),
    ['t1', 't2', 't3'],
  );
  await scope.flush();

  await assert.rejects(scope.insertTask({ taskId: 't4' }), (error) =>
    isStoreError(error, 'storage-error'),
  );
  await assert.rejects(scope.updateTask('t1', { taskId: 't1', value: 2 }), (error) =>
    isStoreError(error, 'storage-error'),
  );
  await assert.rejects(scope.deleteTask('t1'), (error) =>
    isStoreError(error, 'storage-error'),
  );
  await assert.rejects(store.openScope('new-after-close'), (error) =>
    isStoreError(error, 'storage-error'),
  );
  await assert.rejects(store.deleteSession('whatever'), (error) =>
    isStoreError(error, 'storage-error'),
  );

  await store.close();
  assert.equal(await readConfig(root).then((file) => file.tasks.length), 3);
});

test('B04 close: 队列里有失败写时 close 仍能 drain 完成', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  const sessionId = 'close-with-failure';
  const scope = await store.openScope(sessionId);
  await scope.insertTask({ taskId: 't1' });

  const dir = scopeDir(root, sessionId);
  await chmod(dir, 0o500);
  try {
    const failing = scope.insertTask({ taskId: 't2' });
    const failure = assert.rejects(failing, (error) => isStoreError(error, 'storage-error'));
    await store.close();
    await failure;
  } finally {
    await chmod(dir, 0o700);
  }

  assert.equal(scope.size, 1);
  assert.deepEqual(
    (await readConfig(root, sessionId)).tasks.map((task) => task.taskId),
    ['t1'],
  );
});

test('B04 加载: 未知顶层字段写回时丢弃、任务内未知字段原样保留，open 不改写文件', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const sessionId = 'unknown-fields';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const original = `${JSON.stringify({
    formatVersion: 1,
    updatedAt: 42,
    unknownTopLevel: { keep: true },
    tasks: [{ taskId: 't1', custom: { nested: [1, 2, 3] }, enabled: true }],
  })}\n`;
  await writeFile(configFile(root, sessionId), original);

  const store = createConfigStore({ root, clock });
  t.after(() => store.close());
  const scope = await store.openScope(sessionId);

  assert.deepEqual(scope.getTask('t1'), {
    taskId: 't1',
    custom: { nested: [1, 2, 3] },
    enabled: true,
  });
  assert.ok(Object.isFrozen(scope.listTasks()), '加载的任务数组冻结');
  assert.ok(Object.isFrozen(scope.getTask('t1')), '加载的任务配置冻结');
  assert.ok(Object.isFrozen(scope.getTask('t1').custom.nested), '加载的嵌套结构冻结');
  assert.equal(await readFile(configFile(root, sessionId), 'utf8'), original, 'open 不写文件');

  await scope.insertTask({ taskId: 't2' });
  const file = await readConfig(root, sessionId);
  assert.deepEqual(Object.keys(file), ['formatVersion', 'updatedAt', 'tasks'], '未知顶层字段丢弃');
  assert.deepEqual(file.tasks[0], {
    taskId: 't1',
    custom: { nested: [1, 2, 3] },
    enabled: true,
  });
});

test('B04 错误路径: scope 目录/ sessions 目录不可用时 → storage-error 且保留 cause', async (t) => {
  const root = await makeRoot(t);
  const blocked = path.join(root, 'blocked-root');
  await writeFile(blocked, 'not a directory');

  const openStore = createConfigStore({ root: blocked, clock: makeClock() });
  t.after(() => openStore.close().catch(() => {}));
  await assert.rejects(openStore.openScope(null), (error) => {
    isStoreError(error, 'storage-error');
    assert.ok(error.cause);
    return true;
  });

  const listStore = createConfigStore({ root: blocked, clock: makeClock() });
  t.after(() => listStore.close().catch(() => {}));
  await assert.rejects(listStore.listSessionIds(), (error) => {
    isStoreError(error, 'storage-error');
    assert.ok(error.cause);
    return true;
  });
});

test('B04 错误路径: tasks.json 不可读 → storage-error，修复后可重新 open', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下文件权限不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const sessionId = 'unreadable-file';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const content = `${JSON.stringify({ formatVersion: 1, updatedAt: 1, tasks: [{ taskId: 't1' }] })}\n`;
  const file = configFile(root, sessionId);
  await writeFile(file, content);
  await chmod(file, 0o000);

  const store = createConfigStore({ root, clock });
  t.after(() => store.close());

  try {
    await assert.rejects(store.openScope(sessionId), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause);
      return true;
    });
    assert.deepEqual(await listNames(dir), ['tasks.json'], 'I/O 失败不隔离文件');
  } finally {
    await chmod(file, 0o600);
  }

  const scope = await store.openScope(sessionId);
  assert.deepEqual(scope.listTasks(), [{ taskId: 't1' }]);
});

test('B04 加载: updatedAt 缺失/非法按 0 处理，不隔离', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(1_763_730_000_000);
  const sessionId = 'no-updated-at';
  const dir = scopeDir(root, sessionId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(
    configFile(root, sessionId),
    `${JSON.stringify({ formatVersion: 1, tasks: [{ taskId: 't1' }] })}\n`,
  );

  const store = createConfigStore({ root, clock });
  t.after(() => store.close());
  const scope = await store.openScope(sessionId);
  assert.deepEqual(scope.listTasks(), [{ taskId: 't1' }]);
  assert.deepEqual(await listNames(dir), ['tasks.json'], '不隔离');

  await scope.insertTask({ taskId: 't2' });
  const parsed = JSON.parse(await readConfigText(root, sessionId));
  assert.equal(parsed.updatedAt, clock.now(), '写回时用当前时钟更新 updatedAt');
});

test('B04 写失败: 旧 listTasks() 快照引用保持不变', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const sessionId = 'snapshot-stable';
  const scope = await store.openScope(sessionId);
  await scope.insertTask({ taskId: 't1' });

  const beforeList = scope.listTasks();
  const beforeTask = beforeList[0];
  const dir = scopeDir(root, sessionId);

  await chmod(dir, 0o500);
  try {
    await assert.rejects(scope.insertTask({ taskId: 't2' }), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(scope.updateTask('t1', { taskId: 't1', x: 1 }), (error) =>
      isStoreError(error, 'storage-error'),
    );
    await assert.rejects(scope.deleteTask('t1'), (error) =>
      isStoreError(error, 'storage-error'),
    );
  } finally {
    await chmod(dir, 0o700);
  }

  assert.equal(scope.listTasks(), beforeList, '失败后仍是同一个快照数组');
  assert.equal(beforeList.length, 1);
  assert.equal(beforeList[0], beforeTask, '旧元素引用不变');
  assert.equal(scope.getTask('t1'), beforeTask);
  assert.equal(scope.size, 1);
});
