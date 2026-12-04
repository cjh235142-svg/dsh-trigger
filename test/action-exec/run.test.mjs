import test from 'node:test';
import assert from 'node:assert/strict';

import { ExpressionError, createExpressionEngine } from '../../src/expression/index.js';
import { createActionExecutor } from '../../src/action-exec/index.js';
import { resolveTimeSnapshot } from '../../src/action-exec/snapshot.js';
import {
  assertInvalidInput,
  compileAction,
  compileFilter,
  makeClock,
  makeExecutor,
  makeLogger,
  makePoolStore,
  makeTask,
  makeTaskStorage,
  shanghai,
} from './helpers.mjs';

test('createActionExecutor：依赖校验（taskStorage/poolStore/expressionEngine/clock/timeZone/holidayYears）', () => {
  const base = {
    taskStorage: makeTaskStorage(),
    poolStore: makePoolStore(),
    expressionEngine: createExpressionEngine(),
    clock: makeClock(0),
  };

  assertInvalidInput(() => createActionExecutor());
  assertInvalidInput(() => createActionExecutor({ ...base, taskStorage: undefined }));
  assertInvalidInput(() => createActionExecutor({ ...base, poolStore: undefined }));
  assertInvalidInput(() => createActionExecutor({ ...base, expressionEngine: undefined }));
  assertInvalidInput(() => createActionExecutor({ ...base, clock: undefined }));
  assertInvalidInput(() => createActionExecutor({ ...base, clock: {} }));
  assertInvalidInput(() => createActionExecutor({ ...base, timeZone: 42 }));
  assertInvalidInput(() => createActionExecutor({ ...base, timeZone: 'Not/AZone' }));
  assertInvalidInput(() => createActionExecutor({ ...base, random: 'x' }));
  assertInvalidInput(() =>
    createActionExecutor({ ...base, holidayYears: { 2026: { holidays: 'bad' } } }));

  assert.doesNotThrow(() => createActionExecutor(base));
});

test('createActionExecutor：使用注入的引擎（不自建、不复制函数表）', () => {
  const engine = createExpressionEngine({ functions: { triple: (n) => n * 3 } });
  const { executor } = makeExecutor({ expressionEngine: engine });

  const result = executor.runAction(compileAction(engine, 'v = triple(2)'), {
    task: makeTask(),
  });
  assert.equal(result.changes.get('sess-1/v'), 6);
});

test('runFilter：返回布尔值（None/非 true 一律 false）', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  const options = { task: makeTask() };

  assert.equal(executor.runFilter(compileFilter(engine, 'time.hour == 9'), options), true);
  assert.equal(executor.runFilter(compileFilter(engine, 'time.hour == 10'), options), false);
  assert.equal(executor.runFilter(compileFilter(engine, 'None'), options), false);
  assert.equal(executor.runFilter(compileFilter(engine, '1'), options), false);
  assert.equal(executor.runFilter(compileFilter(engine, '""'), options), false);
});

test('filter 模式：赋值在编译期拒绝、特殊函数在求值期拒绝（B01 保证）', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  assert.throws(
    () => engine.compile('x = 1', { mode: 'filter' }),
    (error) => error instanceof ExpressionError && error.code === 'write-not-allowed',
  );

  assert.throws(
    () => executor.runFilter(compileFilter(engine, 'sendEvent("e")'), { task: makeTask() }),
    (error) => error instanceof ExpressionError && error.code === 'unknown-function',
  );
});

test('runAction：返回 { value, changes, events, prompts }；空动作 value=None', () => {
  const { executor, expressionEngine: engine } = makeExecutor();

  const empty = executor.runAction(engine.compile('', { mode: 'action' }), { task: makeTask() });
  assert.equal(empty.value, null);
  assert.equal(empty.changes.size, 0);
  assert.deepEqual(empty.events, []);
  assert.deepEqual(empty.prompts, []);

  const result = executor.runAction(
    compileAction(engine, 'x = 1; sendEvent("ping"); sendPrompt("hi {{x}}")'),
    { task: makeTask() },
  );
  assert.equal(result.value, 'hi 1');
  assert.deepEqual([...result.changes], [['sess-1/x', 1]]);
  assert.deepEqual(result.events, ['sess-1/ping']);
  assert.deepEqual(result.prompts, ['hi 1']);
});

