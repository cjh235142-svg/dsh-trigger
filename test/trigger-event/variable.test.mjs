import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createVariableTrigger,
  validateVariableConfig,
  variableTriggerEventName,
} from '../../src/trigger-event/variable.js';
import {
  isTriggerEventName,
  isValidVarName,
  makeVarEventFullName,
} from '../../src/task-model/index.js';
import {
  isTriggerError,
  makeContext,
  makeLogger,
  makeTask,
  makeTimer,
} from './helpers.mjs';

const VALID_NAMES = Object.freeze(['counter', 'weather.temp', 'a_b.c1', '_x', 'A1']);

const INVALID_NAMES = Object.freeze([
  '1abc',
  'a-b',
  'a/b',
  'global/x',
  'var:x',
  'sys/x',
  'a..b',
  'a.',
  '',
  ' ',
  'a b',
]);

/**
 * @param {object} config
 * @returns {void}
 */
function assertInvalidConfig(config) {
  assert.throws(
    () => createVariableTrigger().validateConfig(config),
    (error) => isTriggerError(error, 'invalid-config'),
  );
}

test('B12 variable: getSupportTriggerType 返回 [variable]（每次新数组）', () => {
  const trigger = createVariableTrigger();
  assert.deepEqual(trigger.getSupportTriggerType(), ['variable']);

  trigger.getSupportTriggerType().push('event');
  assert.deepEqual(trigger.getSupportTriggerType(), ['variable']);
});

test('B12 §10-15: validateConfig 接受合法变量名', () => {
  const trigger = createVariableTrigger();
  for (const name of VALID_NAMES) {
    assert.equal(
      trigger.validateConfig(Object.freeze({ kind: 'variable', name })),
      undefined,
      `${name} 应合法`,
    );
  }
});

test('B12 §10-15: validateConfig 拒绝非对象/kind 错误/缺 name/未知字段', () => {
  assertInvalidConfig(null);
  assertInvalidConfig(undefined);
  assertInvalidConfig([]);
  assertInvalidConfig('variable');
  assertInvalidConfig({ kind: 'event', name: 'x' });
  assertInvalidConfig({ name: 'x' });
  assertInvalidConfig({ kind: 'variable' });
  assertInvalidConfig({ kind: 'variable', name: null });
  assertInvalidConfig({ kind: 'variable', name: 42 });
  assertInvalidConfig({ kind: 'variable', name: 'x', extra: true });
});

test('B12 §10-15: validateConfig 拒绝非法变量名，且不修改配置', () => {
  const trigger = createVariableTrigger();
  for (const name of INVALID_NAMES) {
    assert.throws(
      () => trigger.validateConfig({ kind: 'variable', name }),
      (error) => isTriggerError(error, 'invalid-config'),
      `${JSON.stringify(name)} 应非法`,
    );
  }

  const config = Object.freeze({ kind: 'variable', name: 'counter' });
  trigger.validateConfig(config);
  assert.deepEqual(config, { kind: 'variable', name: 'counter' });
});

test('B12 §10-15: variableTriggerEventName 生成 global/<var> 与 <sid>/<var> 事件名', () => {
  assert.equal(variableTriggerEventName(null, 'counter'), 'global/var:counter');
  assert.equal(
    variableTriggerEventName('session-1', 'weather.temp'),
    'session-1/var:weather.temp',
  );

  // 与 B09 的变量事件命名保持一致，且能被触发事件名校验接受。
  for (const [sessionId, name] of [
    [null, 'counter'],
    ['session-1', 'weather.temp'],
  ]) {
    const fullVarName = sessionId === null ? `global/${name}` : `${sessionId}/${name}`;
    assert.equal(variableTriggerEventName(sessionId, name), makeVarEventFullName(fullVarName));
    assert.equal(isTriggerEventName(variableTriggerEventName(sessionId, name)), true);
  }
});

test('B12 §10-15: variableTriggerEventName 拒绝非法 sessionId / 变量名（invalid-input）', () => {
  for (const [sessionId, name] of [
    ['', 'counter'],
    [42, 'counter'],
    ['a/b', 'counter'],
    ['bad id', 'counter'],
    ['sys', 'counter'],
    [null, '1abc'],
    [null, 'a/b'],
    [null, ''],
    [null, 42],
    [undefined, 'counter'],
  ]) {
    assert.throws(
      () => variableTriggerEventName(sessionId, name),
      (error) => isTriggerError(error, 'invalid-input'),
      `${JSON.stringify([sessionId, name])} 应非法`,
    );
  }
});

test('B12 §10-15: listen 不排期——timer/taskStorage/sendTrigger 均零调用', () => {
  const context = makeContext();
  const trigger = createVariableTrigger();
  const task = makeTask({
    triggerConfig: { kind: 'variable', name: 'counter' },
  });

  assert.equal(trigger.listen(context, task), undefined);
  assert.equal(context.timer.count(), 0);
  assert.equal(context.taskStorage.count(), 0);
  assert.equal(context.sendTrigger.messages.length, 0);
});

test('B12 §10-15: available=false 时 listen 直接返回，不抛错也不排期', () => {
  const log = makeLogger();
  const timer = makeTimer();
  const context = makeContext({ timer, logger: log.logger });
  const trigger = createVariableTrigger();
  const task = makeTask({
    available: false,
    triggerConfig: { kind: 'variable', name: 'counter' },
  });

  assert.doesNotThrow(() => trigger.listen(context, task));
  assert.equal(timer.count(), 0);
  assert.equal(log.errors().length, 0);
});

test('B12 defensive: listen 收到 null/非对象 task 时只记日志，不抛错也不排期', () => {
  const log = makeLogger();
  const timer = makeTimer();
  const context = makeContext({ timer, logger: log.logger });
  const trigger = createVariableTrigger();

  assert.doesNotThrow(() => trigger.listen(context, null));
  assert.doesNotThrow(() => trigger.listen(context, undefined));
  assert.doesNotThrow(() => trigger.listen(context, 7));
  assert.equal(timer.count(), 0);
  assert.ok(log.debugs().length >= 1);
});

test('B12 §10-15: remove 是空操作；nextAt 返回 null；isSingleShot 恒为 false', () => {
  const context = makeContext();
  const trigger = createVariableTrigger();

  assert.equal(trigger.remove(context, makeTask()), undefined);
  assert.doesNotThrow(() => trigger.remove(context, null));
  assert.equal(context.timer.count(), 0);

  assert.equal(trigger.nextAt(context, makeTask()), null);
  assert.equal(trigger.nextAt(context, null), null);

  assert.equal(trigger.isSingleShot(makeTask()), false);
  assert.equal(trigger.isSingleShot(null), false);
  assert.equal(trigger.isSingleShot(makeTask({ available: false })), false);
});

test('B12 variable: validateVariableConfig 纯函数与 isValidVarName 判定一致', () => {
  assert.equal(typeof validateVariableConfig, 'function');
  for (const name of [...VALID_NAMES, ...INVALID_NAMES]) {
    const expected = isValidVarName(name);
    if (expected) {
      assert.doesNotThrow(() => validateVariableConfig({ kind: 'variable', name }));
    } else {
      assert.throws(
        () => validateVariableConfig({ kind: 'variable', name }),
        (error) => isTriggerError(error, 'invalid-config'),
      );
    }
  }
});
