import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { createStateStore } from '../../src/state-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import { dayFileName, scopeDir, stateDir } from '../../src/core/paths.js';
import {
  PLUGIN_VERSION,
  TestClock,
  exists,
  localTime,
  makeRecord,
  makeState,
  makeTempRoot,
  readRecords,
  recordingLogger,
  silentLogger,
  writeDayFile,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

const DAY = '2026-11-21';

/**
 * @param {string} root
 * @param {TestClock} clock
 * @param {object} [logger]
 */
function newStore(root, clock, logger = silentLogger()) {
  return createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger });
}

/** 断言是带指定 code 的 StoreError，返回该错误。 */
function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  assert.ok(error.message.length > 0);
  return true;
}

// §3.8-1 空目录 open：空状态；scope 目录与 state/ 子目录都在 open 时创建（与 B06 一致）。
test('state-store §3.8-1: 空目录 open 得到空状态并创建 scope/state 目录', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);

  const scope = await store.openScope('session-a');
  assert.equal(scope.sessionId, 'session-a');
  assert.deepEqual(scope.listStates(), []);
  assert.equal(scope.getState('missing'), undefined);

  assert.equal(await exists(scopeDir(root, 'session-a')), true, 'scope 目录应创建');
  assert.equal(await exists(stateDir(root, 'session-a')), true, 'state/ 目录在 open 时创建');

  const globalScope = await store.openScope(null);
  assert.equal(globalScope.sessionId, null);
  assert.equal(await exists(path.join(root, 'global')), true);
  await store.close();
});

// §3.8-2 setState 落盘后新 store 实例能读回同一 state（含额外字段）。
test('state-store §3.8-2: setState 后新实例 open 能读回相同 state', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  const state = makeState({
    executedToday: 2,
    executedTotal: 17,
    lastActionTime: clock.now() - 1000,
    note: '额外字段',
    nested: { list: [1, 2, 3], flag: true },
  });
  await scope.setState('task-a', state);
  assert.deepEqual(scope.getState('task-a'), state);
  await store.close();

  const reopened = newStore(root, clock);
  const scope2 = await reopened.openScope('s');
  assert.deepEqual(scope2.getState('task-a'), state);
  await reopened.close();
});

// §3.8-3 同一天多条记录最后一条生效；executedTotal 按要求累加。
test('state-store §3.8-3: 同一天多条记录最后一条生效', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const file = await writeDayFile(root, 's', DAY, [
    makeRecord({
      time: localTime(2026, 11, 21, 8),
      taskId: 'task-a',
      state: makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }),
    }),
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'task-a',
      state: makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }),
    }),
  ]);
  assert.equal(file, path.join(stateDir(root, 's'), dayFileName(DAY)));

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.getState('task-a'), makeState({
    executedToday: 2,
    executedTotal: 2,
    lastActionTime: 2,
  }));
  await store.close();
});

// §3.8-4 跨日期：今天优先；旧日期独有任务保留但 executedToday 清零。
test('state-store §3.8-4: 跨日期今天优先，旧日期独有任务清零日字段', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  await writeDayFile(root, 's', '2026-11-20', [
    makeRecord({
      time: localTime(2026, 11, 20, 9),
      taskId: 'task-a',
      state: makeState({ executedToday: 4, executedTotal: 10, lastActionTime: 100 }),
    }),
    makeRecord({
      time: localTime(2026, 11, 20, 9),
      taskId: 'task-b',
      state: makeState({
        executedToday: 3,
        executedTotal: 7,
        lastActionTime: 200,
        extra: 'keep',
      }),
    }),
  ]);
  await writeDayFile(root, 's', DAY, [
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'task-a',
      state: makeState({ executedToday: 1, executedTotal: 20, lastActionTime: 300 }),
    }),
  ]);

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.getState('task-a'), makeState({
    executedToday: 1,
    executedTotal: 20,
    lastActionTime: 300,
  }));
  assert.deepEqual(scope.getState('task-b'), makeState({
    executedToday: 0,
    executedTotal: 7,
    lastActionTime: 200,
    extra: 'keep',
  }));
  await store.close();
});

