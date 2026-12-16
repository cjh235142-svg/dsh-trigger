/**
 * B14 sendHostEvent：收集出站宿主事件，不立即发送。
 *
 * 先于实现编写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertInvalidInput,
  compileAction,
  makeExecutor,
  makeTask,
} from './helpers.mjs';

function run(executor, engine, source, task = makeTask()) {
  return executor.runAction(compileAction(engine, source), { task });
}

test('sendHostEvent: 裸名拼 dsh-trigger.out/，收集到 hostEvents', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(executor, expressionEngine, 'sendHostEvent("deploy.done")');
  assert.equal(result.value, 'dsh-trigger.out/deploy.done');
  assert.deepEqual(result.hostEvents, [
    { name: 'dsh-trigger.out/deploy.done', data: undefined },
  ]);
  assert.deepEqual(result.events, []);
});

test('sendHostEvent: 字符串原样发送，不解析 JSON', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(
    executor,
    expressionEngine,
    `sendHostEvent("deploy.done", '{"ok":true,"id":"x"}')`,
  );
  assert.deepEqual(result.hostEvents, [
    { name: 'dsh-trigger.out/deploy.done', data: '{"ok":true,"id":"x"}' },
  ]);
});

test('sendHostEvent: 普通字符串原样发送', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(executor, expressionEngine, 'sendHostEvent("x", "hello")');
  assert.deepEqual(result.hostEvents, [{ name: 'dsh-trigger.out/x', data: 'hello' }]);
});

test('sendHostEvent: 标量 data 原样保留', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(executor, expressionEngine, 'sendHostEvent("x", 3)');
  assert.deepEqual(result.hostEvents, [{ name: 'dsh-trigger.out/x', data: 3 }]);
});

test('sendHostEvent: 非字符串/空名/含斜杠/var: 前缀 → invalid-input', () => {
  const { executor, expressionEngine } = makeExecutor();
  for (const source of [
    'sendHostEvent(123)',
    'sendHostEvent("")',
    'sendHostEvent("a/b")',
    'sendHostEvent("var:x")',
    'sendHostEvent("bad-name")',
  ]) {
    assertInvalidInput(() => run(executor, expressionEngine, source), source);
  }
});

test('sendHostEvent: 超大字符串 → invalid-input', () => {
  const { executor, expressionEngine } = makeExecutor();
  const huge = 'x'.repeat(20 * 1024);
  assertInvalidInput(() =>
    run(executor, expressionEngine, `sendHostEvent("x", '${huge}')`),
  );
});

test('sendHostEvent: None 参数不发送', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(executor, expressionEngine, 'sendHostEvent(None)');
  assert.equal(result.value, null);
  assert.deepEqual(result.hostEvents, []);
});

test('sendHostEvent: 同一动作内按序收集多次', () => {
  const { executor, expressionEngine } = makeExecutor();
  const result = run(
    executor,
    expressionEngine,
    'sendHostEvent("a"); sendHostEvent("b", 1)',
  );
  assert.deepEqual(result.hostEvents, [
    { name: 'dsh-trigger.out/a', data: undefined },
    { name: 'dsh-trigger.out/b', data: 1 },
  ]);
});
