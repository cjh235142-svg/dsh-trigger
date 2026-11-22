import test from 'node:test';
import assert from 'node:assert/strict';

import { ExpressionError, createExpressionEngine } from '../../src/expression/index.js';
import { StoreError } from '../../src/core/errors.js';
import { createEvalFunctions } from '../../src/action-exec/functions.js';
import {
  assertInvalidInput,
  compileAction,
  makeExecutor,
  makeLogger,
  makePoolStore,
  makeTask,
} from './helpers.mjs';

/** 执行一段 action 表达式。 */
function run(executor, engine, source, task = makeTask(), extra = {}) {
  return executor.runAction(compileAction(engine, source), { task, ...extra });
}

test('sendEvent：裸名补全为任务作用域完整名，返回完整名并按序追加', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  const result = run(executor, engine, 'sendEvent("ping")');
  assert.equal(result.value, 'sess-1/ping');
  assert.deepEqual(result.events, ['sess-1/ping']);

  const ordered = run(executor, engine, 'sendEvent("a"); sendEvent("b")');
  assert.deepEqual(ordered.events, ['sess-1/a', 'sess-1/b']);
});

test('sendEvent：会话任务可发自己会话前缀，不能发 global/他人会话/sys', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  const own = run(executor, engine, 'sendEvent("sess-1/own")');
  assert.equal(own.value, 'sess-1/own');
  assert.deepEqual(own.events, ['sess-1/own']);

  for (const name of ['global/x', 'sess-2/x', 'sys/x']) {
    assertInvalidInput(() => run(executor, engine, `sendEvent("${name}")`), name);
  }
});

test('sendEvent：全局任务可发 global/ 与任意 <sid>/，sys 仍拒绝', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  const task = makeTask({ sessionId: null });

  assert.equal(run(executor, engine, 'sendEvent("evt")', task).value, 'global/evt');
  assert.equal(run(executor, engine, 'sendEvent("global/x")', task).value, 'global/x');
  assert.equal(run(executor, engine, 'sendEvent("sess-2/x")', task).value, 'sess-2/x');

  assertInvalidInput(() => run(executor, engine, 'sendEvent("sys/x")', task));
});

test('sendEvent：非字符串/空名 invalid-input；None 参数由 B01 短路不发送', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  assertInvalidInput(() => run(executor, engine, 'sendEvent(123)'));
  assertInvalidInput(() => run(executor, engine, 'sendEvent("")'));

  const nullArg = run(executor, engine, 'sendEvent(None)');
  assert.equal(nullArg.value, null);
  assert.deepEqual(nullArg.events, []);

  const unknownArg = run(executor, engine, 'sendEvent(missing)');
  assert.equal(unknownArg.value, null);
  assert.deepEqual(unknownArg.events, []);
});

test('sendEvent：同一动作内重复发送同名事件照常追加（去重是 B15 的事）', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  const result = run(executor, engine, 'sendEvent("dup"); sendEvent("dup")');
  assert.deepEqual(result.events, ['sess-1/dup', 'sess-1/dup']);
});

test('sentEventPool：按 count 抽事件、逐条补全、返回实际条数', () => {
  const poolStore = makePoolStore({ events: { pool: ['a', 'sess-1/b', 'c'] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore });

  const result = run(executor, engine, 'n = sentEventPool("pool", 2)');
  assert.equal(result.changes.get('sess-1/n'), 2);
  assert.equal(result.value, null); // 赋值语句本身求值为 None
  assert.deepEqual(result.events, ['sess-1/a', 'sess-1/b']);
  assert.deepEqual(poolStore.draws, [{ kind: 'event', name: 'pool', count: 2 }]);
});

test('sentEventPool：count 缺省 1、上限 clamp 100、非正整数 invalid-input', () => {
  const many = Array.from({ length: 150 }, (_value, index) => `e${index}`);
  const poolStore = makePoolStore({ events: { many, two: ['a', 'b'] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore });

  const single = run(executor, engine, 'sentEventPool("two")');
  assert.equal(single.value, 1);
  assert.deepEqual(single.events, ['sess-1/a']);

  const clamped = run(executor, engine, 'sentEventPool("many", 500)');
  assert.equal(clamped.value, 100);
  assert.equal(clamped.events.length, 100);
  assert.equal(poolStore.draws.at(-1).count, 100);

  for (const count of ['0', '-1', '1.5', '"2"', 'true']) {
    assertInvalidInput(() => run(executor, engine, `sentEventPool("two", ${count})`), count);
  }
});

test('sentEventPool：空池/不存在的池返回 None 且不发送', () => {
  const poolStore = makePoolStore({ events: { empty: [] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore });

  for (const name of ['empty', 'missing']) {
    const result = run(executor, engine, `sentEventPool("${name}", 3)`);
    assert.equal(result.value, null);
    assert.deepEqual(result.events, []);
  }
});

test('sentEventPool：非法条目 log warn 跳过，返回实际发送条数', () => {
  const { logger, warnings } = makeLogger();
  const poolStore = makePoolStore({
    events: { mixed: ['ok', 'global/evil', 'sys/bad', 123, ''] },
  });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore, logger });

  const result = run(executor, engine, 'sentEventPool("mixed", 5)');
  assert.equal(result.value, 1);
  assert.deepEqual(result.events, ['sess-1/ok']);
  assert.equal(warnings().length, 4);
});

test('sentEventPool：全部条目非法时返回 None', () => {
  const { logger } = makeLogger();
  const poolStore = makePoolStore({ events: { bad: [123, 'sys/x', 'global/y'] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore, logger });

  const result = run(executor, engine, 'sentEventPool("bad", 3)');
  assert.equal(result.value, null);
  assert.deepEqual(result.events, []);
});

test('sentEventPool：池名必须是非空字符串', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  assertInvalidInput(() => run(executor, engine, 'sentEventPool("", 1)'));
  assertInvalidInput(() => run(executor, engine, 'sentEventPool(1, 1)'));

  const nullCount = run(executor, engine, 'sentEventPool("pool", None)');
  assert.equal(nullCount.value, null);
});

test('sendPrompt：渲染模板（可读变量与 pending changes）、收集并返回文本', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  const result = run(executor, engine, 'x = 1; sendPrompt("hi {{taskName}}:{{x}}")',
    makeTask({ name: '值班' }));
  assert.equal(result.value, 'hi 值班:1');
  assert.deepEqual(result.prompts, ['hi 值班:1']);
  assert.deepEqual(result.events, []);

  const ordered = run(executor, engine, 'sendPrompt("a"); sendPrompt("b")',
    makeTask({ name: '值班' }));
  assert.deepEqual(ordered.prompts, ['a', 'b']);
});