// §3.8-5 tombstone：删除后重启不复活；更早日期记录也不能复活。
test('state-store §3.8-5: tombstone 阻止重启与更早日期记录复活', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  await writeDayFile(root, 's', '2026-11-19', [
    makeRecord({
      time: localTime(2026, 11, 19, 9),
      taskId: 'gone',
      state: makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }),
    }),
    makeRecord({
      time: localTime(2026, 11, 19, 9),
      taskId: 'alive',
      state: makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }),
    }),
  ]);
  await writeDayFile(root, 's', '2026-11-20', [
    makeRecord({
      time: localTime(2026, 11, 20, 9),
      taskId: 'gone',
      deleted: true,
    }),
  ]);

  const first = newStore(root, clock);
  const scope = await first.openScope('s');
  assert.equal(scope.getState('gone'), undefined);
  assert.equal(scope.getState('alive').executedToday, 0);
  await first.close();

  // 再开一次（重启）仍然不复活。
  const second = newStore(root, clock);
  const scope2 = await second.openScope('s');
  assert.equal(scope2.getState('gone'), undefined);
  await second.close();
});

// §3.8-6 坏行、坏记录、v=2 跳过，其他记录正常回放并计数 log。
test('state-store §3.8-6: 坏行/坏记录/v=2 跳过且其他记录正常回放', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const records = recordingLogger();
  const file = path.join(stateDir(root, 's'), dayFileName(DAY));
  const good1 = makeRecord({
    time: localTime(2026, 11, 21, 8),
    taskId: 'good-1',
    state: makeState({ executedToday: 1, executedTotal: 2, lastActionTime: 3 }),
  });
  const good2 = makeRecord({
    time: localTime(2026, 11, 21, 9),
    taskId: 'good-2',
    state: makeState({ executedToday: 2, executedTotal: 3, lastActionTime: 4 }),
  });
  const badRecords = [
    makeRecord({ time: localTime(2026, 11, 21, 8), taskId: 'v2', v: 2 }),
    makeRecord({ time: localTime(2026, 11, 21, 8), taskId: '' }),
    makeRecord({ time: 'not-a-number', taskId: 'bad-time' }),
    makeRecord({ time: localTime(2026, 11, 21, 8), taskId: 'bad-deleted' }),
    { v: 1, pluginVersion: PLUGIN_VERSION, time: localTime(2026, 11, 21, 8), taskId: 'bad-state', deleted: false },
    makeRecord({
      time: localTime(2026, 11, 21, 8),
      taskId: 'bad-today',
      state: makeState({ executedToday: -1 }),
    }),
    { v: 1, time: localTime(2026, 11, 21, 8), taskId: 'missing-version', deleted: true },
  ];
  const lines = [
    JSON.stringify(good1),
    '{ this is not json',
    JSON.stringify(badRecords[0]),
    JSON.stringify(badRecords[1]),
    JSON.stringify(badRecords[2]),
    JSON.stringify({ ...badRecords[3], deleted: 'yes' }),
    JSON.stringify(badRecords[4]),
    JSON.stringify(badRecords[5]),
    JSON.stringify(badRecords[6]),
    JSON.stringify(good2),
  ];
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, `${lines.join('\n')}\n`);

  const store = newStore(root, clock, records.logger);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.getState('good-1'), good1.state);
  assert.deepEqual(scope.getState('good-2'), good2.state);
  for (const bad of badRecords) {
    if (bad.taskId) {
      assert.equal(scope.getState(bad.taskId), undefined, `${bad.taskId} 不应被回放`);
    }
  }
  assert.ok(records.warnings().length >= 7, `坏记录应计 log，实际 ${records.warnings().length} 条`);
  await store.close();
});

// §3.8-7 time 在昨天：executedToday 清零，executedTotal/lastActionTime/额外字段保留。
test('state-store §3.8-7: time 在昨天的记录只清零 executedToday', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  await writeDayFile(root, 's', DAY, [
    makeRecord({
      // 文件叫今天，但记录时间属于昨天。
      time: localTime(2026, 11, 20, 23, 59),
      taskId: 'task-a',
      state: makeState({
        executedToday: 5,
        executedTotal: 12,
        lastActionTime: 12345,
        extra: 'kept',
      }),
    }),
  ]);

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.getState('task-a'), makeState({
    executedToday: 0,
    executedTotal: 12,
    lastActionTime: 12345,
    extra: 'kept',
  }));
  await store.close();
});

