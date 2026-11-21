import test from 'node:test';
import assert from 'node:assert/strict';

import { createTaskStorage } from '../../src/task-model/index.js';
import { TaskList } from '../../src/task-model/task-list.js';
import { nextTaskVersion } from '../../src/task-model/task.js';
import { StoreError } from '../../src/core/errors.js';
import { makeConfig, makeConfigStore, makeLogger, makeState, makeStateStore } from './helpers.mjs';

/**
 * @param {unknown} error
 * @param {string} code
 */
function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

/**
 * @param {import('node:test').TestContext} t
 * @param {{ seeds?: Map<string | null, object[]>, states?: Map<string | null, Map<string, object>> }} [options]
 */
function makeStorage(t, options = {}) {
  const log = makeLogger();
  const stateStore = makeStateStore({ states: options.states });
  const storage = createTaskStorage({
    configStore: makeConfigStore({ seeds: options.seeds }),
    stateStore,
    logger: log.logger,
  });
  t.after(() => storage.close());
  return { storage, stateStore, log };
}

test('B09 task: insertTask 生成不可变 Task（version=1、默认 available/compiled）', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  const task = storage.insertTask(null, makeConfig({ taskId: 't1' }));

  assert.equal(task.taskId, 't1');
  assert.equal(task.sessionId, null);
  assert.equal(task.version, 1, '新建任务 version=1');
  assert.equal(task.available, true);
  assert.deepEqual(task.compiled, {});
  assert.equal(Object.isFrozen(task), true);
  assert.equal(Object.isFrozen(task.config), true);
  assert.equal(Object.isFrozen(task.compiled), true);
  assert.equal(task.config.available, true);
  assert.equal(task.config.filterConfig, null);

  assert.equal(storage.getTask(null, 't1'), task);
  assert.equal(storage.getTaskById('t1'), task);
  assert.equal(storage.getList(null).size, 1);
});

test('B09 task: 会话任务带 sessionId，state getter 实时读 B05', async (t) => {
  const states = new Map([['s1', new Map([['t1', makeState({ executedTotal: 3 })]])]]);
  const { storage, stateStore } = makeStorage(t, { states });
  await storage.openScope('s1');
  const task = storage.insertTask('s1', makeConfig({ taskId: 't1' }));

  assert.equal(task.sessionId, 's1');
  assert.deepEqual(task.state, makeState({ executedTotal: 3 }));
  assert.equal(Object.isFrozen(task.state), true);

  const scope = await stateStore.openScope('s1');
  await scope.setState('t1', makeState({ executedTotal: 9, executedToday: 1 }));
  assert.equal(task.state.executedTotal, 9, 'state 是 getter，不复制');
  assert.equal(task.state.executedToday, 1);
});

test('B09 task: 无状态记录时 state 为 undefined', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  const task = storage.insertTask(null, makeConfig({ taskId: 't1' }));
  assert.equal(task.state, undefined);
});

test('B09 task: insertTask duplicate taskId → invalid-input（同 scope 与跨 scope）', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  await storage.openScope('s1');
  storage.insertTask(null, makeConfig({ taskId: 'dup' }));

  assert.throws(
    () => storage.insertTask(null, makeConfig({ taskId: 'dup' })),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => storage.insertTask('s1', makeConfig({ taskId: 'dup' })),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.equal(storage.getList('s1').size, 0);
});

test('B09 task: insertTask 到未加载 scope → not-found', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  assert.throws(
    () => storage.insertTask('not-opened', makeConfig({ taskId: 't1' })),
    (error) => isStoreError(error, 'not-found'),
  );
});

test('B09 task: insertTask 非法配置/非法 compiled → invalid-input', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);

  assert.throws(
    () => storage.insertTask(null, { taskId: 'bad' }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => storage.insertTask(null, makeConfig({ taskId: 'bad2' }), 'compiled'),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.equal(storage.getList(null).size, 0);
});

test('B09 task: updateTask version+1，旧 Task 对象与旧 config 不变', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  const oldTask = storage.insertTask(null, makeConfig({ taskId: 't1', name: '旧' }));

  const newTask = storage.updateTask(null, 't1', makeConfig({ taskId: 't1', name: '新' }));

  assert.equal(newTask.version, 2);
  assert.equal(oldTask.version, 1);
  assert.equal(oldTask.config.name, '旧', '旧闭包仍读到旧配置');
  assert.equal(newTask.config.name, '新');
  assert.notEqual(oldTask, newTask);
  assert.notEqual(oldTask.config, newTask.config);
  assert.equal(storage.getTask(null, 't1'), newTask);
  assert.equal(storage.getTaskById('t1'), newTask);
  assert.deepEqual(
    [...storage.getTaskIterator(null)].map((task) => task.taskId),
    ['t1'],
  );
});

test('B09 task: updateTask 不存在 → not-found；config.taskId 不匹配 → invalid-input', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);

  assert.throws(
    () => storage.updateTask(null, 'missing', makeConfig({ taskId: 'missing' })),
    (error) => isStoreError(error, 'not-found'),
  );

  storage.insertTask(null, makeConfig({ taskId: 't1' }));
  assert.throws(
    () => storage.updateTask(null, 't1', makeConfig({ taskId: 'other' })),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.equal(storage.getTask(null, 't1').version, 1, '失败 update 不改内存');
});

