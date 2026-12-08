import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { createStateStore } from '../../src/state-store/index.js';
import { dayFileName, stateDir } from '../../src/core/paths.js';
import {
  PLUGIN_VERSION,
  TestClock,
  exists,
  localTime,
  makeRecord,
  makeState,
  makeTempRoot,
  readLines,
  readRecords,
  recordingLogger,
  silentLogger,
  writeDayFile,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

/**
 * @param {string} root
 * @param {TestClock} clock
 */
function newStore(root, clock) {
  return createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION, logger: silentLogger() });
}

// §3.8-5 tombstone 在同一文件内的两种顺序：后写覆盖前写。
test('state-store replay: 同一文件内 tombstone 与 state 后写覆盖前写', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));

  await writeDayFile(root, 'deleted-last', '2026-11-21', [
    makeRecord({
      time: localTime(2026, 11, 21, 8),
      taskId: 'task-a',
      state: makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }),
    }),
    makeRecord({ time: localTime(2026, 11, 21, 9), taskId: 'task-a', deleted: true }),
  ]);
  await writeDayFile(root, 'deleted-first', '2026-11-21', [
    makeRecord({ time: localTime(2026, 11, 21, 8), taskId: 'task-a', deleted: true }),
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'task-a',
      state: makeState({ executedToday: 1, executedTotal: 3, lastActionTime: 3 }),
    }),
  ]);

  const store = newStore(root, clock);
  const deletedLast = await store.openScope('deleted-last');
  assert.equal(deletedLast.getState('task-a'), undefined);
  const deletedFirst = await store.openScope('deleted-first');
  assert.deepEqual(deletedFirst.getState('task-a'), makeState({
    executedToday: 1,
    executedTotal: 3,
    lastActionTime: 3,
  }));
  await store.close();
});

// 新日期优先占位：旧日期的 tombstone 不能删掉新日期里的状态。
test('state-store replay: 新日期优先，旧日期的 tombstone 不生效', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  await writeDayFile(root, 's', '2026-11-20', [
    makeRecord({ time: localTime(2026, 11, 20, 9), taskId: 'task-a', deleted: true }),
  ]);
  await writeDayFile(root, 's', '2026-11-21', [
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'task-a',
      state: makeState({ executedToday: 3, executedTotal: 8, lastActionTime: 8 }),
    }),
  ]);

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.getState('task-a'), makeState({
    executedToday: 3,
    executedTotal: 8,
    lastActionTime: 8,
  }));
  await store.close();
});

// 未来记录（时钟回拨）不清零；只按日期字符串比较。
test('state-store replay: 未来日期的记录不重置 executedToday', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  await writeDayFile(root, 's', '2026-11-22', [
    makeRecord({
      time: localTime(2026, 11, 22, 9),
      taskId: 'future',
      state: makeState({ executedToday: 4, executedTotal: 4, lastActionTime: 4 }),
    }),
  ]);
  await writeDayFile(root, 's', '2026-11-21', [
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'today',
      state: makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }),
    }),
  ]);

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.equal(scope.getState('future').executedToday, 4);
  assert.equal(scope.getState('today').executedToday, 2);
  await store.close();
});

// 空文件、空目录、缺失文件都能正常打开。
test('state-store replay: 空文件与无记录文件不报错', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const dir = stateDir(root, 's');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(dir, dayFileName('2026-11-21')), '');
  await fs.writeFile(path.join(dir, dayFileName('2026-11-20')), '\n\n');

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  assert.deepEqual(scope.listStates(), []);
  await store.close();
});

