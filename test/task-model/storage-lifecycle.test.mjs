import test from 'node:test';
import assert from 'node:assert/strict';

import { createTaskStorage } from '../../src/task-model/index.js';
import { StoreError } from '../../src/core/errors.js';
import {
  makeConfig,
  makeConfigStore,
  makeLogger,
  makeState,
  makeStateStore,
} from './helpers.mjs';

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
 * @param {{ seeds?: Map<string | null, object[]>, states?: Map<string | null, Map<string, object>>, configFailQueue?: Map<string, Error[]>, stateFailQueue?: Map<string, Error[]> }} [options]
 */
function makeStorage(t, options = {}) {
  const log = makeLogger();
  const configStore = makeConfigStore({
    seeds: options.seeds,
    failQueue: options.configFailQueue,
  });
  const stateStore = makeStateStore({
    states: options.states,
    failQueue: options.stateFailQueue,
  });
  const storage = createTaskStorage({ configStore, stateStore, logger: log.logger });
  t.after(() => storage.close());
  return { storage, configStore, stateStore, log };
}

test('B09 lifecycle: 空配置 → 空 TaskList，size/迭代器/skipped 正确', async (t) => {
  const { storage, configStore } = makeStorage(t);
  const list = await storage.openScope(null);

  assert.equal(list.sessionId, null);
  assert.equal(list.size, 0);
  assert.deepEqual([...list.getTaskIterator()], []);
  assert.deepEqual(list.skipped, []);
  assert.equal(Object.isFrozen(list.skipped), true);
  assert.equal(storage.getList(null), list);
  assert.deepEqual(storage.listSessions(), []);
  assert.deepEqual(configStore.opens, [null]);
});

test('B09 lifecycle: 配置 3 条 → 3 个 Task（version=0）、查询与 byId 正确', async (t) => {
  const seeds = new Map([
    [
      null,
      [
        makeConfig({ taskId: 't1', triggerEvents: ['global/a'] }),
        makeConfig({ taskId: 't2', name: '二号' }),
        makeConfig({ taskId: 't3', available: false }),
      ],
    ],
  ]);
  const { storage } = makeStorage(t, { seeds });
  const list = await storage.openScope(null);

  assert.equal(list.size, 3);
  assert.deepEqual(
    [...list.getTaskIterator()].map((task) => task.taskId).sort(),
    ['t1', 't2', 't3'],
  );
  const task = storage.getTask(null, 't1');
  assert.equal(task.version, 0, '启动加载 version=0');
  assert.equal(task.sessionId, null);
  assert.equal(storage.getTaskById('t2').config.name, '二号');
  assert.equal(storage.getTaskById('t3').available, false);
  assert.equal(storage.getTask(null, 'missing'), undefined);
  assert.equal(storage.getTaskById('missing'), undefined);
});

test('B09 lifecycle: openScope 对每条配置跑 normalizeTaskConfig 与 prepare', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 't1' })]]]);
  const { storage } = makeStorage(t, { seeds });
  const seen = [];
  const list = await storage.openScope(null, (config) => {
    seen.push(config);
    return { compiledFor: config.taskId };
  });

  assert.equal(seen.length, 1);
  const config = seen[0];
  assert.equal(Object.isFrozen(config), true, 'prepare 收到规范化后的冻结配置');
  assert.equal(config.available, true);
  assert.equal(config.filterConfig, null);
  assert.deepEqual(config.triggerEvents, []);

  const task = list.getTask('t1');
  assert.deepEqual(task.compiled, { compiledFor: 't1' });
  assert.equal(Object.isFrozen(task.compiled), true);
});

test('B09 lifecycle: prepare 抛错 → 该任务进 skipped、logger.error，其他任务正常加载', async (t) => {
  const seeds = new Map([
    [
      null,
      [
        makeConfig({ taskId: 'ok' }),
        makeConfig({ taskId: 'boom' }),
        makeConfig({ taskId: 'also-ok' }),
      ],
    ],
  ]);
  const { storage, log } = makeStorage(t, { seeds });
  const list = await storage.openScope(null, (config) => {
    if (config.taskId === 'boom') {
      throw new Error('表达式编译失败');
    }
    return {};
  });

  assert.equal(list.size, 2);
  assert.equal(list.getTask('boom'), undefined);
  assert.equal(list.getTask('ok').version, 0);
  assert.equal(list.getTask('also-ok').version, 0);
  assert.equal(list.skipped.length, 1);
  assert.equal(list.skipped[0].taskId, 'boom');
  assert.match(list.skipped[0].reason, /表达式编译失败/);
  assert.equal(Object.isFrozen(list.skipped[0]), true);
  assert.equal(log.errors().length, 1);

  // 被跳过的任务不进入 byId。
  assert.equal(storage.getTaskById('boom'), undefined);
});

