import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { createRunStore } from '../../src/run-store/index.js';
import { runsDir } from '../../src/core/paths.js';
import { FakeClock } from './fake-clock.mjs';
import {
  BASE_TIME,
  PLUGIN_VERSION,
  captureLogger,
  isStoreError,
  localTime,
  makeRecord,
  makeRoot,
  runFile,
  writeRunLines,
} from './helpers.mjs';

test('B06 分页: limit/offset/hasMore 跨天连续', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(localTime(2026, 11, 20, 12));
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  for (const taskId of ['a1', 'a2', 'a3']) {
    await scope.append({ taskId, result: 'executed' });
  }
  clock.set(localTime(2026, 11, 21, 12));
  for (const taskId of ['b1', 'b2']) {
    await scope.append({ taskId, result: 'executed' });
  }

  const page1 = await scope.read({ limit: 2 });
  assert.deepEqual(
    page1.records.map((record) => record.taskId),
    ['b2', 'b1'],
  );
  assert.equal(page1.hasMore, true);

  const page2 = await scope.read({ limit: 2, offset: 2 });
  assert.deepEqual(
    page2.records.map((record) => record.taskId),
    ['a3', 'a2'],
  );
  assert.equal(page2.hasMore, true);

  const page3 = await scope.read({ limit: 2, offset: 4 });
  assert.deepEqual(
    page3.records.map((record) => record.taskId),
    ['a1'],
  );
  assert.equal(page3.hasMore, false);

  const past = await scope.read({ limit: 2, offset: 99 });
  assert.deepEqual(past, { records: [], hasMore: false });
});

test('B06 过滤: taskId/result/from/to 及组合（含边界）', async (t) => {
  const root = await makeRoot(t);
  const start = localTime(2026, 11, 21, 10);
  const clock = new FakeClock(start);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  clock.set(start);
  await scope.append({ taskId: 't1', result: 'executed' });
  clock.set(start + 5 * 60_000);
  await scope.append({ taskId: 't2', result: 'error' });
  clock.set(start + 10 * 60_000);
  await scope.append({ taskId: 't1', result: 'error' });
  clock.set(start + 15 * 60_000);
  await scope.append({ taskId: 't2', result: 'executed' });
  clock.set(start + 20 * 60_000);
  await scope.append({ taskId: 't3', result: 'skipped' });

  const ids = async (options) =>
    (await scope.read(options)).records.map((record) => record.taskId);

  assert.deepEqual(await ids({ taskId: 't1' }), ['t1', 't1']);
  assert.deepEqual(await ids({ taskId: 't2' }), ['t2', 't2']);
  assert.deepEqual(await ids({ result: 'error' }), ['t1', 't2']);
  assert.deepEqual(await ids({ taskId: 't1', result: 'error' }), ['t1']);
  assert.deepEqual(await ids({ taskId: 't2', result: 'error' }), ['t2']);
  assert.deepEqual(await ids({ taskId: 't3', result: 'error' }), []);

  // from/to 含边界
  assert.deepEqual(
    await ids({ from: start + 5 * 60_000, to: start + 15 * 60_000 }),
    ['t2', 't1', 't2'],
  );
  assert.deepEqual(await ids({ from: start + 15 * 60_000 }), ['t3', 't2']);
  assert.deepEqual(await ids({ to: start }), ['t1']);
  assert.deepEqual(await ids({ from: start, to: start }), ['t1']);
  assert.deepEqual(await ids({ from: start + 10 * 60_000, taskId: 't2' }), ['t2']);

  const limited = await scope.read({ taskId: 't2', limit: 1 });
  assert.deepEqual(
    limited.records.map((record) => record.taskId),
    ['t2'],
  );
  assert.equal(limited.hasMore, true);
});

