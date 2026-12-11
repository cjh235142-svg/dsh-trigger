import test from 'node:test';
import assert from 'node:assert/strict';

import { createEventTrigger, validateEventConfig } from '../../src/trigger-event/event.js';
import {
  isTriggerError,
  makeContext,
  makeLogger,
  makeTask,
  makeTimer,
} from './helpers.mjs';

/**
 * 合法事件名（裸名 = 任务作用域；含 scoped 与 var: 形式）。
 */
const VALID_EVENTS = Object.freeze([
  'sys/session.created',
  'global/weather.rain',
  'sess-1/task.created',
  'global/var:counter',
  'sess-1/var:weather.temp',
  'global/a_b.c1',
  'weather.rain',
  'session.stopped',
  'var:mood',
]);

const INVALID_EVENTS = Object.freeze([
  'global/',
  'global/.bad',
  'global/na!me',
  'global/1abc',
  'sys/var:x', // 系统变量只读，没有变更事件
  'global/a..b',
  'global/a.',
  '',
  '  ',
  'global/a b',
]);

/**
 * @param {object} config
 * @returns {void}
 */
function assertInvalidConfig(config) {
  assert.throws(
    () => createEventTrigger().validateConfig(config),
    (error) => isTriggerError(error, 'invalid-config'),
  );
}

test('B12 event: getSupportTriggerType 返回 [event]（每次新数组，调用方改不坏内部状态）', () => {
  const trigger = createEventTrigger();
  assert.deepEqual(trigger.getSupportTriggerType(), ['event']);

  const types = trigger.getSupportTriggerType();
  types.push('variable');
  assert.deepEqual(trigger.getSupportTriggerType(), ['event']);
});

test('B12 §10-14: validateConfig 接受合法事件名（裸名/完整名/var: 形式）', () => {
  const trigger = createEventTrigger();
  for (const name of VALID_EVENTS) {
    const config = Object.freeze({ kind: 'event', events: Object.freeze([name]) });
    assert.equal(trigger.validateConfig(config), undefined, `${name} 应合法`);
  }

  assert.doesNotThrow(() =>
    trigger.validateConfig({
      kind: 'event',
      events: ['global/a', 'global/a', 'sess-1/var:x'],
    }),
  );
});

test('B12 §6.1: 空 events 数组合法（永不触发），validateConfig 不抛错', () => {
  const config = Object.freeze({ kind: 'event', events: Object.freeze([]) });
  assert.doesNotThrow(() => createEventTrigger().validateConfig(config));
});

test('B12 §10-14: validateConfig 拒绝非对象/kind 错误/缺 events/未知字段', () => {
  assertInvalidConfig(null);
  assertInvalidConfig(undefined);
  assertInvalidConfig([]);
  assertInvalidConfig('event');
  assertInvalidConfig({ kind: 'variable', events: ['global/a'] });
  assertInvalidConfig({ events: ['global/a'] });
  assertInvalidConfig({ kind: 'event' });
  assertInvalidConfig({ kind: 'event', events: 'global/a' });
  assertInvalidConfig({ kind: 'event', events: null });
  assertInvalidConfig({ kind: 'event', events: ['global/a'], extra: true });
});

test('B12 §10-14: validateConfig 拒绝非法事件名/非字符串元素，且不修改配置', () => {
  const trigger = createEventTrigger();
  for (const name of INVALID_EVENTS) {
    assert.throws(
      () => trigger.validateConfig({ kind: 'event', events: [name] }),
      (error) => isTriggerError(error, 'invalid-config'),
      `${JSON.stringify(name)} 应非法`,
    );
  }

  for (const item of [null, 42, {}, undefined]) {
    assert.throws(
      () => trigger.validateConfig({ kind: 'event', events: [item] }),
      (error) => isTriggerError(error, 'invalid-config'),
    );
  }

  const config = Object.freeze({ kind: 'event', events: Object.freeze(['global/a']) });
  trigger.validateConfig(config);
  assert.deepEqual(config, { kind: 'event', events: ['global/a'] });
});

test('B12 §10-14: listen 不排期——timer/taskStorage/sendTrigger 均零调用', () => {
  const context = makeContext();
  const trigger = createEventTrigger();
  const task = makeTask({
    triggerConfig: { kind: 'event', events: ['global/task.created'] },
  });

  assert.equal(trigger.listen(context, task), undefined);
  assert.equal(context.timer.count(), 0, 'event 触发器没有 timer 槽');
  assert.equal(context.taskStorage.count(), 0, '事件反查由 B15 分发时完成');
  assert.equal(context.sendTrigger.messages.length, 0);
});

test('B12 §10-14: available=false 时 listen 直接返回，不排期也不抛错', () => {
  const log = makeLogger();
  const timer = makeTimer();
  const context = makeContext({ timer, logger: log.logger });
  const trigger = createEventTrigger();
  const task = makeTask({
    available: false,
    triggerConfig: { kind: 'event', events: ['global/a'] },
  });

  assert.doesNotThrow(() => trigger.listen(context, task));
  assert.equal(timer.count(), 0);
  assert.equal(log.errors().length, 0);
});

test('B12 defensive: listen 收到 null/非对象 task 时只记日志，不抛错也不排期', () => {
  const log = makeLogger();
  const timer = makeTimer();
  const context = makeContext({ timer, logger: log.logger });
  const trigger = createEventTrigger();

  assert.doesNotThrow(() => trigger.listen(context, null));
  assert.doesNotThrow(() => trigger.listen(context, undefined));
  assert.doesNotThrow(() => trigger.listen(context, 'task'));
  assert.equal(timer.count(), 0);
  assert.ok(log.debugs().length >= 1, '非法 task 应记录 debug 日志');
});

test('B12 §10-14: remove 是空操作（含 null task），不碰 timer', () => {
  const context = makeContext();
  const trigger = createEventTrigger();
  const task = makeTask();

  assert.equal(trigger.remove(context, task), undefined);
  assert.doesNotThrow(() => trigger.remove(context, null));
  assert.equal(context.timer.count(), 0);
});

test('B12 §10-14: nextAt 返回 null；isSingleShot 恒为 false', () => {
  const context = makeContext();
  const trigger = createEventTrigger();

  assert.equal(trigger.nextAt(context, makeTask()), null);
  assert.equal(trigger.nextAt(context, null), null);
  assert.equal(trigger.isSingleShot(makeTask()), false);
  assert.equal(trigger.isSingleShot(null), false);
  assert.equal(trigger.isSingleShot(makeTask({ available: false })), false);
});

test('B12 event: validateEventConfig 纯函数可直接使用，等价于 trigger.validateConfig', () => {
  assert.equal(typeof validateEventConfig, 'function');
  assert.doesNotThrow(() => validateEventConfig({ kind: 'event', events: ['sys/x.y'] }));
  assert.throws(
    () => validateEventConfig({ kind: 'event', events: ['bad name'] }),
    (error) => isTriggerError(error, 'invalid-config'),
  );
});
