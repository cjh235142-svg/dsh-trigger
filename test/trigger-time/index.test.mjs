import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { createTriggerManager } from '../../src/trigger-core/index.js';
import {
  AfterTrigger,
  AtTrigger,
  CronTrigger,
  PeriodicTrigger,
  RandomTrigger,
  createTimeTriggerMap,
  createTimeTriggers,
} from '../../src/trigger-time/index.js';
import { makeHarness, makeTask } from './helpers.mjs';

const TRIGGER = SLOT.TRIGGER;
const EXPECTED_TYPES = ['after', 'at', 'cron', 'periodic', 'random'];

/**
 * @param {import('../../src/contracts/index.js').Trigger[]} triggers
 * @returns {string[]}
 */
function typesOf(triggers) {
  return triggers
    .flatMap((trigger) => trigger.getSupportTriggerType())
    .sort();
}

test('B11: createTimeTriggers 返回 5 个 Trigger 子类，声明 at/after/periodic/random/cron', () => {
  const triggers = createTimeTriggers();
  assert.equal(triggers.length, 5);
  assert.equal(Object.isFrozen(triggers), true);
  assert.deepEqual(typesOf(triggers), EXPECTED_TYPES);

  assert.ok(triggers[0] instanceof AtTrigger);
  assert.ok(triggers[1] instanceof AfterTrigger);
  assert.ok(triggers[2] instanceof PeriodicTrigger);
  assert.ok(triggers[3] instanceof RandomTrigger);
  assert.ok(triggers[4] instanceof CronTrigger);
});

test('B11: 每个 Trigger 都实现完整 Trigger 接口', () => {
  for (const trigger of createTimeTriggers()) {
    assert.equal(typeof trigger.getSupportTriggerType, 'function');
    assert.equal(typeof trigger.validateConfig, 'function');
    assert.equal(typeof trigger.isSingleShot, 'function');
    assert.equal(typeof trigger.listen, 'function');
    assert.equal(typeof trigger.remove, 'function');
    assert.equal(typeof trigger.nextAt, 'function');

    const types = trigger.getSupportTriggerType();
    assert.ok(Array.isArray(types) && types.length === 1);
  }
});

test('B11: createTimeTriggerMap 建立 triggerType → trigger 映射', () => {
  const triggers = createTimeTriggers();
  const map = createTimeTriggerMap();
  assert.ok(map instanceof Map);
  assert.equal(map.size, 5);

  for (const trigger of triggers) {
    for (const type of trigger.getSupportTriggerType()) {
      assert.ok(map.has(type));
      assert.equal(typeof map.get(type).listen, 'function');
    }
  }
  assert.equal(map.get('at') instanceof AtTrigger, true);
  assert.equal(map.get('after') instanceof AfterTrigger, true);
  assert.equal(map.get('periodic') instanceof PeriodicTrigger, true);
  assert.equal(map.get('random') instanceof RandomTrigger, true);
  assert.equal(map.get('cron') instanceof CronTrigger, true);
});

test('B11: 每次 createTimeTriggers 返回新实例，可整体注册到 B10 manager', () => {
  const first = createTimeTriggers();
  const second = createTimeTriggers();
  assert.notEqual(first, second);
  for (let index = 0; index < first.length; index += 1) {
    assert.notEqual(first[index], second[index]);
  }

  const harness = makeHarness({ timeZone: 'UTC' });
  const manager = createTriggerManager({
    timer: harness.timer,
    taskStorage: harness.taskStorage,
    clock: harness.clock,
    random: () => 0.5,
    timeZone: 'UTC',
    logger: harness.log.logger,
    sendTrigger: harness.sendTrigger,
  });
  for (const trigger of first) {
    assert.doesNotThrow(() => manager.register(trigger));
  }

  const task = makeTask({
    taskId: 'integration-at',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:05:00' },
  });
  harness.taskStorage.putTask(task);
  manager.listenTask(task);

  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 0, 1, 0, 5, 0));

  manager.removeTask(task);
  assert.equal(harness.timer.has(task.taskId, TRIGGER), false);
});

test('B11: 5 种类型经 manager 分派都能排期（cron/periodic/random 各一次）', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => 0.5 });
  const manager = createTriggerManager({
    timer: harness.timer,
    taskStorage: harness.taskStorage,
    clock: harness.clock,
    random: () => 0.5,
    timeZone: 'UTC',
    logger: harness.log.logger,
    sendTrigger: harness.sendTrigger,
  });
  for (const trigger of createTimeTriggers()) {
    manager.register(trigger);
  }

  const configs = [
    ['after', 'after-1', { kind: 'after', delayMs: 2000 }],
    ['periodic', 'periodic-1', { kind: 'periodic', intervalMs: 5000 }],
    [
      'random',
      'random-1',
      {
        kind: 'random',
        intervalMs: 30_000,
        random: { kind: 'uniform', minMs: 1000, maxMs: 3000 },
      },
    ],
    ['cron', 'cron-1', { kind: 'cron', expression: '0 9 * * *' }],
  ];

  for (const [triggerType, taskId, triggerConfig] of configs) {
    const task = makeTask({ taskId, triggerType, triggerConfig });
    harness.taskStorage.putTask(task);
    manager.listenTask(task);
    assert.equal(harness.timer.has(taskId, TRIGGER), true, triggerType);
  }

  assert.equal(harness.log.errors().length, 0, harness.log.text('error'));
});