test('B06 过滤: simulated=true/false（0.2.0 旧记录按 detail.simulated 兼容提升）', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  // 直接写盘：两条真实（一条带显式 false）、两条模拟（legacy 是 0.2.0 形状，只有 detail.simulated）。
  await writeRunLines(root, '2026-11-21', [
    makeRecord({ time: BASE_TIME, taskId: 'real-1', simulated: false }),
    makeRecord({ time: BASE_TIME + 1_000, taskId: 'sim-1', simulated: true }),
    makeRecord({
      time: BASE_TIME + 2_000,
      taskId: 'sim-2',
      result: 'skipped',
      simulated: true,
    }),
    makeRecord({
      time: BASE_TIME + 3_000,
      taskId: 'legacy',
      detail: { simulated: true, simulationId: 'sim-old' },
    }),
  ]);

  const ids = async (options) =>
    (await scope.read(options)).records.map((record) => record.taskId);

  assert.deepEqual(await ids({ simulated: true }), ['legacy', 'sim-2', 'sim-1']);
  assert.deepEqual(await ids({ simulated: false }), ['real-1']);
  assert.deepEqual(await ids({ simulated: true, result: 'skipped' }), ['sim-2']);

  // 旧记录读取时在内存补出顶层 simulated（磁盘不变），工具/GUI 看到一致形状。
  const legacyPage = await scope.read({ taskId: 'legacy' });
  assert.equal(legacyPage.records[0].simulated, true);
  const onDisk = JSON.parse(
    (await readFile(runFile(root, '2026-11-21'), 'utf8')).trim().split('\n')[3],
  );
  assert.equal('simulated' in onDisk, false, '兼容只发生在读取侧，不回写磁盘');

  // 分页在过滤后计算：limit=1 只取过滤后的第一条，hasMore 反映剩余。
  const firstSim = await scope.read({ simulated: true, limit: 1 });
  assert.deepEqual(firstSim.records.map((record) => record.taskId), ['legacy']);
  assert.equal(firstSim.hasMore, true);
  const secondSim = await scope.read({ simulated: true, limit: 1, offset: 1 });
  assert.deepEqual(secondSim.records.map((record) => record.taskId), ['sim-2']);
  assert.equal(secondSim.hasMore, true);
});

test('B06 读取容错: 坏行、坏形状、坏文件跳过并 log，不影响其他记录', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const { entries, logger } = captureLogger();
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const today = '2026-11-21';
  const yesterday = '2026-11-20';
  const twoDaysAgo = '2026-11-19';

  await writeRunLines(root, today, [
    makeRecord({ time: BASE_TIME + 1, taskId: 'r1' }),
    '{ 这不是 JSON',
    makeRecord({ time: BASE_TIME + 2, taskId: 'r2' }),
    { time: 'not-a-number', taskId: 'bad-shape', result: 'executed' },
    null,
    '[1,2,3]',
    '',
    makeRecord({ time: BASE_TIME + 3, taskId: 'r3' }),
  ]);
  // 整个文件读取失败（同名目录）→ 跳过该日期，继续读更旧文件
  await mkdir(runFile(root, yesterday), { recursive: true });
  await writeRunLines(root, twoDaysAgo, [
    makeRecord({ time: BASE_TIME - 2 * 86_400_000, taskId: 'old' }),
  ]);

  const { records, hasMore } = await scope.read();
  assert.equal(hasMore, false);
  assert.deepEqual(
    records.map((record) => record.taskId),
    ['r3', 'r2', 'r1', 'old'],
  );

  const warnings = entries.filter(([level]) => level === 'warn');
  assert.ok(warnings.length >= 1, '坏行/坏文件应写 warn 日志');

  // 只有 2026-11-20 的文件是坏的；其他记录完整
  const limited = await scope.read({ limit: 2 });
  assert.deepEqual(
    limited.records.map((record) => record.taskId),
    ['r3', 'r2'],
  );
  assert.equal(limited.hasMore, true);
});

test('B06 读取容错: runs 目录不存在时 read 返回空', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await rm(runsDir(root, null), { recursive: true, force: true });
  assert.deepEqual(await scope.read(), { records: [], hasMore: false });
});

test('B06 limit/offset 边界: clamp、取整、超范围', async (t) => {
  const root = await makeRoot(t);
  const today = '2026-11-21';
  const records = Array.from({ length: 505 }, (_, index) =>
    makeRecord({
      time: BASE_TIME + index,
      taskId: `task-${index}`,
      result: index % 2 === 0 ? 'executed' : 'error',
    }),
  );
  await writeRunLines(root, today, records);

  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  const defaultPage = await scope.read();
  assert.equal(defaultPage.records.length, 50);
  assert.equal(defaultPage.hasMore, true);
  assert.equal(defaultPage.records[0].time, BASE_TIME + 504);

  const huge = await scope.read({ limit: 1_000 });
  assert.equal(huge.records.length, 500);
  assert.equal(huge.hasMore, true);
  assert.equal(huge.records[0].time, BASE_TIME + 504);
  assert.equal(huge.records[499].time, BASE_TIME + 5);

  for (const limit of [0, -10, 1.9]) {
    const page = await scope.read({ limit });
    assert.equal(page.records.length, 1, `limit=${limit} 应 clamp/取整为 1`);
    assert.equal(page.hasMore, true);
  }

  const offsetNegative = await scope.read({ limit: 2, offset: -5 });
  assert.deepEqual(
    offsetNegative.records.map((record) => record.time),
    [BASE_TIME + 504, BASE_TIME + 503],
  );

  const offsetFractional = await scope.read({ limit: 2, offset: 1.9 });
  assert.deepEqual(
    offsetFractional.records.map((record) => record.time),
    [BASE_TIME + 503, BASE_TIME + 502],
  );

  const tail = await scope.read({ limit: 50, offset: 504 });
  assert.deepEqual(
    tail.records.map((record) => record.time),
    [BASE_TIME],
  );
  assert.equal(tail.hasMore, false);

  const outOfRange = await scope.read({ limit: 10, offset: 505 });
  assert.deepEqual(outOfRange, { records: [], hasMore: false });

  // 非法参数
  for (const options of [
    null,
    'options',
    { limit: '5' },
    { limit: Number.NaN },
    { offset: '1' },
    { offset: Number.NaN },
    { from: 'x' },
    { to: {} },
    { from: Number.MAX_VALUE },
    { to: -Number.MAX_VALUE },
    { taskId: 1 },
    { result: false },
    { simulated: 'yes' },
    { simulated: 1 },
  ]) {
    await assert.rejects(
      scope.read(options),
      (error) => isStoreError(error, 'invalid-input'),
      `应拒绝 ${JSON.stringify(options)}`,
    );
  }
});