test('B09 lifecycle: 配置本身非法 → 同样跳过，不影响其他任务', async (t) => {
  const seeds = new Map([
    [
      null,
      [
        makeConfig({ taskId: 'good' }),
        { taskId: 'bad-envelope', triggerType: 'manual', triggerConfig: {} }, // 缺 triggerEvents
      ],
    ],
  ]);
  const { storage, log } = makeStorage(t, { seeds });
  const list = await storage.openScope(null);

  assert.equal(list.size, 1);
  assert.equal(list.getTask('good').taskId, 'good');
  assert.equal(list.skipped.length, 1);
  assert.equal(list.skipped[0].taskId, 'bad-envelope');
  assert.match(list.skipped[0].reason, /triggerEvents/);
  assert.equal(log.errors().length, 1);
});

test('B09 lifecycle: 同 scope 重复 taskId 只保留第一条，其余跳过', async (t) => {
  const seeds = new Map([
    [null, [makeConfig({ taskId: 'dup', name: '第一条' }), makeConfig({ taskId: 'dup', name: '第二条' })]],
  ]);
  const { storage, log } = makeStorage(t, { seeds });
  const list = await storage.openScope(null);

  assert.equal(list.size, 1);
  assert.equal(list.getTask('dup').config.name, '第一条');
  assert.equal(list.skipped.length, 1);
  assert.equal(list.skipped[0].taskId, 'dup');
  assert.match(list.skipped[0].reason, /重复/);
  assert.equal(log.errors().length, 1);
});

test('B09 lifecycle: prepare 返回非 plain object → 跳过并记录', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 't1' })]]]);
  const { storage } = makeStorage(t, { seeds });
  const list = await storage.openScope(null, () => 'not-a-compiled');

  assert.equal(list.size, 0);
  assert.equal(list.skipped[0].taskId, 't1');
});

test('B09 lifecycle: 无 taskId 的非法配置也能记录 skipped（用占位 id）', async (t) => {
  const seeds = new Map([[null, [{ triggerType: 'manual', triggerConfig: {}, triggerEvents: [] }]]]);
  const { storage } = makeStorage(t, { seeds });
  const list = await storage.openScope(null);

  assert.equal(list.size, 0);
  assert.equal(list.skipped.length, 1);
  assert.equal(typeof list.skipped[0].taskId, 'string');
  assert.ok(list.skipped[0].taskId.length > 0);
});

test('B09 lifecycle: openScope 重复调用返回同一 TaskList，忽略新的 prepare', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 't1' })]]]);
  const { storage } = makeStorage(t, { seeds });
  let calls = 0;
  const first = await storage.openScope(null, () => {
    calls += 1;
    return {};
  });
  const second = await storage.openScope(null, () => {
    calls += 1;
    return { other: true };
  });

  assert.equal(first, second);
  assert.equal(calls, 1);
  assert.deepEqual(first.getTask('t1').compiled, {});
});

test('B09 lifecycle: 并发 openScope 同一 scope 只加载一次', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 't1' })]]]);
  const { storage, configStore, stateStore } = makeStorage(t, { seeds });
  let prepared = 0;
  const prepare = () => {
    prepared += 1;
    return {};
  };
  const [a, b, c] = await Promise.all([
    storage.openScope(null, prepare),
    storage.openScope(null, prepare),
    storage.openScope(null, prepare),
  ]);

  assert.equal(a, b);
  assert.equal(b, c);
  assert.equal(prepared, 1);
  assert.deepEqual(configStore.opens, [null]);
  assert.deepEqual(stateStore.opens, [null]);
});

