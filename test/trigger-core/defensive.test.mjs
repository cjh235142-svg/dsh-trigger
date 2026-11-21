import test from 'node:test';
import assert from 'node:assert/strict';

import { createTriggerManager } from '../../src/trigger-core/index.js';
import { createTriggerContext } from '../../src/trigger-core/context.js';
import { TriggerCoreError } from '../../src/trigger-core/errors.js';
import {
  makeClock,
  makeLogger,
  makeManager,
  makeSendTrigger,
  makeTask,
  makeTaskStorage,
  makeTimer,
  makeTrigger,
} from './helpers.mjs';

/**
 * 所有级别都抛错的 logger，用于验证「日志失败不能破坏 no-throw 契约」。
 */
function makeThrowingLogger() {
  const boom = new Error('logger boom');
  const fail = () => {
    throw boom;
  };
  return {
    logger: { debug: fail, info: fail, warn: fail, error: fail },
    boom,
  };
}

test('B10 defensive: logger 抛错时 runtime 方法仍不抛错（close 也不例外）', () => {
  const { logger } = makeThrowingLogger();
  const { manager, taskStorage } = makeManager({ logger });
  const trigger = makeTrigger({ types: ['at'] });
  manager.register(trigger);

  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);

  assert.doesNotThrow(() => manager.listenTask(task));
  assert.doesNotThrow(() => manager.listenTask(makeTask({ taskId: 'x', triggerType: 'unknown' })));
  assert.doesNotThrow(() => manager.listenTask(null));
  assert.doesNotThrow(() => manager.removeTask(makeTask({ taskId: 'x', triggerType: 'unknown' })));
  assert.doesNotThrow(() => manager.updateTask('missing'));
  assert.doesNotThrow(() => manager.updateTask('t1'));
  assert.doesNotThrow(() => manager.listenAll());
  assert.doesNotThrow(() => manager.close());
  assert.doesNotThrow(() => manager.close());
});

test('B10 defensive: trigger 缺 listen/remove 方法时只 log，不抛错', () => {
  const { manager, log } = makeManager();
  const incomplete = {
    getSupportTriggerType: () => ['at'],
    validateConfig() {},
  };
  manager.register(incomplete);

  const task = makeTask({ taskId: 't1' });

  assert.doesNotThrow(() => manager.listenTask(task));
  assert.doesNotThrow(() => manager.removeTask(task));
  assert.equal(log.errors().length, 2);
  assert.match(log.text('error'), /listenTask 失败/);
  assert.match(log.text('error'), /remove 失败/);
});

test('B10 defensive: updateTask 读取 B09 抛错只 log，不向 B16 抛出', () => {
  const boom = new Error('read boom');
  const taskStorage = makeTaskStorage({ getByIdError: boom });
  const { manager, log } = makeManager({ taskStorage });

  assert.doesNotThrow(() => manager.updateTask('t1'));

  assert.equal(taskStorage.calls.filter((call) => call.op === 'getTaskById').length, 1);
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 defensive: updateTask 清理旧槽时 timer.hasTask 抛错，仍继续读任务并 listen', () => {
  const boom = new Error('hasTask boom');
  let shouldFail = false;
  const timer = makeTimer({
    onHasTask() {
      if (shouldFail) {
        throw boom;
      }
    },
  });
  const taskStorage = makeTaskStorage();
  const log = makeLogger();
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock: makeClock(10_000),
    random: () => 0.5,
    timeZone: 'Asia/Shanghai',
    logger: log.logger,
    sendTrigger: makeSendTrigger(),
  });
  const trigger = makeTrigger({ types: ['at'], onListen() {} });
  manager.register(trigger);

  taskStorage.putTask(makeTask({ taskId: 't1', version: 2 }));
  shouldFail = true;

  assert.doesNotThrow(() => manager.updateTask('t1'));

  assert.equal(taskStorage.calls.some((call) => call.op === 'getTaskById'), true);
  assert.equal(trigger.calls.listen.length, 1, '清槽失败不能阻止按新 Task 重建');
  assert.ok(log.errors().some((entry) => entry.args.includes(boom)));
});

test('B10 defensive: listenAll 跳过迭代器中的非法 task，继续处理其它任务', () => {
  const taskStorage = makeTaskStorage();
  taskStorage.setTasks(null, [null, 42, makeTask({ taskId: 'g1' })]);

  const { manager, log } = makeManager({ taskStorage });
  const trigger = makeTrigger();
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId),
    ['g1'],
  );
  assert.equal(log.errors().length, 2);
  assert.match(log.text('error'), /非法 task/);
});

test('B10 defensive: listenAll 单个任务 available getter 抛错，不影响同 scope 后续任务', () => {
  const boom = new Error('available boom');
  const badTask = {
    taskId: 'bad',
    get available() {
      throw boom;
    },
    config: { triggerType: 'at' },
    version: 1,
  };
  const goodTask = makeTask({ taskId: 'g1' });
  const taskStorage = makeTaskStorage();
  taskStorage.setTasks(null, [badTask, goodTask]);

  const { manager, log } = makeManager({ taskStorage });
  const trigger = makeTrigger();
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId),
    ['g1'],
  );
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 defensive: listenAll 中 listSessions 返回不可迭代值 → global 仍然遍历', () => {
  const taskStorage = makeTaskStorage();
  taskStorage.setTasks(null, [makeTask({ taskId: 'g1' })]);
  taskStorage.listSessions = () => 42;

  const { manager, log } = makeManager({ taskStorage });
  const trigger = makeTrigger();
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId),
    ['g1'],
  );
  assert.equal(log.errors().length, 1);
});

test('B10 defensive: register 时 getSupportTriggerType 抛非 Error 值也能包装成 invalid-input', () => {
  const { manager } = makeManager();
  const trigger = {
    getSupportTriggerType() {
      throw 'plain boom';
    },
  };

  assert.throws(
    () => manager.register(trigger),
    (error) =>
      error instanceof TriggerCoreError &&
      error.code === 'invalid-input' &&
      error.message.includes('plain boom'),
  );
});

test('B10 defensive: logger 缺级别时 createTriggerContext 用 noop 补齐', () => {
  const ctx = createTriggerContext({
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(),
    sendTrigger: makeSendTrigger(),
    logger: {},
  });

  for (const level of ['debug', 'info', 'warn', 'error']) {
    assert.equal(typeof ctx.logger[level], 'function');
    assert.doesNotThrow(() => ctx.logger[level]('noop'));
  }
});

test('B10 defensive: sendTrigger 与 logger 同时抛错，ctx.sendTrigger 仍不抛错', () => {
  const { logger } = makeThrowingLogger();
  const sendTrigger = makeSendTrigger({ error: new Error('queue full') });
  const ctx = createTriggerContext({
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(),
    sendTrigger,
    logger,
  });

  assert.doesNotThrow(() => ctx.sendTrigger({ opt: 'trigger', taskId: 't1' }));
  assert.deepEqual(sendTrigger.messages, []);
});