test('B06: from > to 返回空且不抛错', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);
  await scope.append({ taskId: 't', result: 'executed' });

  assert.deepEqual(await scope.read({ from: BASE_TIME + 1, to: BASE_TIME - 1 }), {
    records: [],
    hasMore: false,
  });
  assert.deepEqual(await scope.read({ from: BASE_TIME, to: BASE_TIME - 1 }), {
    records: [],
    hasMore: false,
  });
  assert.equal((await scope.read({ from: BASE_TIME, to: BASE_TIME })).records.length, 1);
});

test('B06 日期窗口: from/to 极值 → invalid-input（不抛裸 TypeError）', async (t) => {
  const root = await makeRoot(t);
  const store = createRunStore({
    root,
    clock: new FakeClock(BASE_TIME),
    pluginVersion: PLUGIN_VERSION,
  });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  for (const value of [8.64e15, -8.64e15]) {
    await assert.rejects(scope.read({ from: value }), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    await assert.rejects(scope.read({ to: value }), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B06 日期窗口: 与保留窗口交集为空返回空页，越界 from/to 被 clamp', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(localTime(2026, 11, 21, 12));
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);
  await scope.append({ taskId: 'now', result: 'executed' });

  const future = localTime(2026, 11, 22, 12);
  const past = localTime(2026, 10, 1, 12);
  assert.deepEqual(await scope.read({ from: future }), { records: [], hasMore: false });
  assert.deepEqual(await scope.read({ to: past }), { records: [], hasMore: false });

  const tooOld = localTime(2026, 1, 1, 12);
  const tooNew = localTime(2027, 1, 1, 12);
  assert.equal((await scope.read({ from: tooOld })).records.length, 1, 'from 应 clamp 到窗口下界');
  assert.equal((await scope.read({ to: tooNew })).records.length, 1, 'to 应 clamp 到今天');
});

test('B06 读取容错: 坏文件跳过并记录具体 warn（含文件名）', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(localTime(2026, 11, 21, 12));
  const logs = captureLogger();
  const store = createRunStore({
    root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger: logs.logger,
  });
  t.after(() => store.close());

  const badFile = runFile(root, '2026-11-20');
  await mkdir(badFile, { recursive: true }); // 同名目录 → 读取必然 EISDIR
  await writeRunLines(root, '2026-11-21', [makeRecord({ taskId: 'ok' })]);

  const result = await (await store.openScope(null)).read({});
  assert.deepEqual(result.records.map((record) => record.taskId), ['ok']);
  assert.ok(
    logs.entries.some(
      (entry) =>
        entry[0] === 'warn' &&
        String(entry[1]).includes('跳过无法读取的执行记录文件') &&
        entry[2] === badFile,
    ),
    '坏文件 warn 必须带具体文件名',
  );
});

test('B06 §4.5: 显式 to 不压到今天（时钟回拨后仍能读到未来日期记录）', async (t) => {
  const root = await makeRoot(t);
  const clock = new FakeClock(BASE_TIME);
  const store = createRunStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  t.after(() => store.close());
  const scope = await store.openScope(null);

  await scope.append({ taskId: 'recorded-today', result: 'executed' });
  await scope.flush();

  // 回拨一天：记录文件属于"未来日期"（保留但不该被隐藏）
  clock.set(BASE_TIME - 24 * 60 * 60 * 1000);
  const page = await scope.read({ to: BASE_TIME + 3 * 24 * 60 * 60 * 1000 });
  assert.deepEqual(
    page.records.map((record) => record.taskId),
    ['recorded-today'],
    '显式 to 覆盖未来日期时应能读到记录',
  );
});