// §3.8-8 跨天运行（假时钟）：午夜后 executedToday=0，下一次写落新日期文件。
test('state-store §3.8-8: 跨天运行清零日字段并写入新日期文件', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 23, 59, 0));
  const dayOne = localTime(2026, 11, 21, 23, 59, 0);
  const dayTwo = localTime(2026, 11, 22, 0, 0, 1);

  // 先放一个窗口外的旧文件，验证跨天时也会 prune。
  await writeDayFile(root, 's', '2026-11-14', [
    makeRecord({
      time: localTime(2026, 11, 14, 9),
      taskId: 'ancient',
      state: makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }),
    }),
  ]);

  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  await scope.setState('task-a', makeState({
    executedToday: 3,
    executedTotal: 3,
    lastActionTime: dayOne,
    extra: 'keep',
  }));
  await scope.setState('task-b', makeState({
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: dayOne,
  }));
  await scope.flush();

  clock.set(dayTwo);
  const afterMidnight = scope.getState('task-a');
  assert.equal(afterMidnight.executedToday, 0, '跨天清零');
  assert.equal(afterMidnight.executedTotal, 3, '累计值保留');
  assert.equal(afterMidnight.lastActionTime, dayOne, '最后动作时间保留');
  assert.equal(afterMidnight.extra, 'keep', '额外字段保留');
  assert.equal(scope.getState('task-b').executedToday, 0);

  await scope.setState('task-a', makeState({
    executedToday: 1,
    executedTotal: 4,
    lastActionTime: dayTwo,
  }));
  await scope.flush();

  // 下一次写落到新日期文件，旧日期文件不被追加。
  const dayOneFile = path.join(stateDir(root, 's'), dayFileName('2026-11-21'));
  const dayTwoFile = path.join(stateDir(root, 's'), dayFileName('2026-11-22'));
  assert.equal((await readLines(dayOneFile)).length, 2);
  const dayTwoRecords = await readRecords(dayTwoFile);
  assert.equal(dayTwoRecords.length, 1);
  assert.equal(dayTwoRecords[0].time, dayTwo);
  assert.equal(dayTwoRecords[0].state.executedTotal, 4);

  // 同一天内重复读不重复清零。
  assert.equal(scope.getState('task-a').executedToday, 1);
  assert.equal(scope.getState('task-a').executedToday, 1);

  // 跨天 prune 已删除窗口外文件（flush 等待 prune 完成）。
  assert.equal(await exists(path.join(stateDir(root, 's'), dayFileName('2026-11-14'))), false);
  await store.close();
});

// 跨天后先写下一次记录（没先读）也会清零其他任务。
test('state-store: 跨天后 setState 入口先清零其他任务', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 23, 59, 0));
  const store = newStore(root, clock);
  const scope = await store.openScope('s');
  await scope.setState('task-a', makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 1 }));
  await scope.setState('task-b', makeState({ executedToday: 5, executedTotal: 5, lastActionTime: 2 }));
  await scope.flush();

  clock.set(localTime(2026, 11, 22, 0, 0, 5));
  await scope.setState('task-b', makeState({ executedToday: 1, executedTotal: 6, lastActionTime: clock.now() }));
  await scope.flush();

  assert.equal(scope.getState('task-a').executedToday, 0, '未显式读的旧任务也应清零');
  assert.equal(scope.getState('task-a').executedTotal, 2);
  assert.equal(scope.getState('task-b').executedToday, 1);
  assert.equal(scope.getState('task-b').executedTotal, 6);
  await store.close();
});

// §3.8-9 保留清理：8 个日期文件保留 7 个；非日期文件名不删；未来日期不删。
test('state-store §3.8-9: 保留 7 天，非日期文件名不删', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const dir = stateDir(root, 's');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  for (let day = 14; day <= 21; day += 1) {
    await writeDayFile(root, 's', `2026-11-${day}`, [
      makeRecord({
        time: localTime(2026, 11, day, 9),
        taskId: `task-${day}`,
        state: makeState({ executedToday: 1, executedTotal: day, lastActionTime: day }),
      }),
    ]);
  }
  const untouched = [
    'notes.txt',
    'backup.jsonl',
    '2026-11-31.jsonl',
    '2026-13-01.jsonl',
    '.hidden',
    dayFileName('2026-11-22'),
  ];
  for (const name of untouched) {
    await fs.writeFile(path.join(dir, name), '');
  }

  const store = newStore(root, clock);
  const scope = await store.openScope('s');

  assert.equal(await exists(path.join(dir, dayFileName('2026-11-14'))), false, '今天-7 应删除');
  for (let day = 15; day <= 21; day += 1) {
    assert.equal(
      await exists(path.join(dir, dayFileName(`2026-11-${day}`))),
      true,
      `2026-11-${day} 应保留`,
    );
  }
  for (const name of untouched) {
    assert.equal(await exists(path.join(dir, name)), true, `${name} 不应删除`);
  }
  // 保留窗口外的文件先被 prune；回放只读保留窗口内的文件，所以 task-14 不加载。
  assert.equal(scope.getState('task-14'), undefined, '窗口外文件不参与回放');
  assert.equal(scope.getState('task-20').executedToday, 0, '窗口内旧日期记录仍回放并清零日字段');
  await store.close();

  const reopened = newStore(root, clock);
  const scope2 = await reopened.openScope('s');
  assert.equal(scope2.getState('task-14'), undefined, '被清理文件重启后不再回放');
  await reopened.close();
});

