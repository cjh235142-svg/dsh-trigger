import test from 'node:test';
import assert from 'node:assert/strict';

import { createEvalContext } from '../../src/action-exec/context.js';
import {
  assertInvalidInput,
  makeClock,
  makeEvalContext,
  makeLogger,
  makeExecutor,
  makeTask,
  makeTaskStorage,
} from './helpers.mjs';

test('getVar：pending → probe.* → 任务字段 → state → session/global → time.* → None', () => {
  const taskStorage = makeTaskStorage();
  taskStorage.seed('sess-1/x', 'stored-session');
  taskStorage.seed('global/x', 'stored-global');
  taskStorage.seed('sess-1/probe.kind', 'shadowed-by-probe-layer');
  taskStorage.seed('sess-1/executedToday', 99);
  taskStorage.seed('sess-2/other', 'other-session');

  const task = makeTask({
    name: '晨间提醒',
    state: { executedToday: 2, executedTotal: 5, lastActionTime: 123 },
  });
  const { context } = makeEvalContext({
    task,
    taskStorage,
    probe: { kind: 'shell', ok: true },
    triggerEvent: 'global/weather.rain',
  });

  // session 变量优先于 global
  assert.equal(context.getVar('x'), 'stored-session');
  assert.equal(context.getVar('global/x'), 'stored-global');
  // 读取不受作用域限制
  assert.equal(context.getVar('sess-2/other'), 'other-session');

  // probe.* 遮蔽同名存储变量；缺字段 → None
  assert.equal(context.getVar('probe.kind'), 'shell');
  assert.equal(context.getVar('probe.ok'), true);
  assert.equal(context.getVar('probe.stdout'), null);
  assert.equal(context.getVar('probe.noSuchField'), null);

  // 任务字段
  assert.equal(context.getVar('taskId'), 'task-1');
  assert.equal(context.getVar('sessionId'), 'sess-1');
  assert.equal(context.getVar('taskName'), '晨间提醒');
  assert.equal(context.getVar('triggerEvent'), 'global/weather.rain');

  // 任务状态（先于 session/global 存储层）
  assert.equal(context.getVar('executedToday'), 2);
  assert.equal(context.getVar('executedTotal'), 5);
  assert.equal(context.getVar('lastActionTime'), 123);

  // time.* / sys / 未命中
  assert.equal(context.getVar('time.hour'), 9);
  assert.equal(context.getVar('time.date'), '2026-02-15');
  assert.equal(context.getVar('sys/time.hour'), null);
  assert.equal(context.getVar('sys/whatever'), null);
  assert.equal(context.getVar('missing'), undefined);

  // pending changes 优先（read-your-writes）
  context.setVar('x', 'pending');
  assert.equal(context.getVar('x'), 'pending');
  assert.equal(context.getVar('global/x'), 'stored-global');
});

test('getVar：无 probe 时 probe.* 一律 None（不落回存储层）', () => {
  const taskStorage = makeTaskStorage();
  taskStorage.seed('sess-1/probe.kind', 'stored');
  const { context } = makeEvalContext({ taskStorage });

  assert.equal(context.getVar('probe.kind'), null);
  assert.equal(context.getVar('probe.stdout'), null);
});

test('getVar：全局任务 sessionId/taskName/triggerEvent 缺省为 None', () => {
  const taskStorage = makeTaskStorage();
  taskStorage.seed('global/g', 7);
  const { context } = makeEvalContext({
    task: makeTask({ sessionId: null }),
    taskStorage,
  });

  assert.equal(context.getVar('sessionId'), null);
  assert.equal(context.getVar('taskName'), null);
  assert.equal(context.getVar('triggerEvent'), null);
  assert.equal(context.getVar('g'), 7);
});

test('getVar：无 state 时三个状态字段为 None', () => {
  const { context } = makeEvalContext();
  assert.equal(context.getVar('executedToday'), null);
  assert.equal(context.getVar('executedTotal'), null);
  assert.equal(context.getVar('lastActionTime'), null);
});

test('getVar：非法/空变量名返回 undefined', () => {
  const { context } = makeEvalContext();
  assert.equal(context.getVar(''), undefined);
  assert.equal(context.getVar(null), undefined);
});

test('setVar：裸名写任务作用域，只进 changes 不写 B09', () => {
  const taskStorage = makeTaskStorage();
  const { context, changes } = makeEvalContext({ taskStorage });

  context.setVar('v', 1);
  assert.deepEqual([...changes], [['sess-1/v', 1]]);
  assert.equal(taskStorage.vars.size, 0);

  context.setVar('v', null); // null = 删除（仍在 changes 里标记）
  assert.deepEqual([...changes], [['sess-1/v', null]]);
});