test('B09 task: updateTask 到未加载 scope → not-found', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  assert.throws(
    () => storage.updateTask('s9', 't1', makeConfig({ taskId: 't1' })),
    (error) => isStoreError(error, 'not-found'),
  );
});

test('B09 task: deleteTask 移除目录/索引/迭代器；不存在 → not-found', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  storage.insertTask(null, makeConfig({ taskId: 't1' }));
  storage.insertTask(null, makeConfig({ taskId: 't2' }));

  storage.deleteTask(null, 't1');
  assert.equal(storage.getTask(null, 't1'), undefined);
  assert.equal(storage.getTaskById('t1'), undefined);
  assert.deepEqual(
    [...storage.getTaskIterator(null)].map((task) => task.taskId),
    ['t2'],
  );
  assert.throws(
    () => storage.deleteTask(null, 't1'),
    (error) => isStoreError(error, 'not-found'),
  );
});

test('B09 task: deleteTask 到未加载 scope → not-found', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  assert.throws(
    () => storage.deleteTask('s9', 't1'),
    (error) => isStoreError(error, 'not-found'),
  );
});

test('B09 task: COW —— 变更前拿到的迭代器内容不变', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  storage.insertTask(null, makeConfig({ taskId: 't1' }));

  const beforeInsert = storage.getTaskIterator(null);
  storage.insertTask(null, makeConfig({ taskId: 't2' }));
  assert.deepEqual(
    [...beforeInsert].map((task) => task.taskId),
    ['t1'],
    '旧迭代器看不到新任务',
  );
  assert.deepEqual(
    [...storage.getTaskIterator(null)].map((task) => task.taskId).sort(),
    ['t1', 't2'],
  );

  const beforeUpdate = storage.getTaskIterator(null);
  storage.updateTask(null, 't1', makeConfig({ taskId: 't1', name: '更新' }));
  const oldSnapshot = [...beforeUpdate];
  assert.equal(oldSnapshot.find((task) => task.taskId === 't1').config.name, undefined);
  assert.equal(storage.getTaskById('t1').config.name, '更新');

  const beforeDelete = storage.getTaskIterator(null);
  storage.deleteTask(null, 't2');
  assert.deepEqual(
    [...beforeDelete].map((task) => task.taskId).sort(),
    ['t1', 't2'],
    '旧迭代器仍看到删除前集合',
  );
  assert.deepEqual(
    [...storage.getTaskIterator(null)].map((task) => task.taskId),
    ['t1'],
  );
});

test('B09 task: available=false 的任务 available 为 false，但可查询/修改', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  const task = storage.insertTask(null, makeConfig({ taskId: 't1', available: false }));
  assert.equal(task.available, false);
  assert.equal(task.config.available, false);
  assert.equal(storage.getTask(null, 't1'), task);
  assert.equal(storage.updateTask(null, 't1', makeConfig({ taskId: 't1' })).available, true);
});

test('B09 task: version 回绕 —— 2^32-1 之后回到 1', async (t) => {
  assert.equal(nextTaskVersion(0), 1);
  assert.equal(nextTaskVersion(1), 2);
  assert.equal(nextTaskVersion(0xfffffffe), 0xffffffff);
  assert.equal(nextTaskVersion(0xffffffff), 1);
  for (const bad of [-1, 1.5, NaN, Infinity, 0x100000000, '1']) {
    assert.throws(() => nextTaskVersion(bad), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }

  // 直接构造一个加载后 version=2^32-1 的 TaskList，走真实 updateTask 路径。
  const list = new TaskList({
    sessionId: null,
    stateScope: { getState: () => undefined },
    entries: [{ config: makeConfig({ taskId: 'wrap' }), compiled: {}, version: 0xffffffff }],
  });
  assert.equal(list.getTask('wrap').version, 0xffffffff);
  const updated = list.updateTask('wrap', makeConfig({ taskId: 'wrap' }), {});
  assert.equal(updated.version, 1, '回绕跳过 0');
  assert.equal(list.getTask('wrap'), updated);
});

test('B09 task: getTask/getTaskById 参数非法 → invalid-input', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  for (const taskId of ['', 42, null, undefined]) {
    assert.throws(() => storage.getTask(null, taskId), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => storage.getTaskById(taskId), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 task: updateTask 省略 compiled 时保留旧编译结果', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  const compiled = Object.freeze({ filter: 'filter-ast', action: 'action-ast' });
  const created = storage.insertTask(null, makeConfig({ taskId: 't1' }), compiled);
  assert.deepEqual(created.compiled, compiled);

  const updated = storage.updateTask(
    null,
    't1',
    makeConfig({ taskId: 't1', triggerType: 'event' }),
  );
  assert.deepEqual(updated.compiled, compiled, '省略 compiled 不应把编译结果清空');
  assert.equal(updated.version, 2);
});