// §3.8-10 deleteTask：内存立即消失、追加 tombstone、重复删除幂等。
test('state-store §3.8-10: deleteTask 内存立即删除、追加 tombstone、重复删除幂等', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  const state = makeState({ executedToday: 2, executedTotal: 5, lastActionTime: 100 });
  await scope.setState('task-a', state);

  const deletion = scope.deleteTask('task-a');
  assert.equal(scope.getState('task-a'), undefined, '内存应立即删除');
  await deletion;

  const second = scope.deleteTask('task-a');
  await second; // 幂等：已 resolve，不报 not-found
  await scope.flush();

  const file = path.join(stateDir(root, 's'), dayFileName(DAY));
  const records = await readRecords(file);
  assert.equal(records.length, 2, '一条 state + 一条 tombstone，重复删除不再追加');
  assert.deepEqual(records[1], {
    v: 1,
    pluginVersion: PLUGIN_VERSION,
    time: clock.now(),
    taskId: 'task-a',
    deleted: true,
  });

  await store.close();
  const reopened = newStore(root, clock);
  const scope2 = await reopened.openScope('s');
  assert.equal(scope2.getState('task-a'), undefined, '重启后不复活');
  await reopened.close();
});

// §3.8-11 追加失败：promise reject、内存已生效、后续追加可继续。
test('state-store §3.8-11: 追加失败 reject 但内存生效且后续写继续', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  const dir = stateDir(root, 's');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const first = makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 });
  await fs.chmod(dir, 0o500);
  try {
    const failed = scope.setState('task-a', first);
    assert.deepEqual(scope.getState('task-a'), first, '内存先更新');
    await assert.rejects(failed, (error) => isStoreError(error, 'storage-error'));
    // flush 本身不应 reject（队列失败已被吞掉，后续写仍可继续）。
    await scope.flush();
  } finally {
    await fs.chmod(dir, 0o700);
  }

  const second = makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 });
  await scope.setState('task-a', second);
  await scope.flush();
  const records = await readRecords(path.join(dir, dayFileName(DAY)));
  assert.equal(records.length, 1, '失败那次不落盘');
  assert.deepEqual(records[0].state, second);
  await store.close();
});

// §3.8-12 并发 setState：文件行顺序 = 调用顺序，flush 后全部落盘。
test('state-store §3.8-12: 并发 setState 行顺序等于调用顺序', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');

  const promises = [];
  for (let index = 0; index < 20; index += 1) {
    promises.push(scope.setState(`task-${index}`, makeState({
      executedToday: 1,
      executedTotal: index,
      lastActionTime: index,
    })));
  }
  await Promise.all(promises);
  await scope.flush();

  const records = await readRecords(path.join(stateDir(root, 's'), dayFileName(DAY)));
  assert.equal(records.length, 20);
  assert.deepEqual(
    records.map((record) => record.taskId),
    Array.from({ length: 20 }, (_, index) => `task-${index}`),
  );
  assert.deepEqual(
    records.map((record) => record.state.executedTotal),
    Array.from({ length: 20 }, (_, index) => index),
  );
  await store.close();
});

// §3.8-13 close：drain 后无丢失；关闭后写 reject、读可用。
test('state-store §3.8-13: close drain 所有写，关闭后写 reject、读可用', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  const state = makeState({ executedToday: 1, executedTotal: 9, lastActionTime: 99 });

  const pending = scope.setState('task-a', state); // 故意不 await
  await store.close();
  await pending;

  const records = await readRecords(path.join(stateDir(root, 's'), dayFileName(DAY)));
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].state, state);

  await assert.rejects(scope.setState('task-b', state), (error) => isStoreError(error, 'storage-error'));
  await assert.rejects(scope.deleteTask('task-a'), (error) => isStoreError(error, 'storage-error'));
  await assert.rejects(store.openScope('other'), (error) => isStoreError(error, 'storage-error'));

  assert.deepEqual(scope.getState('task-a'), state, '关闭后读仍可用');
  assert.equal(scope.listStates().length, 1);
  assert.deepEqual(scope.listStates()[0].state, state);

  await store.close(); // 幂等
});

// §3.8-14 额外字段往返保留；读接口返回冻结副本。
test('state-store §3.8-14: 额外字段往返保留，getState/listStates 冻结', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  const state = makeState({
    executedToday: 1,
    executedTotal: 3,
    lastActionTime: 42,
    extra: { nested: [1, { deep: true }] },
  });
  await scope.setState('task-a', state);
  await scope.flush();

  const read = scope.getState('task-a');
  assert.deepEqual(read, state);
  assert.ok(Object.isFrozen(read));
  assert.ok(Object.isFrozen(read.extra));
  assert.ok(Object.isFrozen(read.extra.nested));
  assert.throws(() => {
    read.executedToday = 999;
  }, TypeError);
  assert.throws(() => {
    read.extra.nested.push(2);
  }, TypeError);

  const list = scope.listStates();
  assert.ok(Object.isFrozen(list));
  assert.ok(Object.isFrozen(list[0]));
  assert.ok(Object.isFrozen(list[0].state));
  assert.throws(() => {
    list.push({});
  }, TypeError);
  assert.equal(scope.getState('task-a').executedToday, 1);

  await store.close();
  const reopened = newStore(root, clock);
  const scope2 = await reopened.openScope('s');
  assert.deepEqual(scope2.getState('task-a'), state, '额外字段重启后保留');
  await reopened.close();
});