// 跨 scope 隔离：不同会话/global 的同名 taskId 互不影响。
test('state-store: 不同 scope 的状态互不串扰', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const store = newStore(root, clock);
  const sessionA = await store.openScope('a');
  const sessionB = await store.openScope('b');
  const global = await store.openScope(null);

  await sessionA.setState('same', makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }));
  await sessionB.setState('same', makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }));
  await global.setState('same', makeState({ executedToday: 3, executedTotal: 3, lastActionTime: 3 }));
  await store.close();

  const reopened = newStore(root, clock);
  assert.equal((await reopened.openScope('a')).getState('same').executedToday, 1);
  assert.equal((await reopened.openScope('b')).getState('same').executedToday, 2);
  assert.equal((await reopened.openScope(null)).getState('same').executedToday, 3);
  await reopened.close();
});

// §3.7 删除失败只 log：目录不可写时 prune 失败不阻塞 open，文件保留。
test('state-store §3.7: 保留清理删除失败只 log、不阻塞 open', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const oldFile = await writeDayFile(root, 's', '2026-11-14', [
    makeRecord({
      time: localTime(2026, 11, 14, 9),
      taskId: 'old',
      state: makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1 }),
    }),
  ]);
  await writeDayFile(root, 's', '2026-11-21', [
    makeRecord({
      time: localTime(2026, 11, 21, 9),
      taskId: 'today',
      state: makeState({ executedToday: 2, executedTotal: 2, lastActionTime: 2 }),
    }),
  ]);

  const records = recordingLogger();
  const store = createStateStore({
    root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger: records.logger,
  });
  const dir = stateDir(root, 's');
  await fs.chmod(dir, 0o500); // 可读可进入、不可 delete
  let scope;
  try {
    scope = await store.openScope('s');
  } finally {
    await fs.chmod(dir, 0o700);
  }

  assert.equal(scope.getState('today').executedToday, 2);
  assert.equal(scope.getState('old'), undefined, '窗口外文件不参与回放（即使 prune 删除失败）');
  assert.ok(
    records.warnings().some((entry) => String(entry.args[0]).includes('删除过期状态文件失败')),
    '删除失败应 log warn',
  );
  assert.equal(await exists(oldFile), true, '删除失败时文件保留');
  await store.close();
});

test('state-store: 单个日期文件读取失败 → openScope reject storage-error（cause 保留）', async (t) => {
  const root = await makeTempRoot(t);
  const dir = stateDir(root, 's');
  await fs.mkdir(path.join(dir, dayFileName('2026-11-21')), { recursive: true });

  const store = createStateStore({
    root,
    clock: new TestClock(localTime(2026, 11, 21, 10)),
    pluginVersion: PLUGIN_VERSION,
  });
  await assert.rejects(store.openScope('s'), (error) => {
    assert.equal(error.name, 'StoreError');
    assert.equal(error.code, 'storage-error');
    assert.ok(error.cause, 'cause 应保留底层 EISDIR');
    return true;
  });
  await store.close();
});

test('state-store: 回放跳过非对象记录与非法统计字段，好记录正常', async (t) => {
  const root = await makeTempRoot(t);
  const clock = new TestClock(localTime(2026, 11, 21, 10));
  const dir = stateDir(root, 's');
  await fs.mkdir(dir, { recursive: true });

  const at = localTime(2026, 11, 21, 9);
  const good = makeRecord({
    time: at,
    taskId: 'good',
    state: makeState({ executedToday: 2, executedTotal: 5, lastActionTime: 7 }),
  });
  const badRecords = [
    'null',
    '[]',
    '"x"',
    '42',
    JSON.stringify(
      makeRecord({
        time: at,
        taskId: 'bad-total-negative',
        state: makeState({ executedTotal: -1 }),
      }),
    ),
    JSON.stringify(
      makeRecord({
        time: at,
        taskId: 'bad-total-float',
        state: makeState({ executedTotal: 1.5 }),
      }),
    ),
    JSON.stringify(
      makeRecord({
        time: at,
        taskId: 'bad-last-action',
        state: makeState({ lastActionTime: 'yesterday' }),
      }),
    ),
  ];
  await fs.writeFile(
    path.join(dir, dayFileName('2026-11-21')),
    `${[...badRecords, JSON.stringify(good)].join('\n')}\n`,
  );

  const logs = recordingLogger();
  const store = createStateStore({
    root,
    clock,
    pluginVersion: PLUGIN_VERSION,
    logger: logs.logger,
  });
  const scope = await store.openScope('s');

  assert.equal(scope.getState('good').executedTotal, 5, '好记录正常回放');
  for (const taskId of ['bad-total-negative', 'bad-total-float', 'bad-last-action']) {
    assert.equal(scope.getState(taskId), undefined, `${taskId} 应被跳过`);
  }
  assert.ok(logs.warnings().length >= badRecords.length, '每条坏记录都应有 warn');
  await store.close();
});
