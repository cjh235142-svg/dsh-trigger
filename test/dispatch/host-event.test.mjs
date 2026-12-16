/**
 * B15 出站宿主事件 + 入站 event.* 变量传递。
 *
 * 先于实现编写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  makeDispatcher,
  makeClock,
  makeLogger,
  makeRealExecutor,
  makeTask,
  makeTaskStorage,
  makeTriggerMessage,
} from './helpers.mjs';

test('host-event: 任务成功后按序 emit dsh-trigger.out/*，并写入记录', async () => {
  const calls = [];
  const deps = makeDispatcher({
    emitHostEvent: (name, data) => calls.push({ name, data }),
  });
  deps.taskStorage.add(makeTask({
    action: () => ({
      changes: new Map(),
      events: [],
      prompts: [],
      hostEvents: [
        { name: 'dsh-trigger.out/a', data: { ok: true } },
        { name: 'dsh-trigger.out/b', data: 2 },
      ],
    }),
  }));

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    'ok',
  );
  assert.deepEqual(calls, [
    { name: 'dsh-trigger.out/a', data: { ok: true } },
    { name: 'dsh-trigger.out/b', data: 2 },
  ]);
  const [record] = deps.runStore.recordsFor('sess-1');
  assert.deepEqual(record.detail.hostEvents, ['dsh-trigger.out/a', 'dsh-trigger.out/b']);
});

test('host-event: emit 抛错只 log，任务仍 ok', async () => {
  const deps = makeDispatcher({
    emitHostEvent: () => {
      throw new Error('listener boom');
    },
  });
  deps.taskStorage.add(makeTask({
    action: () => ({
      changes: new Map(),
      events: [],
      prompts: [],
      hostEvents: [{ name: 'dsh-trigger.out/a', data: 1 }],
    }),
  }));

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    'ok',
  );
  assert.equal(deps.log.errors().length >= 1, true);
});

test('host-event: 字符串 data 原样传给宿主监听器', async () => {
  const calls = [];
  const deps = makeDispatcher({
    emitHostEvent: (name, data) => calls.push({ name, data }),
  });
  deps.taskStorage.add(makeTask({
    action: () => ({
      changes: new Map(),
      events: [],
      prompts: [],
      hostEvents: [{ name: 'dsh-trigger.out/x', data: '{"ok":true}' }],
    }),
  }));

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    'ok',
  );
  assert.deepEqual(calls, [{ name: 'dsh-trigger.out/x', data: '{"ok":true}' }]);
});

test('host-event: 根事件候选拿到 vars；嵌套派生任务不拿', async () => {
  const deps = makeDispatcher();
  const vars = new Map([['event.ok', true]]);

  const a = makeTask({
    taskId: 'a',
    triggerEvents: ['dsh-trigger.in/foo'],
    action: (ctx) => {
      assert.equal(ctx.vars, vars);
      return { changes: new Map(), events: ['dsh-trigger.in/bar'], prompts: [] };
    },
  });
  const b = makeTask({
    taskId: 'b',
    triggerEvents: ['dsh-trigger.in/bar'],
    action: (ctx) => {
      assert.equal(ctx.vars, null);
      return { changes: new Map(), events: [], prompts: [] };
    },
  });
  deps.taskStorage.add(a);
  deps.taskStorage.add(b);

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({
      eventName: 'dsh-trigger.in/foo',
      vars,
    })),
    'ok',
  );
  assert.equal(deps.actionExecutor.actionCalls.length, 2);
});

test('host-event: 根事件候选的 filter 预检查也能读 event.*', async () => {
  const deps = makeDispatcher();
  const vars = new Map([['event.ok', true]]);
  const task = makeTask({
    taskId: 'filtered',
    triggerEvents: ['dsh-trigger.in/foo'],
    filter: (ctx) => ctx.vars?.get('event.ok') === true,
    action: () => ({ changes: new Map(), events: [], prompts: [] }),
  });
  deps.taskStorage.add(task);

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({
      eventName: 'dsh-trigger.in/foo',
      vars,
    })),
    'ok',
  );
  assert.equal(deps.actionExecutor.filterCalls.length >= 1, true);
  assert.equal(deps.actionExecutor.filterCalls[0].options.vars, vars);
  assert.equal(deps.actionExecutor.actionCalls.length, 1);
});

test('host-event: 真实 B14 的 sendHostEvent 经 B15 发出', async () => {
  const taskStorage = makeTaskStorage();
  const clock = makeClock();
  const log = makeLogger();
  const { executor, engine } = makeRealExecutor({
    taskStorage,
    clock,
    logger: log.logger,
  });
  const calls = [];
  const deps = makeDispatcher({
    taskStorage,
    actionExecutor: executor,
    clock,
    logger: log.logger,
    emitHostEvent: (name, data) => calls.push({ name, data }),
  });
  taskStorage.add(makeTask({
    action: engine.compile('sendHostEvent("deploy.done", 1)', { mode: 'action' }),
  }));

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    'ok',
  );
  assert.deepEqual(calls, [{ name: 'dsh-trigger.out/deploy.done', data: 1 }]);
});