test('setVar：带前缀写自己会话 / global（全局任务），越权与 sys 拒绝', () => {
  const session = makeEvalContext();
  session.context.setVar('sess-1/v', 2);
  assert.deepEqual([...session.changes], [['sess-1/v', 2]]);
  assertInvalidInput(() => session.context.setVar('global/v', 2));
  assertInvalidInput(() => session.context.setVar('sess-2/v', 2));
  assertInvalidInput(() => session.context.setVar('sys/v', 2));

  const global = makeEvalContext({ task: makeTask({ sessionId: null }) });
  global.context.setVar('v', 1);
  global.context.setVar('global/g', 2);
  global.context.setVar('sess-9/x', 3);
  assert.deepEqual([...global.changes], [
    ['global/v', 1],
    ['global/g', 2],
    ['sess-9/x', 3],
  ]);
});

test('setVar：任务作用域只读名与 time.* 拒绝', () => {
  const { context } = makeEvalContext();
  const readonly = [
    'taskId',
    'sessionId',
    'taskName',
    'triggerEvent',
    'executedToday',
    'executedTotal',
    'lastActionTime',
    'probe.kind',
    'probe.stdout',
    'probe.noSuchField',
    'time.hour',
    'time.isWorkday',
    'time.whatever',
  ];
  for (const name of readonly) {
    assertInvalidInput(() => context.setVar(name, 1), name);
  }
});

test('setVar：只允许标量，其余 invalid-input', () => {
  const { context } = makeEvalContext();
  for (const value of [undefined, [], {}, new Date(0), Number.NaN, Infinity, -Infinity]) {
    assertInvalidInput(() => context.setVar('v', value), String(value));
  }

  for (const value of [null, true, false, 0, -1.5, '', 'text']) {
    assert.doesNotThrow(() => context.setVar('v', value));
  }
});

test('setVar：同名覆盖与裸名/完整名共享同一 changes 条目', () => {
  const { context, changes } = makeEvalContext({ task: makeTask({ sessionId: null }) });

  context.setVar('v', 1);
  assert.equal(context.getVar('v'), 1);
  assert.equal(context.getVar('global/v'), 1);

  context.setVar('global/v', 2);
  assert.equal(context.getVar('v'), 2);
  assert.deepEqual([...changes], [['global/v', 2]]);
});

test('getVar：裸名只解析任务作用域（不跨到别的会话）', () => {
  const { context } = makeEvalContext({ task: makeTask({ sessionId: null }) });
  context.setVar('sess-9/x', 1);

  assert.equal(context.getVar('x'), undefined);
  assert.equal(context.getVar('sess-9/x'), 1);
});

test('context 隔离：两次 createContext 的 changes/events/prompts 互不串', () => {
  const { executor } = makeExecutor();
  const first = executor.createContext({ task: makeTask() });
  const second = executor.createContext({ task: makeTask() });

  first.context.setVar('v', 1);
  first.events.push('sess-1/evt');
  first.prompts.push('hi');

  assert.equal(first.changes.size, 1);
  assert.equal(second.changes.size, 0);
  assert.deepEqual(second.events, []);
  assert.deepEqual(second.prompts, []);
  assert.notEqual(first.changes, second.changes);
  assert.notEqual(first.events, second.events);
  assert.notEqual(first.prompts, second.prompts);
});

test('time.* 快照在整轮内不变（时钟推进不影响已建 context）', () => {
  const clock = makeClock(Date.UTC(2026, 1, 15, 1, 0, 0));
  const { executor } = makeExecutor({ clock });
  const { context } = executor.createContext({ task: makeTask() });

  assert.equal(context.getVar('time.hour'), 9);
  clock.set(Date.UTC(2026, 1, 15, 12, 0, 0)); // 上海 20:00
  assert.equal(context.getVar('time.hour'), 9);
  assert.equal(context.getVar('time.slot'), 'work_morning');
});

test('createEvalContext：非法 task 抛 invalid-input', () => {
  assertInvalidInput(() => createEvalContext({}));
  assertInvalidInput(() => createEvalContext({ task: {} }));
  assertInvalidInput(() =>
    createEvalContext({ task: { taskId: 't', sessionId: 42, config: {} } }));
});

test('B14 context: time.未知字段 → None；无 timeSnapshot 时 time.* → None', () => {
  const task = makeTask();
  const { context } = makeEvalContext({ task });
  assert.equal(context.getVar('time.zzz'), null);
  assert.equal(context.getVar('time.hour'), 9);

  // 直接构造（helper 会把 null 当"未提供"补默认快照）
  const noSnapshot = createEvalContext({
    task,
    timeSnapshot: null,
    taskStorage: makeTaskStorage(),
    poolStore: { draw: () => [] },
    expressionEngine: { evaluate: () => undefined, render: () => '' },
    logger: makeLogger().logger,
  }).context;
  assert.equal(noSnapshot.getVar('time.hour'), null);
  assert.equal(noSnapshot.getVar('time.zzz'), null);
});

test('B14 context: setVar 空名/非字符串名/非法目标 → invalid-input', () => {
  const { context } = makeEvalContext();
  for (const name of ['', null, 42, 'bad name', 'a..b']) {
    assert.throws(
      () => context.setVar(name, 1),
      (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
      `应拒绝 ${String(name)}`,
    );
  }
});
