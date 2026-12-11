import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';

import { createRunStore } from '../../src/run-store/index.js';
import { runsDir } from '../../src/core/paths.js';
import { FakeClock } from './fake-clock.mjs';
import {
  BASE_TIME,
  PLUGIN_VERSION,
  captureLogger,
  isDirectory,
  isStoreError,
  localTime,
  makeRecord,
  makeRoot,
  readRunFile,
  runFile,
  writeRunLines,
} from './helpers.mjs';

test('B06: 空 scope 建目录、read 返回空', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());

  const scope = await store.openScope(null);
  assert.equal(scope.sessionId, null);
  assert.equal(await isDirectory(runsDir(root, null)), true, 'global runs 目录应被创建');
  assert.deepEqual(await scope.read(), { records: [], hasMore: false });

  const sessionScope = await store.openScope('session-1');
  assert.equal(sessionScope.sessionId, 'session-1');
  assert.equal(
    await isDirectory(runsDir(root, 'session-1')),
    true,
    '会话 runs 目录应被创建',
  );
  assert.deepEqual(await sessionScope.read(), { records: [], hasMore: false });
});

test('B06: append 由 store 填 v/pluginVersion/time，detail 原样保存', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const detail = {
    taskVersion: 3,
    isDelayWake: false,
    cause: { kind: 'trigger' },
    depth: 1,
    events: ['global/a'],
    error: null,
  };
  await scope.append({
    taskId: 'task-1',
    result: 'executed',
    detail,
    // 调用方越权字段必须被忽略
    time: 1,
    v: 9,
    pluginVersion: 'evil',
  });

  const { records, hasMore } = await scope.read();
  assert.equal(hasMore, false);
  assert.deepEqual(records, [
    {
      v: 1,
      pluginVersion: PLUGIN_VERSION,
      time: BASE_TIME,
      taskId: 'task-1',
      result: 'executed',
      detail,
    },
  ]);
  assert.equal(Object.isFrozen(records[0]), true, 'read 返回冻结副本');
  assert.throws(() => {
    records[0].taskId = 'mutated';
  }, TypeError);

  // 落盘内容与 read 一致
  const lines = await readRunFile(root, '2026-11-21');
  assert.deepEqual(lines, records);
});

test('B06: append simulated 写到记录顶层，真实记录不写该字段', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.append({ taskId: 'real', result: 'executed', detail: { round: 1 } });
  await scope.append({
    taskId: 'sim',
    result: 'executed',
    simulated: true,
    detail: { round: 1 },
  });

  const { records } = await scope.read();
  assert.deepEqual(records, [
    {
      v: 1,
      pluginVersion: PLUGIN_VERSION,
      time: BASE_TIME,
      taskId: 'sim',
      result: 'executed',
      simulated: true,
      detail: { round: 1 },
    },
    {
      v: 1,
      pluginVersion: PLUGIN_VERSION,
      time: BASE_TIME,
      taskId: 'real',
      result: 'executed',
      detail: { round: 1 },
    },
  ]);
  assert.equal('simulated' in records[1], false, '真实记录不应出现 simulated 字段');

  // 落盘是追加顺序（read 是新→旧倒序）：裸 JSONL 也能直接区分来源。
  const lines = await readRunFile(root, '2026-11-21');
  assert.deepEqual(lines.map((line) => line.taskId), ['real', 'sim']);
  assert.equal(lines[0].simulated, undefined);
  assert.equal(lines[1].simulated, true);

  // 非布尔值拒绝
  for (const simulated of ['true', 1, null]) {
    await assert.rejects(
      scope.append({ taskId: 'bad', result: 'executed', simulated }),
      (error) => isStoreError(error, 'invalid-input'),
      `simulated=${String(simulated)} 应拒绝`,
    );
  }
});