test('runAction：缺 timeSnapshot 时用 clock.now()+timeZone 生成', () => {
  const clock = makeClock(shanghai(2026, 2, 15, 7, 30, 0));
  const { executor, expressionEngine: engine } = makeExecutor({ clock });

  const result = executor.runAction(engine.compile('time.slot', { mode: 'action' }), {
    task: makeTask(),
  });
  assert.equal(result.value, 'dawn');
});

test('runAction：显式 timeSnapshot 优先于 clock', () => {
  const clock = makeClock(shanghai(2026, 2, 15, 7, 30, 0));
  const { executor, expressionEngine: engine } = makeExecutor({ clock });
  const timeSnapshot = resolveTimeSnapshot(shanghai(2026, 2, 15, 20, 0, 0), 'Asia/Shanghai');

  const result = executor.runAction(engine.compile('time.hour', { mode: 'action' }), {
    task: makeTask(),
    timeSnapshot,
  });
  assert.equal(result.value, 20);
});

test('runFilter/runAction：vars / triggerEvent 透传到上下文', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  const options = {
    task: makeTask(),
    vars: new Map([['probe.status', 200], ['lastProbe.status', 0]]),
    triggerEvent: 'global/probe.up',
  };

  assert.equal(executor.runFilter(compileFilter(engine, 'probe.status == 200'), options), true);
  assert.equal(
    executor.runAction(engine.compile('triggerEvent', { mode: 'action' }), options).value,
    'global/probe.up',
  );
});

test('runAction：运行期越权错误原样传播（StoreError invalid-input）', () => {
  const { executor, expressionEngine: engine } = makeExecutor();
  assertInvalidInput(() =>
    executor.runAction(compileAction(engine, 'sendEvent("global/x")'), { task: makeTask() }));
});

test('createContext：缺 task 或非法 task 抛 invalid-input', () => {
  const { executor } = makeExecutor();
  assertInvalidInput(() => executor.createContext());
  assertInvalidInput(() => executor.createContext({}));
  assertInvalidInput(() => executor.runAction(createExpressionEngine().compile('', { mode: 'action' })));
});

test('holidayYears 覆盖透传到 time.* 快照', () => {
  const clock = makeClock(shanghai(2030, 6, 5, 10, 0, 0));
  const { executor, expressionEngine: engine } = makeExecutor({
    clock,
    holidayYears: { 2030: { holidays: { '2030-06-05': '测试节' }, workdays: [] } },
  });

  const result = executor.runAction(engine.compile('time.holiday', { mode: 'action' }), {
    task: makeTask(),
  });
  assert.equal(result.value, '测试节');
});

test('未收录年份：每次分发 warn 一次/天（executor 级去重）', () => {
  const { logger, warnings } = makeLogger();
  const clock = makeClock(shanghai(2030, 6, 5, 10, 0, 0));
  const { executor, expressionEngine: engine } = makeExecutor({ clock, logger });
  const program = engine.compile('time.holidayKnown', { mode: 'action' });

  assert.equal(executor.runAction(program, { task: makeTask() }).value, false);
  assert.equal(executor.runAction(program, { task: makeTask() }).value, false);
  assert.equal(warnings().length, 1);

  clock.set(shanghai(2030, 6, 6, 10, 0, 0));
  assert.equal(executor.runAction(program, { task: makeTask() }).value, false);
  assert.equal(warnings().length, 2);
});

test('B14 createActionExecutor: 非法 options / holidayYears → invalid-input', async () => {
  const { createActionExecutor } = await import('../../src/action-exec/index.js');
  const { makeEngine, makePoolStore, makeTaskStorage, makeClock: clock, makeLogger: logger } =
    await import('./helpers.mjs');
  const poolStore = makePoolStore();
  const base = {
    taskStorage: makeTaskStorage(),
    poolStore,
    expressionEngine: makeEngine({ poolStore }),
    clock: clock(shanghai(2026, 2, 15, 9, 0, 0)),
    logger: logger().logger,
  };
  for (const options of [null, 42, []]) {
    assert.throws(
      () => createActionExecutor(options),
      (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
    );
  }
  for (const holidayYears of ['x', []]) {
    assert.throws(
      () => createActionExecutor({ ...base, holidayYears }),
      (error) => error?.name === 'StoreError' && error.code === 'invalid-input',
    );
  }
});
