import test from 'node:test';
import { assertMode } from '../helpers/platform.mjs';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';

import { createConfigStore } from '../../src/config-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { configFile, scopeDir } from '../../src/core/paths.js';
import {
  exists,
  makeClock,
  makeLogger,
  makeRoot,
  readConfig,
  readConfigText,
} from './helpers.mjs';

/** @param {unknown} error */
function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

test('B04 scope: 首次 open 自动建目录、空快照、size=0、只读属性', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  t.after(() => store.close());

  const scope = await store.openScope(null);
  assert.equal(scope.sessionId, null);
  assert.equal(scope.size, 0);
  assert.deepEqual(scope.listTasks(), []);
  assert.equal(scope.getTask('missing'), undefined);
  assert.equal(scope.listTasks(), scope.listTasks(), '同一快照的数组应稳定');

  const globalDir = scopeDir(root, null);
  assert.equal((await stat(globalDir)).isDirectory(), true);
  assertMode((await stat(globalDir)).mode, 0o700, 'scope 目录应为 0700');
  assert.equal(await exists(configFile(root, null)), false, 'open 只建目录，不写空文件');

  assert.throws(() => {
    scope.sessionId = 'other';
  }, TypeError);
  assert.throws(() => {
    scope.size = 9;
  }, TypeError);

  const sessionScope = await store.openScope('session-a');
  assert.equal(sessionScope.sessionId, 'session-a');
  assert.equal((await stat(scopeDir(root, 'session-a'))).isDirectory(), true);
});