test('B09 lifecycle: 不同 session 各自一个 TaskList，listSessions 排序', async (t) => {
  const seeds = new Map([
    [null, [makeConfig({ taskId: 'g1' })]],
    ['s2', [makeConfig({ taskId: 's2-task' })]],
    ['s1', [makeConfig({ taskId: 's1-task' })]],
  ]);
  const { storage } = makeStorage(t, { seeds });
  const globalList = await storage.openScope(null);
  const s2 = await storage.openScope('s2');
  const s1 = await storage.openScope('s1');

  assert.equal(globalList.sessionId, null);
  assert.equal(s1.sessionId, 's1');
  assert.notEqual(s1, s2);
  assert.deepEqual(storage.listSessions(), ['s1', 's2']);
  assert.equal(storage.getList('s1'), s1);
  assert.equal(storage.getList('s2'), s2);
  assert.equal(storage.getTaskById('s1-task'), s1.getTask('s1-task'));
  assert.equal(storage.getTask('s2', 's2-task').sessionId, 's2');
});

test('B09 lifecycle: getList/getTaskIterator 在未加载 scope 上返回 undefined/空', async (t) => {
  const { storage } = makeStorage(t);
  assert.equal(storage.getList('missing'), undefined);
  assert.deepEqual([...storage.getTaskIterator('missing')], []);
  assert.deepEqual([...storage.getTaskIterator(null)], []);
});

test('B09 lifecycle: B04/B05 抛错原样传播，失败不安装 scope，可重试', async (t) => {
  const boom = new Error('B04 磁盘炸了');
  const seeds = new Map([[null, [makeConfig({ taskId: 't1' })]]]);
  const { storage } = makeStorage(t, {
    seeds,
    configFailQueue: new Map([['global', [boom]]]),
  });

  await assert.rejects(storage.openScope(null), (error) => error === boom);
  assert.equal(storage.getList(null), undefined, '失败的 open 不安装 TaskList');

  const list = await storage.openScope(null);
  assert.equal(list.size, 1);

  const stateBoom = new Error('B05 回放失败');
  const second = makeStorage(t, {
    seeds,
    stateFailQueue: new Map([['global', [stateBoom]]]),
  });
  await assert.rejects(second.storage.openScope(null), (error) => error === stateBoom);
  assert.equal(second.storage.getList(null), undefined);
});

