/**
 * P1 §4：B10 `TriggerManager.getNextAt` —— 读真实 trigger 槽，不调用子类 nextAt。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { AfterTrigger, AtTrigger } from '../../src/trigger-time/at.js';
import { PeriodicTrigger } from '../../src/trigger-time/periodic.js';
import { makeManager, makeTask, makeTrigger } from './helpers.mjs';

const T0 = Date.UTC(2026, 0, 1, 0, 0, 0);

/** 注册时间型触发器（at/after/periodic）+ 事件型桩。 */
function makeTimeManager() {
  const harness = makeManager({ clock: undefined, timeZone: 'UTC' });
  harness.clock.set(T0);
  harness.manager.register(new AtTrigger());
  harness.manager.register(new AfterTrigger());
  harness.manager.register(new PeriodicTrigger());
  harness.manager.register(makeTrigger({ types: ['event', 'variable'] }));
  return harness;
}

test('getNextAt: 未 listen 的任务 → null', () => {
  const h = makeTimeManager();
  assert.equal(h.manager.getNextAt('task-a'), null);

  const task = makeTask({ taskId: 'task-a', triggerType: 'at', triggerConfig: { kind: 'at', at: '2026-01-01T00:10:00' } });
  h.taskStorage.putTask(task);
  h.manager.listenTask(task);
  assert.equal(h.manager.getNextAt('task-b'), null);
});

test('getNextAt: at 任务 listen 后返回换算后的 epoch；触发消费后 → null', () => {
  const h = makeTimeManager();
  const task = makeTask({
    taskId: 'task-at',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:10:00' },
  });
  h.taskStorage.putTask(task);
  h.manager.listenTask(task);

  assert.equal(h.manager.getNextAt('task-at'), T0 + 10 * 60_000);
  assert.equal(h.timer.get('task-at', SLOT.TRIGGER).at, T0 + 10 * 60_000);

  h.clock.set(T0 + 10 * 60_000);
  h.timer.fire('task-at', SLOT.TRIGGER);
  assert.equal(h.sendTrigger.messages.length, 1);
  assert.equal(h.manager.getNextAt('task-at'), null);
});

test('getNextAt: after 返回 listen 时刻 + clamp 后 delay，连续调用不漂移', () => {
  const h = makeTimeManager();
  const task = makeTask({
    taskId: 'task-after',
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  });
  h.taskStorage.putTask(task);
  h.manager.listenTask(task);

  const first = h.manager.getNextAt('task-after');
  const second = h.manager.getNextAt('task-after');
  assert.equal(first, T0 + 60_000);
  assert.equal(second, first, '查询不得重新起算');

  h.clock.advance(30_000);
  assert.equal(h.manager.getNextAt('task-after'), first);

  // clamp：小于 1s 的 delay 按 1s 排期。
  const clamped = makeTask({
    taskId: 'task-after-min',
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 10 },
  });
  h.taskStorage.putTask(clamped);
  h.manager.listenTask(clamped);
  assert.equal(h.manager.getNextAt('task-after-min'), h.clock.now() + 1_000);
});

test('getNextAt: periodic listen 后返回 now + delay，到期 rearm 后返回新槽值', () => {
  const h = makeTimeManager();
  const task = makeTask({
    taskId: 'task-periodic',
    triggerType: 'periodic',
    triggerConfig: { kind: 'periodic', intervalMs: 60_000 },
  });
  h.taskStorage.putTask(task);
  h.manager.listenTask(task);
  assert.equal(h.manager.getNextAt('task-periodic'), T0 + 60_000);

  h.clock.set(T0 + 60_000);
  h.timer.fire('task-periodic', SLOT.TRIGGER);
  assert.equal(h.manager.getNextAt('task-periodic'), T0 + 120_000);
});

test('getNextAt: event / variable 任务 listen 后 → null（无 trigger 槽）', () => {
  const h = makeTimeManager();
  const eventTask = makeTask({
    taskId: 'task-event',
    triggerType: 'event',
    triggerConfig: { kind: 'event', events: ['x'] },
  });
  const variableTask = makeTask({
    taskId: 'task-var',
    triggerType: 'variable',
    triggerConfig: { kind: 'variable', name: 'x' },
  });
  h.manager.listenTask(eventTask);
  h.manager.listenTask(variableTask);
  assert.equal(h.timer.get('task-event', SLOT.TRIGGER), undefined);
  assert.equal(h.manager.getNextAt('task-event'), null);
  assert.equal(h.manager.getNextAt('task-var'), null);
});

test('getNextAt: available=false / 未知 taskId / 非字符串 → null 不抛', () => {
  const h = makeTimeManager();
  const task = makeTask({
    taskId: 'task-off',
    available: false,
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  });
  h.manager.listenTask(task);

  assert.equal(h.manager.getNextAt('task-off'), null);
  assert.equal(h.manager.getNextAt('missing'), null);
  for (const value of [null, undefined, 42, '', {}, []]) {
    assert.doesNotThrow(() => h.manager.getNextAt(value));
    assert.equal(h.manager.getNextAt(value), null);
  }
});

test('getNextAt: manager close 后 → null', () => {
  const h = makeTimeManager();
  const task = makeTask({
    taskId: 'task-after',
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  });
  h.taskStorage.putTask(task);
  h.manager.listenTask(task);
  assert.equal(typeof h.manager.getNextAt('task-after'), 'number');

  h.manager.close();
  assert.equal(h.manager.getNextAt('task-after'), null);
});