test('sendPrompt：promptPool 推荐写法渲染一次；{{promptPool(...)}} 不二次展开（已确认限制）', () => {
  const poolStore = makePoolStore({ prompts: { greet: ['{{taskName}} 你好'] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore });
  const task = makeTask({ name: '值班' });

  // 推荐：promptPool 作为 sendPrompt 的参数 → 池原文作为模板渲染一次。
  const recommended = run(executor, engine, 'sendPrompt(promptPool("greet"))', task);
  assert.equal(recommended.value, '值班 你好');
  assert.deepEqual(recommended.prompts, ['值班 你好']);

  // 已确认限制：模板里插值 promptPool 只插入原文，B01 单遍渲染不会再展开一次。
  const nested = run(executor, engine, 'sendPrompt("{{promptPool(\\"greet\\")}}")', task);
  assert.equal(nested.value, '{{taskName}} 你好');
  assert.deepEqual(nested.prompts, ['{{taskName}} 你好']);
  assert.notEqual(nested.prompts[0], recommended.prompts[0], '两种写法不等价');
});

test('sendPrompt：空串返回 None 不收集；缺失 promptPool 池渲染为空串', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  const empty = run(executor, engine, 'sendPrompt("")');
  assert.equal(empty.value, null);
  assert.deepEqual(empty.prompts, []);

  const missingPool = run(executor, engine, 'sendPrompt("x{{promptPool(\\"none\\")}}")');
  assert.equal(missingPool.value, 'x');
  assert.deepEqual(missingPool.prompts, ['x']);
});

test('sendPrompt：全局任务（无会话）返回 None 并 warn', () => {
  const { logger, warnings } = makeLogger();
  const { executor, expressionEngine: engine } = makeExecutor({ logger });

  const result = run(executor, engine, 'sendPrompt("hello")', makeTask({ sessionId: null }));
  assert.equal(result.value, null);
  assert.deepEqual(result.prompts, []);
  assert.equal(warnings().length, 1);
});

test('sendPrompt：非字符串 invalid-input；渲染错误原样传播', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  assertInvalidInput(() => run(executor, engine, 'sendPrompt(123)'));

  assert.throws(
    () => run(executor, engine, `sendPrompt("{{1 + 'a'}}")`),
    (error) => error instanceof ExpressionError && error.code === 'type-error',
  );
});

test('promptPool：返回池条原文、空池 None、非字符串池名 invalid-input', () => {
  const poolStore = makePoolStore({ prompts: { greet: ['{{taskName}} 你好'] } });
  const { promptPool } = createEvalFunctions({ poolStore });

  assert.equal(promptPool('greet'), '{{taskName}} 你好');
  assert.equal(promptPool('missing'), null);
  assert.throws(
    () => promptPool(123),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  );
  assert.throws(
    () => promptPool(''),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  );
  assert.deepEqual(poolStore.draws, [
    { kind: 'prompt', name: 'greet', count: 1 },
    { kind: 'prompt', name: 'missing', count: 1 },
  ]);
});

test('promptPool：filter/模板可用，action 中使用不产生副作用', () => {
  const poolStore = makePoolStore({ prompts: { greet: ['{{taskName}} 你好'] } });
  const { executor, expressionEngine: engine } = makeExecutor({ poolStore });
  const context = executor.createContext({ task: makeTask() }).context;

  assert.equal(engine.evaluate(engine.compile('len(promptPool("greet")) > 0', { mode: 'filter' }), context), true);
  assert.equal(engine.render('{{promptPool("greet")}}', context), '{{taskName}} 你好');

  const result = run(executor, engine, 'promptPool("greet")');
  assert.equal(result.value, '{{taskName}} 你好');
  assert.equal(result.changes.size, 0);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.prompts, []);
});

test('executor 不自建引擎：引擎缺 promptPool 时按未知特殊函数拒绝', () => {
  const bareEngine = createExpressionEngine();
  const { executor } = makeExecutor({ expressionEngine: bareEngine });

  assertInvalidInput(() => run(executor, bareEngine, 'promptPool("greet")'));
});
