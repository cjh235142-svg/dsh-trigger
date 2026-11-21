import test from 'node:test';
import assert from 'node:assert/strict';

import { createTriggerManager } from '../../src/trigger-core/index.js';
import {
  createEventTrigger,
  createEventTriggers,
  createSystemEventBridge,
  createVariableTrigger,
  validateEventConfig,
  validateVariableConfig,
  variableTriggerEventName,
} from '../../src/trigger-event/index.js';
import { createEventTrigger as fromEventModule } from '../../src/trigger-event/event.js';
import { createSystemEventBridge as fromBridgeModule } from '../../src/trigger-event/system-bridge.js';
import { createVariableTrigger as fromVariableModule } from '../../src/trigger-event/variable.js';
import {
  makeClock,
  makeContext,
  makeLogger,
  makeSendTrigger,
  makeTask,
  makeTaskStorage,
  makeTimer,
} from './helpers.mjs';

/**
 * 用真实 B10 manager 装配 B12 两个触发器。
 *
 * @param {object} [deps]
 */
function makeManager(deps = {}) {
  const log = deps.logger ? { logger: deps.logger } : makeLogger();
  const timer = deps.timer ?? makeTimer();
  const taskStorage = deps.taskStorage ?? makeTaskStorage();
  const sendTrigger = deps.sendTrigger ?? makeSendTrigger();
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock: deps.clock ?? makeClock(),
    random: () => 0.5,
    logger: log.logger,
    sendTrigger,
  });
  for (const trigger of createEventTriggers()) {
    manager.register(trigger);
  }
  return { manager, timer, taskStorage, sendTrigger, log };
}

test('B12 index: createEventTriggers 返回冻结的 [event, variable] 两个实例', () => {
  const triggers = createEventTriggers();

  assert.equal(Array.isArray(triggers), true);
  assert.equal(Object.isFrozen(triggers), true);
  assert.equal(triggers.length, 2);
  assert.deepEqual(
    triggers.map((trigger) => trigger.getSupportTriggerType()).flat().sort(),
    ['event', 'variable'],
  );

  // 每次调用都是新实例，B10 register 不会因为复用实例而互相影响。
  const again = createEventTriggers();
  assert.notEqual(again[0], triggers[0]);
  assert.notEqual(again[1], triggers[1]);
  assert.deepEqual(
    again.map((trigger) => trigger.getSupportTriggerType()).flat().sort(),
    ['event', 'variable'],
  );
});

test('B12 index: 再导出触发工厂与纯函数，且与各自模块一致', () => {
  assert.equal(createEventTrigger, fromEventModule);
  assert.equal(createVariableTrigger, fromVariableModule);
  assert.equal(createSystemEventBridge, fromBridgeModule);
  assert.equal(typeof variableTriggerEventName, 'function');
  assert.equal(typeof validateEventConfig, 'function');
  assert.equal(typeof validateVariableConfig, 'function');

  assert.equal(variableTriggerEventName('s1', 'x'), 's1/var:x');
});

test('B12 §10-14/15: 经 B10 manager 装配后，event/variable 任务 listen 不排期', () => {
  const { manager, timer, taskStorage, log } = makeManager();
  const eventTask = makeTask({
    taskId: 'evt-1',
    triggerType: 'event',
    triggerConfig: { kind: 'event', events: ['global/task.created'] },
  });
  const variableTask = makeTask({
    taskId: 'var-1',
    triggerType: 'variable',
    triggerConfig: { kind: 'variable', name: 'counter' },
  });
  taskStorage.scopes.set(null, [eventTask, variableTask]);

  manager.listenTask(eventTask);
  manager.listenTask(variableTask);

  assert.equal(timer.count(), 0);
  assert.equal(log.errors().length, 0);
  assert.equal(log.warnings().length, 0);

  manager.removeTask(eventTask);
  manager.removeTask(variableTask);
  assert.equal(timer.count(), 0);
});

test('B12 §10-14: manager.listenTask 对非法 event 配置只 log error，不排期', () => {
  const { manager, timer, log } = makeManager();
  const task = makeTask({
    taskId: 'bad-1',
    triggerType: 'event',
    triggerConfig: { kind: 'event', events: ['bare-name'] },
  });

  assert.doesNotThrow(() => manager.listenTask(task));
  assert.equal(timer.count(), 0);
  assert.equal(log.errors().length, 1);
  assert.match(log.text('error'), /配置校验失败/);
});

test('B12 §10-14: manager.listenAll 装配事件任务时也不排期', () => {
  const taskStorage = makeTaskStorage();
  const { manager, timer } = makeManager({ taskStorage });
  taskStorage.scopes.set(null, [
    makeTask({ taskId: 'evt-1', triggerConfig: { kind: 'event', events: ['sys/x.y'] } }),
  ]);

  assert.doesNotThrow(() => manager.listenAll());
  assert.equal(timer.count(), 0);
});

test('B12 index: 直接用 Trigger 接口调用与 manager 装配行为一致', () => {
  const context = makeContext();
  const triggers = createEventTriggers();
  const [eventTrigger, variableTrigger] = triggers;

  assert.doesNotThrow(() =>
    eventTrigger.listen(
      context,
      makeTask({ triggerConfig: { kind: 'event', events: ['global/a'] } }),
    ),
  );
  assert.doesNotThrow(() =>
    variableTrigger.listen(
      context,
      makeTask({ triggerConfig: { kind: 'variable', name: 'a' } }),
    ),
  );
  assert.equal(context.timer.count(), 0);
});

test('B12 defensive: ctx 缺失时 listen/remove 仍不抛错（用 noop logger 兜底）', () => {
  const [eventTrigger, variableTrigger] = createEventTriggers();
  const task = makeTask({ triggerConfig: { kind: 'event', events: ['global/a'] } });

  for (const ctx of [undefined, null]) {
    assert.doesNotThrow(() => eventTrigger.listen(ctx, task));
    assert.doesNotThrow(() => variableTrigger.listen(ctx, task));
    assert.doesNotThrow(() => eventTrigger.remove(ctx, task));
    assert.doesNotThrow(() => variableTrigger.remove(ctx, task));
    assert.equal(eventTrigger.nextAt(ctx, task), null);
    assert.equal(variableTrigger.nextAt(ctx, task), null);
  }
});

test('B12 defensive: ctx.logger 抛错时 listen 仍不抛错', () => {
  const fail = () => {
    throw new Error('logger boom');
  };
  const ctx = {
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(),
    logger: { debug: fail, info: fail, warn: fail, error: fail },
  };
  const unavailable = makeTask({
    available: false,
    triggerConfig: { kind: 'event', events: ['global/a'] },
  });

  for (const trigger of createEventTriggers()) {
    assert.doesNotThrow(() => trigger.listen(ctx, unavailable));
    assert.doesNotThrow(() => trigger.listen(ctx, null));
  }
  assert.equal(ctx.timer.count(), 0);
});