test('B09 lifecycle: 构造参数校验（缺 store）→ invalid-input', () => {
  assert.throws(() => createTaskStorage(), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => createTaskStorage(null), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(
    () => createTaskStorage({ configStore: {}, stateStore: makeStateStore() }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => createTaskStorage({ configStore: makeConfigStore(), stateStore: {} }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () =>
      createTaskStorage({
        configStore: makeConfigStore(),
        stateStore: makeStateStore(),
        logger: 'not-a-logger',
      }),
    (error) => isStoreError(error, 'invalid-input'),
  );
});

test('B09 lifecycle: 缺省/部分 logger 不崩（与 B04/B05 一致）', async (t) => {
  const storage = createTaskStorage({
    configStore: makeConfigStore(),
    stateStore: makeStateStore(),
  });
  t.after(() => storage.close());
  const list = await storage.openScope(null);
  assert.equal(list.size, 0);

  const errors = [];
  const partial = createTaskStorage({
    configStore: makeConfigStore(),
    stateStore: makeStateStore(),
    logger: { error: (...args) => errors.push(args) },
  });
  t.after(() => partial.close());
  await partial.openScope(null);
  assert.doesNotThrow(() =>
    partial.updateVars(new Map([['sys/x', 1]])),
  );
  assert.equal(errors.length, 1, '缺 info/debug/warn 时按 noop 处理');
});

test('B09 lifecycle: openScope 参数非法 → invalid-input', async (t) => {
  const { storage } = makeStorage(t);
  for (const sessionId of ['', 42, undefined, {}]) {
    await assert.rejects(storage.openScope(sessionId), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  await assert.rejects(storage.openScope(null, 'not-a-function'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
});

test('B09 lifecycle: close 清空内存，之后读返回空/undefined', async (t) => {
  const seeds = new Map([
    [null, [makeConfig({ taskId: 'g1' })]],
    ['s1', [makeConfig({ taskId: 's1-task' })]],
  ]);
  const states = new Map([[null, new Map([['g1', makeState({ executedTotal: 2 })]])]]);
  const { storage } = makeStorage(t, { seeds, states });
  await storage.openScope(null);
  await storage.openScope('s1');
  storage.setVar(null, null, 'shared', 1);
  assert.equal(storage.getTaskById('g1').state.executedTotal, 2);

  await storage.close();

  assert.equal(storage.getList(null), undefined);
  assert.equal(storage.getList('s1'), undefined);
  assert.deepEqual(storage.listSessions(), []);
  assert.equal(storage.getTask(null, 'g1'), undefined);
  assert.equal(storage.getTaskById('g1'), undefined);
  assert.deepEqual([...storage.getTaskIterator(null)], []);
  assert.deepEqual(storage.findTaskByEvent(['global/anything']), []);
  assert.equal(storage.getVar(null, null, 'shared'), undefined);
  assert.equal(storage.getVarFullNameRd(null, null, 'shared'), null);
  assert.deepEqual(storage.getVarIterator(null), []);
});

test('B09 lifecycle: close 后写操作与 openScope → storage-error；close 幂等', async (t) => {
  const { storage } = makeStorage(t);
  await storage.openScope(null);
  await storage.close();
  await storage.close();

  assert.throws(
    () => storage.insertTask(null, makeConfig({ taskId: 't1' })),
    (error) => isStoreError(error, 'storage-error'),
  );
  assert.throws(
    () => storage.updateTask(null, 't1', makeConfig({ taskId: 't1' })),
    (error) => isStoreError(error, 'storage-error'),
  );
  assert.throws(
    () => storage.deleteTask(null, 't1'),
    (error) => isStoreError(error, 'storage-error'),
  );
  assert.throws(
    () => storage.setVar(null, null, 'x', 1),
    (error) => isStoreError(error, 'storage-error'),
  );
  assert.throws(
    () => storage.updateVars(new Map([['global/x', 1]])),
    (error) => isStoreError(error, 'storage-error'),
  );
  await assert.rejects(storage.openScope(null), (error) => isStoreError(error, 'storage-error'));
});

test('B09 lifecycle: removeScope 移除单个会话 scope，global 与其它会话不受影响', async (t) => {
  const seeds = new Map([
    [null, [makeConfig({ taskId: 'g1', triggerEvents: ['global/x'] })]],
    ['s1', [makeConfig({ taskId: 's1-t', triggerEvents: ['x'] })]],
    ['s2', [makeConfig({ taskId: 's2-t' })]],
  ]);
  const { storage } = makeStorage(t, { seeds });
  await storage.openScope(null);
  await storage.openScope('s1');
  await storage.openScope('s2');
  assert.deepEqual(
    storage.findTaskByEvent(['s1/x']).map((task) => task.taskId),
    ['s1-t'],
  );

  storage.removeScope('s1');

  assert.equal(storage.getList('s1'), undefined);
  assert.deepEqual(storage.listSessions(), ['s2']);
  assert.equal(storage.getTask('s1', 's1-t'), undefined);
  assert.equal(storage.getTaskById('s1-t'), undefined);
  assert.deepEqual([...storage.getTaskIterator('s1')], []);
  assert.deepEqual(storage.findTaskByEvent(['s1/x']), []);
  assert.equal(storage.getTaskById('g1').sessionId, null, 'global 不受影响');
  assert.equal(storage.getTaskById('g1').taskId, 'g1');
  assert.equal(storage.getTask('s2', 's2-t').taskId, 's2-t', '其它会话不受影响');

  // 不删配置：重新打开同一 scope 仍能加载（跨 scope taskId 占位已释放）。
  const reopened = await storage.openScope('s1');
  assert.equal(reopened.size, 1);
  assert.equal(reopened.skipped.length, 0);
  assert.equal(storage.getTaskById('s1-t').taskId, 's1-t');
  assert.deepEqual(
    storage.findTaskByEvent(['s1/x']).map((task) => task.taskId),
    ['s1-t'],
  );
});

test('B09 lifecycle: removeScope 不存在时静默；global（null）不可移除', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 'g1' })]]]);
  const { storage } = makeStorage(t, { seeds });
  await storage.openScope(null);

  assert.doesNotThrow(() => storage.removeScope('missing'));
  assert.equal(storage.getList(null).size, 1);
  assert.equal(storage.getTaskById('g1').taskId, 'g1');

  for (const bad of [null, '', 42, undefined]) {
    assert.throws(
      () => storage.removeScope(bad),
      (error) => isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 lifecycle: close 后 removeScope 静默返回（幂等）', async (t) => {
  const seeds = new Map([['s1', [makeConfig({ taskId: 's1-t' })]]]);
  const { storage } = makeStorage(t, { seeds });
  await storage.openScope('s1');
  await storage.close();

  assert.doesNotThrow(() => storage.removeScope('s1'));
  assert.doesNotThrow(() => storage.removeScope('missing'));
  assert.equal(storage.getList('s1'), undefined);
});

test('B09 lifecycle: 跨 scope 重复 taskId 只保留先加载者，后者 skipped + warn', async (t) => {
  const seeds = new Map([
    [
      null,
      [
        makeConfig({ taskId: 'dup', triggerEvents: ['global/x'] }),
        makeConfig({ taskId: 'g-only' }),
      ],
    ],
    [
      's1',
      [
        makeConfig({ taskId: 'dup', triggerEvents: ['s1/x'] }),
        makeConfig({ taskId: 's-only' }),
      ],
    ],
  ]);
  const { storage, log } = makeStorage(t, { seeds });
  const globalList = await storage.openScope(null);
  const sessionList = await storage.openScope('s1');

  assert.equal(globalList.size, 2);
  assert.equal(sessionList.size, 1, '后加载 scope 的重复 taskId 被跳过');
  assert.equal(sessionList.getTask('dup'), undefined);
  assert.equal(storage.getTaskById('dup').sessionId, null, 'byId 保留先加载的 global');
  assert.ok(
    sessionList.skipped.some(
      (item) => item.taskId === 'dup' && item.reason.includes('跨作用域'),
    ),
  );
  assert.ok(
    log.warnings().some((entry) => String(entry.args[0]).includes('跳过重复 taskId')),
  );
  assert.deepEqual(
    storage.findTaskByEvent(['s1/x']).map((task) => task.taskId),
    [],
    '被跳过的重复任务不能留下事件监听',
  );
});

test('B09 lifecycle: prepare 抛非 Error 值 → skipped.reason 仍可读', async (t) => {
  const seeds = new Map([[null, [makeConfig({ taskId: 'bad' })]]]);
  const { storage } = makeStorage(t, { seeds });

  const list = await storage.openScope(null, () => {
    throw 'compile-boom';
  });
  assert.equal(list.size, 0);
  assert.equal(list.skipped.length, 1);
  assert.equal(list.skipped[0].taskId, 'bad');
  assert.match(list.skipped[0].reason, /compile-boom/);
});

test('B09 lifecycle: close 与在途 openScope 竞态 → openScope reject storage-error', async (t) => {
  const log = makeLogger();
  /** @type {(value?: unknown) => void} */
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const configStore = {
    async openScope() {
      await gate;
      return { listTasks: () => [], async flush() {} };
    },
    async listSessionIds() {
      return [];
    },
    async deleteSession() {},
    async close() {},
  };
  const stateStore = {
    async openScope() {
      return { getState: () => undefined, listStates: () => [], async flush() {} };
    },
    async flush() {},
    async close() {},
  };
  const storage = createTaskStorage({ configStore, stateStore, logger: log.logger });

  const pending = storage.openScope('s');
  await storage.close();
  release();

  await assert.rejects(pending, (error) => isStoreError(error, 'storage-error'));
});

test('B09 §7.4: deleteTask 释放跨 scope 占位，同 taskId 可在另一个 scope 加载', async (t) => {
  const seeds = new Map([
    [null, [makeConfig({ taskId: 'shared-id' })]],
    ['session-b', [makeConfig({ taskId: 'shared-id' })]],
  ]);
  const { storage } = makeStorage(t, { seeds });

  await storage.openScope(null);
  assert.ok(storage.getTaskById('shared-id'));

  storage.deleteTask(null, 'shared-id');
  assert.equal(storage.getTaskById('shared-id'), undefined);

  const listB = await storage.openScope('session-b');
  assert.equal(listB.size, 1, '占位释放后 session-b 的同 id 任务应能加载');
  assert.deepEqual(listB.skipped, []);
})