// 接口契约：记录字段格式、pluginVersion/time 由 store 填。
test('state-store: 记录格式为 { v:1, pluginVersion, time, taskId, deleted, state }', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const scope = await store.openScope(null);
  const state = makeState({ executedToday: 1, executedTotal: 2, lastActionTime: 3 });
  await scope.setState('task-a', state);
  await scope.flush();

  const records = await readRecords(path.join(stateDir(root, null), dayFileName(DAY)));
  assert.deepEqual(records[0], {
    v: 1,
    pluginVersion: PLUGIN_VERSION,
    time: clock.now(),
    taskId: 'task-a',
    deleted: false,
    state,
  });
  await store.close();
});

// 参数 / state 形状非法 → invalid-input，且内存不前进。
test('state-store: 非法参数与 state 形状抛 invalid-input', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));

  assert.throws(() => createStateStore(), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => createStateStore(null), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(
    () => createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger: 1 }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => createStateStore({ root: '', clock, pluginVersion: PLUGIN_VERSION }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => createStateStore({ root, clock: {}, pluginVersion: PLUGIN_VERSION }),
    (error) => isStoreError(error, 'invalid-input'),
  );
  assert.throws(
    () => createStateStore({ root, clock, pluginVersion: '' }),
    (error) => isStoreError(error, 'invalid-input'),
  );

  const store = newStore(root, clock);
  await assert.rejects(store.openScope(''), (error) => isStoreError(error, 'invalid-input'));
  await assert.rejects(store.openScope(42), (error) => isStoreError(error, 'invalid-input'));

  const scope = await store.openScope('s');
  assert.throws(() => scope.getState(''), (error) => isStoreError(error, 'invalid-input'));
  assert.throws(() => scope.getState(1), (error) => isStoreError(error, 'invalid-input'));
  await assert.rejects(
    scope.setState('', makeState()),
    (error) => isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(scope.deleteTask(''), (error) => isStoreError(error, 'invalid-input'));

  const badStates = [
    null,
    [],
    'state',
    {},
    makeState({ executedToday: -1 }),
    makeState({ executedToday: 1.5 }),
    makeState({ executedTotal: -2 }),
    makeState({ executedTotal: 2.5 }),
    makeState({ lastActionTime: 'yesterday' }),
    makeState({ lastActionTime: Number.NaN }),
    makeState({ lastActionTime: Number.POSITIVE_INFINITY }),
    { ...makeState(), extra: 1n },
    { ...makeState(), extra: () => {} },
    { ...makeState(), extra: { nested: undefined } },
    { ...makeState(), extra: new Map() },
    (() => {
      const circular = makeState();
      circular.self = circular;
      return circular;
    })(),
  ];
  for (const bad of badStates) {
    await assert.rejects(
      scope.setState('task-a', bad),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${String(bad?.executedToday ?? bad)}`,
    );
  }
  assert.equal(scope.getState('task-a'), undefined, '校验失败不应改内存');
  await store.close();
});

// openScope 去重：并发 open 共享同一个 promise/实例；失败后移出缓存可重试。
test('state-store: 并发 openScope 去重，open 失败 reject 且可重试', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);

  const first = store.openScope('dedupe');
  const second = store.openScope('dedupe');
  assert.equal(first, second, '并发 open 返回同一个 promise');
  const [scopeA, scopeB] = await Promise.all([first, second]);
  assert.equal(scopeA, scopeB);
  await store.close();

  const brokenRoot = await makeTempRoot(t);
  const broken = newStore(brokenRoot, clock);
  await fs.mkdir(scopeDir(brokenRoot, 'broken'), { recursive: true, mode: 0o700 });
  await fs.writeFile(stateDir(brokenRoot, 'broken'), 'not a directory');
  await assert.rejects(
    broken.openScope('broken'),
    (error) => isStoreError(error, 'storage-error') && error.cause !== undefined,
    '加载失败应 reject 并保留 cause',
  );
  await fs.rm(stateDir(brokenRoot, 'broken'));
  const recovered = await broken.openScope('broken');
  assert.equal(recovered.sessionId, 'broken');
  await broken.close();
});

// §5.2 store 级 flush：等待所有已打开 scope 的队列 drain（不关闭）。
test('state-store: store.flush 等待所有 scope 的追加队列', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const sessionA = await store.openScope('a');
  const sessionB = await store.openScope('b');

  const state = makeState({ executedToday: 1, executedTotal: 4, lastActionTime: 44 });
  const pendingA = sessionA.setState('task-a', state);
  const pendingB = sessionB.setState('task-b', state);
  await store.flush();
  await Promise.all([pendingA, pendingB]);

  for (const sessionId of ['a', 'b']) {
    const records = await readRecords(path.join(stateDir(root, sessionId), dayFileName(DAY)));
    assert.equal(records.length, 1);
  }
  // flush 不是 close：之后仍可写。
  await sessionA.setState('task-c', state);
  await store.close();
});

// logger 可省略或只给部分方法：缺失方法自动补 no-op。
test('state-store: logger 省略/部分方法时自动补 noop', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));

  const bare = createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  const bareScope = await bare.openScope('no-logger');
  await bareScope.setState('task-a', makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }));
  await bare.close();

  const warnings = [];
  const partialFile = path.join(stateDir(root, 'partial'), dayFileName(DAY));
  await fs.mkdir(path.dirname(partialFile), { recursive: true, mode: 0o700 });
  await fs.writeFile(partialFile, 'not-json\n');
  const partial = createStateStore({
    root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger: { warn: (...args) => warnings.push(args) },
  });
  const scope = await partial.openScope('partial');
  assert.ok(warnings.length >= 1, 'warn 应被调用');
  await scope.setState('task-b', makeState({ executedToday: 1, executedTotal: 2, lastActionTime: 2 }));
  await partial.close();

  const reopened = newStore(root, clock);
  assert.equal((await reopened.openScope('no-logger')).getState('task-a').executedToday, 1);
  assert.equal((await reopened.openScope('partial')).getState('task-b').executedToday, 1);
  await reopened.close();
});

test('state-store: 关闭后写/openScope 优先 storage-error，不校验参数', async (t) => {
  const root = await makeTempRoot(t);
  const store = createStateStore({
    root,
    clock: new TestClock(localTime(2026, 11, 21, 10)),
    pluginVersion: PLUGIN_VERSION,
  });
  const scope = await store.openScope('s');
  await store.close();

  await assert.rejects(store.openScope(''), (error) => isStoreError(error, 'storage-error'));
  await assert.rejects(scope.setState('', makeState()), (error) =>
    isStoreError(error, 'storage-error'),
  );
  await assert.rejects(scope.setState('t', {}), (error) => isStoreError(error, 'storage-error'));
  await assert.rejects(scope.deleteTask(''), (error) => isStoreError(error, 'storage-error'));
});

test('state-store: 额外字段 NaN/Infinity → invalid-input，且不改内存', async (t) => {
  const root = await makeTempRoot(t);
  const store = createStateStore({
    root,
    clock: new TestClock(localTime(2026, 11, 21, 10)),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope('s');

  for (const bad of [
    { ...makeState(), extra: Number.NaN },
    { ...makeState(), extra: { nested: Number.POSITIVE_INFINITY } },
  ]) {
    await assert.rejects(scope.setState('t', bad), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(scope.getState('t'), undefined);
});

test('state-store: logger 为数组 → invalid-input', async (t) => {
  const root = await makeTempRoot(t);
  assert.throws(
    () =>
      createStateStore({
        root,
        clock: new TestClock(localTime(2026, 11, 21, 10)),
        pluginVersion: PLUGIN_VERSION,
        logger: [],
      }),
    (error) => isStoreError(error, 'invalid-input'),
  );
});

test('B05 §1.7: 坏时钟导致同步异常时 setState/deleteTask 返回 rejected StoreError', async (t) => {
  const root = await makeTempRoot(t);
  let current = localTime(2026, 11, 21, 10);
  const clock = {
    now: () => current,
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const store = newStore(root, /** @type {any} */ (clock));
  t.after(() => store.close());
  // 先用正常时钟打开 scope，再把时钟弄坏（openScope 自身也依赖时钟）。
  const scope = await store.openScope(null);
  current = Number.NaN;

  let pending;
  assert.doesNotThrow(() => {
    pending = scope.setState('task-a', makeState());
  }, '同步调用点不应抛错');
  await assert.rejects(pending, (error) => isStoreError(error, 'storage-error'));

  let pendingDelete;
  assert.doesNotThrow(() => {
    pendingDelete = scope.deleteTask('task-a');
  });
  await assert.rejects(pendingDelete, (error) => isStoreError(error, 'storage-error'));
});