test('B04 scope: insert 立即可读、文件格式正确、重启能读回', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  const config = { taskId: 't1', name: 'daily', nested: { level: 1 }, tags: ['a'] };

  clock.advance(500);
  const scope = await store.openScope(null);
  await scope.insertTask(config);

  assert.equal(scope.size, 1);
  assert.deepEqual(scope.getTask('t1'), config);
  assert.equal(scope.listTasks()[0], scope.getTask('t1'), 'listTasks 与 getTask 是同一冻结对象');

  const text = await readConfigText(root);
  assert.ok(text.endsWith('\n'), '文件以换行结尾');
  assert.match(text, /^\{\n {2}"formatVersion": 1,/);
  assert.match(text, /\n {2}"tasks": \[\n/);
  const file = JSON.parse(text);
  assert.deepEqual(file, {
    formatVersion: 1,
    updatedAt: clock.value,
    tasks: [config],
  });
  assertMode((await stat(configFile(root, null))).mode, 0o600, '配置文件应为 0600');

  await store.close();

  const reopened = createConfigStore({ root, clock });
  t.after(() => reopened.close());
  const scope2 = await reopened.openScope(null);
  assert.equal(scope2.size, 1);
  assert.deepEqual(scope2.getTask('t1'), config);
  assert.deepEqual(scope2.listTasks(), [config]);
});

test('B04 scope: 重复 taskId 与非法 config → invalid-input，且不影响队列', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.insertTask({ taskId: 't1' });
  await assert.rejects(scope.insertTask({ taskId: 't1' }), (error) =>
    isStoreError(error, 'invalid-input'),
  );

  class DirtyConfig {
    constructor() {
      this.taskId = 'dirty';
    }
  }

  const invalidConfigs = [
    null,
    undefined,
    't',
    42,
    [],
    {},
    { taskId: '' },
    { taskId: 42 },
    new DirtyConfig(),
  ];
  const circular = { taskId: 'circular' };
  circular.self = circular;
  invalidConfigs.push(circular, { taskId: 'bigint', n: 1n });

  for (const config of invalidConfigs) {
    await assert.rejects(scope.insertTask(config), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }

  assert.equal(scope.size, 1);
  assert.deepEqual(
    (await readConfig(root)).tasks.map((task) => task.taskId),
    ['t1'],
  );

  // 队列里的失败不能阻塞后续写。
  await scope.insertTask({ taskId: 't2' });
  assert.deepEqual(
    scope.listTasks().map((task) => task.taskId),
    ['t1', 't2'],
  );
});

test('B04 scope: update 保序、not-found、改 taskId → invalid-input', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.insertTask({ taskId: 'a', value: 1 });
  await scope.insertTask({ taskId: 'b', value: 1 });
  await scope.insertTask({ taskId: 'c', value: 1 });

  clock.advance(10);
  await scope.updateTask('b', { taskId: 'b', value: 2, extra: true });

  assert.deepEqual(
    scope.listTasks().map((task) => task.taskId),
    ['a', 'b', 'c'],
    'update 保持原位置',
  );
  assert.deepEqual(scope.getTask('b'), { taskId: 'b', value: 2, extra: true });
  const file = await readConfig(root);
  assert.equal(file.updatedAt, clock.value);
  assert.deepEqual(
    file.tasks.map((task) => task.taskId),
    ['a', 'b', 'c'],
  );

  await assert.rejects(scope.updateTask('missing', { taskId: 'missing' }), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(scope.updateTask('a', { taskId: 'b' }), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(scope.updateTask('a', { value: 2 }), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(scope.updateTask('', { taskId: '' }), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(scope.updateTask(7, { taskId: 'a' }), (error) =>
    isStoreError(error, 'invalid-input'),
  );

  assert.equal(scope.size, 3);
  assert.deepEqual(scope.getTask('a'), { taskId: 'a', value: 1 }, '失败不改变内存');
  assert.deepEqual((await readConfig(root)).tasks[0], { taskId: 'a', value: 1 });
});

test('B04 scope: delete 移除并落盘，不存在 → not-found', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  for (const taskId of ['a', 'b', 'c']) {
    await scope.insertTask({ taskId });
  }

  await scope.deleteTask('b');
  assert.deepEqual(
    scope.listTasks().map((task) => task.taskId),
    ['a', 'c'],
  );
  assert.equal(scope.getTask('b'), undefined);
  assert.deepEqual(
    (await readConfig(root)).tasks.map((task) => task.taskId),
    ['a', 'c'],
  );

  await assert.rejects(scope.deleteTask('b'), (error) => isStoreError(error, 'not-found'));
  await assert.rejects(scope.deleteTask('missing'), (error) =>
    isStoreError(error, 'not-found'),
  );
  await assert.rejects(scope.deleteTask(''), (error) => isStoreError(error, 'invalid-input'));

  await scope.deleteTask('a');
  await scope.deleteTask('c');
  assert.equal(scope.size, 0);
  assert.deepEqual(scope.listTasks(), []);
  assert.deepEqual((await readConfig(root)).tasks, []);
});

test('B04 scope: 并发 insert 按调用顺序串行落盘，重复并发只成功一次', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await Promise.all(
    ['a', 'b', 'c'].map((taskId) => scope.insertTask({ taskId, at: taskId })),
  );
  assert.deepEqual(
    scope.listTasks().map((task) => task.taskId),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    (await readConfig(root)).tasks.map((task) => task.taskId),
    ['a', 'b', 'c'],
  );

  const outcomes = await Promise.allSettled([
    scope.insertTask({ taskId: 'd' }),
    scope.insertTask({ taskId: 'd' }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
  assert.equal(rejected.length, 1);
  assert.ok(isStoreError(rejected[0].reason, 'invalid-input'));
  assert.equal(scope.size, 4);
  assert.deepEqual(
    (await readConfig(root)).tasks.map((task) => task.taskId),
    ['a', 'b', 'c', 'd'],
  );
});

test('B04 scope: COW 快照稳定、deepFreeze、外部对象变化不影响内存', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const input = { taskId: 't1', nested: { count: 1 }, tags: ['a'] };
  await scope.insertTask(input);

  const before = scope.listTasks();
  assert.ok(Object.isFrozen(before), '任务数组冻结');
  assert.ok(Object.isFrozen(before[0]), '任务配置冻结');
  assert.ok(Object.isFrozen(before[0].nested), '嵌套对象也冻结');
  assert.ok(Object.isFrozen(before[0].tags));
  assert.throws(() => {
    before[0].nested.count = 2;
  }, TypeError);
  assert.throws(() => {
    before[0].tags.push('b');
  }, TypeError);
  assert.throws(() => {
    before.push({ taskId: 'x' });
  }, TypeError);

  // 调用方原对象不应被冻结；之后改它也不影响快照。
  input.nested.count = 99;
  input.tags.push('mutated');
  assert.equal(scope.getTask('t1').nested.count, 1);
  assert.deepEqual(scope.getTask('t1').tags, ['a']);

  await scope.insertTask({ taskId: 't2' });
  assert.equal(before.length, 1, '旧数组不随后续写变化');
  assert.equal(before[0].taskId, 't1');
  assert.equal(scope.size, 2);
  assert.equal(scope.listTasks(), scope.listTasks());
  assert.notEqual(scope.listTasks(), before, '写后返回新快照数组');
});

test('B04 scope: 两个 scope 并行写互不阻塞、文件各自正确、并发 open 去重', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());

  const [a, b, global] = await Promise.all([
    store.openScope('s-a'),
    store.openScope('s-b'),
    store.openScope(null),
  ]);
  assert.notEqual(a, b);
  assert.equal(a.sessionId, 's-a');
  assert.equal(b.sessionId, 's-b');

  const [a2, a3] = await Promise.all([store.openScope('s-a'), store.openScope('s-a')]);
  assert.equal(a2, a, '并发 open 共享同一实例');
  assert.equal(a3, a);

  // 尚未打开过的 scope，两个同步发起的 open 也应共享同一个进行中的 Promise。
  const [fresh1, fresh2] = await Promise.all([
    store.openScope('concurrent-fresh'),
    store.openScope('concurrent-fresh'),
  ]);
  assert.equal(fresh1, fresh2);
  assert.equal(fresh1.sessionId, 'concurrent-fresh');

  await Promise.all([
    a.insertTask({ taskId: 'task-a' }),
    b.insertTask({ taskId: 'task-b' }),
    global.insertTask({ taskId: 'task-g' }),
  ]);

  assert.deepEqual(
    (await readConfig(root, 's-a')).tasks.map((task) => task.taskId),
    ['task-a'],
  );
  assert.deepEqual(
    (await readConfig(root, 's-b')).tasks.map((task) => task.taskId),
    ['task-b'],
  );
  assert.deepEqual(
    (await readConfig(root, null)).tasks.map((task) => task.taskId),
    ['task-g'],
  );
  assert.equal(a.size, 1);
  assert.equal(b.size, 1);
  assert.equal(global.size, 1);
});