test('B06: detail 缺省 {}、快照保存、非法 detail 拒绝', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.append({ taskId: 'no-detail', result: 'skipped' });
  const plain = await scope.read({ taskId: 'no-detail' });
  assert.deepEqual(plain.records[0].detail, {});

  // append 调用后修改原对象，不应影响已入队记录
  const detail = { nested: { n: 1 } };
  const pending = scope.append({ taskId: 'snapshot', result: 'executed', detail });
  detail.nested.n = 2;
  await pending;
  const snapshot = await scope.read({ taskId: 'snapshot' });
  assert.deepEqual(snapshot.records[0].detail, { nested: { n: 1 } });

  const circular = {};
  circular.self = circular;
  const invalidEntries = [
    null,
    [],
    'entry',
    { taskId: 't', result: '' },
    { taskId: 't', result: 42 },
    { taskId: 't' },
    { taskId: '', result: 'executed' },
    { taskId: 42, result: 'executed' },
    { taskId: 't', result: 'executed', detail: null },
    { taskId: 't', result: 'executed', detail: [] },
    { taskId: 't', result: 'executed', detail: 'x' },
    { taskId: 't', result: 'executed', detail: circular },
  ];
  for (const [index, entry] of invalidEntries.entries()) {
    await assert.rejects(
      scope.append(entry),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝第 ${index} 个非法 entry`,
    );
  }

  // 校验失败不破坏队列
  await scope.append({ taskId: 'after-invalid', result: 'executed' });
  assert.equal((await scope.read({ taskId: 'after-invalid' })).records.length, 1);
});

test('B06: 记录按时间倒序，同毫秒按追加逆序', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.append({ taskId: 'oldest', result: 'executed' });
  clock.advance(1_000);
  await scope.append({ taskId: 'middle', result: 'executed' });
  clock.advance(1_000);
  await scope.append({ taskId: 'same-ms-1', result: 'executed' });
  await scope.append({ taskId: 'newest', result: 'executed' });

  const { records } = await scope.read();
  assert.deepEqual(
    records.map((record) => record.taskId),
    ['newest', 'same-ms-1', 'middle', 'oldest'],
  );
  assert.deepEqual(
    records.map((record) => record.time),
    [BASE_TIME + 2_000, BASE_TIME + 2_000, BASE_TIME + 1_000, BASE_TIME],
  );
});

test('B06: 跨天 append 落到新日期文件，旧文件不变', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.append({ taskId: 'day-1', result: 'executed' });
  const day1 = await readRunFile(root, '2026-11-21');
  assert.equal(day1.length, 1);

  const day2Time = localTime(2026, 11, 22, 0, 30);
  clock.set(day2Time);
  await scope.append({ taskId: 'day-2', result: 'executed' });

  assert.equal((await readRunFile(root, '2026-11-21')).length, 1, '旧文件不再追加');
  const day2 = await readRunFile(root, '2026-11-22');
  assert.equal(day2.length, 1);
  assert.equal(day2[0].taskId, 'day-2');
  assert.equal(day2[0].time, day2Time);

  const { records, hasMore } = await scope.read();
  assert.equal(hasMore, false);
  assert.deepEqual(
    records.map((record) => record.taskId),
    ['day-2', 'day-1'],
  );
});

test('B06: 并发 append 顺序 = 调用顺序，flush 后全部落盘', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const taskIds = Array.from({ length: 10 }, (_, index) => `task-${index}`);
  await Promise.all(taskIds.map((taskId) => scope.append({ taskId, result: 'executed' })));
  await scope.flush();

  const lines = await readRunFile(root, '2026-11-21');
  assert.deepEqual(
    lines.map((record) => record.taskId),
    taskIds,
  );
  const { records } = await scope.read();
  assert.deepEqual(
    records.map((record) => record.taskId),
    [...taskIds].reverse(),
  );
});

test('B06: flush 等待队列；close drain 后无丢失、关闭后 append reject 而 read 可用', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  const scope = await store.openScope(null);

  const pending = [
    scope.append({ taskId: 'a', result: 'executed' }),
    scope.append({ taskId: 'b', result: 'executed' }),
    scope.append({ taskId: 'c', result: 'executed' }),
  ];
  await scope.flush();
  assert.equal((await readRunFile(root, '2026-11-21')).length, 3);

  // 未 await 的 append 在 close 时必须被 drain，而不是被关闭态拒绝
  const inFlight = scope.append({ taskId: 'd', result: 'executed' });
  await store.close();
  await Promise.all(pending);
  await inFlight;

  const afterClose = await scope.read();
  assert.deepEqual(
    afterClose.records.map((record) => record.taskId),
    ['d', 'c', 'b', 'a'],
  );
  assert.equal((await readRunFile(root, '2026-11-21')).length, 4);

  await assert.rejects(
    scope.append({ taskId: 'late', result: 'executed' }),
    (error) => isStoreError(error, 'storage-error'),
  );
  await assert.rejects(store.openScope(null), (error) => isStoreError(error, 'storage-error'));

  // 读仍可用，且 close 幂等
  assert.equal((await scope.read()).records.length, 4);
  await store.close();
});

test('B06: 追加失败 reject(storage-error) 并 log，后续 append 可继续', async (t) => {
  const root = await makeRoot(t);
  const { entries, logger } = captureLogger();
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
    logger,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const file = runFile(root, '2026-11-21');
  // 用同名目录制造 appendFile 失败（比权限位在 root/非 root 下都稳定）
  await mkdir(file, { recursive: true });
  await assert.rejects(scope.append({ taskId: 'broken', result: 'error' }), (error) => {
    return isStoreError(error, 'storage-error') && error.cause instanceof Error;
  });
  assert.ok(
    entries.some(([level]) => level === 'error'),
    '追加失败应写 error 日志',
  );

  // 失败不阻塞队列：恢复后继续可写
  await rm(file, { recursive: true, force: true });
  await scope.append({ taskId: 'recovered', result: 'executed' });
  const { records } = await scope.read();
  assert.deepEqual(
    records.map((record) => record.taskId),
    ['recovered'],
  );
});

test('B06: 不同 scope 的记录互不混合', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());

  const globalScope = await store.openScope(null);
  const sessionScope = await store.openScope('session-a');

  await globalScope.append({ taskId: 'global-task', result: 'executed' });
  await sessionScope.append({ taskId: 'session-task', result: 'executed' });

  assert.deepEqual(
    (await globalScope.read()).records.map((record) => record.taskId),
    ['global-task'],
  );
  assert.deepEqual(
    (await sessionScope.read()).records.map((record) => record.taskId),
    ['session-task'],
  );
});

test('B06 store.flush: 等待所有 scope 队列且不关闭 store', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(localTime(2026, 11, 21, 12));
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const globalScope = await store.openScope(null);
  const sessionScope = await store.openScope('s1');

  const pending = [
    globalScope.append({ taskId: 'g1', result: 'executed' }),
    sessionScope.append({ taskId: 's1-task', result: 'skipped' }),
  ];
  await store.flush();

  assert.deepEqual(
    (await readRunFile(root, '2026-11-21')).map((record) => record.taskId),
    ['g1'],
    'flush 返回时 global 的记录必须已落盘',
  );
  assert.deepEqual(
    (await readRunFile(root, '2026-11-21', 's1')).map((record) => record.taskId),
    ['s1-task'],
    'flush 返回时 session 的记录必须已落盘',
  );
  await Promise.all(pending);

  await sessionScope.append({ taskId: 'after', result: 'executed' });
  assert.equal((await readRunFile(root, '2026-11-21', 's1')).length, 2, 'flush 不是 close');
});

test('B06 log: 无 logger 与 logger 自身抛错都不影响读取', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(localTime(2026, 11, 21, 12));
  await writeRunLines(root, '2026-11-21', ['{bad json', makeRecord({ taskId: 'ok' })]);

  const silent = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => silent.close());
  const silentResult = await (await silent.openScope(null)).read({});
  assert.deepEqual(silentResult.records.map((record) => record.taskId), ['ok']);

  const throwing = {
    debug() {
      throw new Error('debug boom');
    },
    info() {
      throw new Error('info boom');
    },
    warn() {
      throw new Error('warn boom');
    },
    error() {
      throw new Error('error boom');
    },
  };
  const loud = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger: throwing });
  t.after(() => loud.close());
  const loudResult = await (await loud.openScope(null)).read({});
  assert.deepEqual(loudResult.records.map((record) => record.taskId), ['ok']);
});
