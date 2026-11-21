import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { TriggerCoreError } from '../../src/trigger-core/errors.js';
import {
  buildTriggerMessage,
  createTriggerContext,
  scheduleGuarded,
} from '../../src/trigger-core/context.js';
import {
  makeClock,
  makeLogger,
  makeSendTrigger,
  makeTask,
  makeTaskStorage,
  makeTimer,
  makeTrigger,
} from './helpers.mjs';

const TRIGGER = SLOT.TRIGGER;

/**
 * @param {object} [overrides]
 */
function makeDeps(overrides = {}) {
  return {
    timer: makeTimer(),
    taskStorage: makeTaskStorage(),
    clock: makeClock(10_000),
    random: () => 0.5,
    timeZone: 'Asia/Shanghai',
    logger: makeLogger().logger,
    sendTrigger: makeSendTrigger(),
    ...overrides,
  };
}

/**
 * @param {object} [overrides]
 */
function makeContext(overrides = {}) {
  return createTriggerContext(makeDeps(overrides));
}

test('B10 context: createTriggerContext 传递全部依赖并冻结', () => {
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const clock = makeClock(500);
  const random = () => 0.75;
  const logger = makeLogger().logger;
  const sendTrigger = makeSendTrigger();

  const ctx = createTriggerContext({
    timer,
    taskStorage,
    clock,
    random,
    timeZone: 'Asia/Shanghai',
    logger,
    sendTrigger,
  });

  assert.equal(ctx.timer, timer);
  assert.equal(ctx.taskStorage, taskStorage);
  assert.equal(ctx.clock, clock);
  assert.equal(ctx.random, random);
  assert.equal(ctx.timeZone, 'Asia/Shanghai');
  assert.equal(typeof ctx.logger.debug, 'function');
  assert.equal(typeof ctx.sendTrigger, 'function');
  assert.equal(Object.isFrozen(ctx), true);
});

test('B10 context: createTriggerContext 默认 random/logger，timeZone 可省略', () => {
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const clock = makeClock(500);
  const sendTrigger = makeSendTrigger();

  const ctx = createTriggerContext({ timer, taskStorage, clock, sendTrigger });

  assert.equal(typeof ctx.random, 'function');
  const value = ctx.random();
  assert.ok(value >= 0 && value < 1, '默认 random 必须返回 [0,1)');
  assert.equal(ctx.timeZone, undefined);
  assert.doesNotThrow(() => ctx.logger.debug('noop'));
  assert.doesNotThrow(() => ctx.logger.error('noop'));
});

test('B10 context: createTriggerContext 依赖非法 → TriggerCoreError invalid-input', () => {
  const cases = [
    ['无参数', undefined],
    ['null', null],
    ['数字', 42],
    ['数组', []],
    ['空对象', {}],
    ['timer 缺 delete', { ...makeDeps(), timer: { insert() {}, hasTask() {} } }],
    [
      'taskStorage 缺 listSessions',
      { ...makeDeps(), taskStorage: { getTaskById() {}, getTaskIterator() {} } },
    ],
    ['clock 缺 now', { ...makeDeps(), clock: { setTimeout() {}, clearTimeout() {} } }],
    ['sendTrigger 非函数', { ...makeDeps(), sendTrigger: null }],
    ['random 非函数', { ...makeDeps(), random: 'random' }],
    ['logger 非对象', { ...makeDeps(), logger: 42 }],
  ];

  for (const [label, options] of cases) {
    assert.throws(
      () => createTriggerContext(options),
      (error) => error instanceof TriggerCoreError && error.code === 'invalid-input',
      label,
    );
  }
});

test('B10 §10-9: ctx.sendTrigger 捕获下游抛错并 log，不向触发器/定时器回调抛出', () => {
  const boom = new Error('inbox closed');
  const sendTrigger = makeSendTrigger({ error: boom });
  const log = makeLogger();
  const ctx = makeContext({ sendTrigger, logger: log.logger });
  const message = { opt: 'trigger', taskId: 't1' };

  assert.doesNotThrow(() => ctx.sendTrigger(message));
  assert.deepEqual(sendTrigger.messages, []);
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom), '错误对象应进入日志');
  assert.match(log.text('error'), /inbox closed/);

  sendTrigger.failWith(null);
  assert.doesNotThrow(() => ctx.sendTrigger(message));
  assert.deepEqual(sendTrigger.messages, [message]);
  assert.equal(log.errors().length, 1, '成功投递不能再产生错误日志');
});

test('B10 §10-3: scheduleGuarded 对 at <= now 只 log debug，不插槽', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const log = makeLogger();
  const ctx = makeContext({ clock, timer, logger: log.logger });
  const task = makeTask({ taskId: 't1' });
  const fired = [];

  scheduleGuarded(ctx, task, 10_000, (current) => fired.push(current));
  scheduleGuarded(ctx, task, 9_999, (current) => fired.push(current));

  assert.equal(timer.inserts().length, 0);
  assert.equal(timer.size(), 0);
  assert.deepEqual(fired, []);
  assert.equal(log.debugs().length, 2);
});

test('B10 §10-3: scheduleGuarded 排未来任务，回调校验通过后调用 onFire(current)', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const task = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(task);

  /** @type {object[]} */
  const fired = [];
  scheduleGuarded(ctx, task, 11_000, (current) => fired.push(current));

  assert.equal(timer.size(), 1);
  const entry = timer.get('t1', TRIGGER);
  assert.equal(entry.taskId, 't1');
  assert.equal(entry.slot, TRIGGER);
  assert.equal(entry.at, 11_000);

  timer.fire('t1', TRIGGER);
  assert.deepEqual(fired, [task]);
});

test('B10 §10-3: 回调读取 B09 当前 Task 而不是捕获对象', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const captured = makeTask({ taskId: 't1', version: 3 });
  taskStorage.putTask(captured);

  /** @type {object[]} */
  const fired = [];
  scheduleGuarded(ctx, captured, 11_000, (current) => fired.push(current));

  const fresh = makeTask({ taskId: 't1', version: 3, triggerConfig: { kind: 'at', at: 'fresh' } });
  taskStorage.putTask(fresh);
  timer.fire('t1', TRIGGER);

  assert.equal(fired.length, 1);
  assert.equal(fired[0], fresh, 'onFire 必须收到 getTaskById 返回的当前对象');
});

test('B10 §10-3: 任务已删除 → 回调丢弃，不调用 onFire、不 rearm', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);

  const fired = [];
  scheduleGuarded(ctx, task, 11_000, (current) => fired.push(current));
  taskStorage.removeTask('t1');
  timer.fire('t1', TRIGGER);

  assert.deepEqual(fired, []);
  assert.equal(timer.size(), 0, '回调内不能重新插槽');
  assert.equal(timer.inserts().length, 1, '只有最初一次 insert');
});

test('B10 §10-3: 任务停用 → 回调丢弃', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const task = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(task);

  const fired = [];
  scheduleGuarded(ctx, task, 11_000, (current) => fired.push(current));
  taskStorage.putTask(makeTask({ taskId: 't1', version: 1, available: false }));
  timer.fire('t1', TRIGGER);

  assert.deepEqual(fired, []);
});

test('B10 §10-3: 版本变化 → 回调丢弃', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const task = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(task);

  const fired = [];
  scheduleGuarded(ctx, task, 11_000, (current) => fired.push(current));
  taskStorage.putTask(makeTask({ taskId: 't1', version: 2 }));
  timer.fire('t1', TRIGGER);

  assert.deepEqual(fired, []);
});

test('B10 §10-3: 已有 trigger 槽时先 delete 再 insert，并 log warn；旧回调不再执行', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const log = makeLogger();
  const ctx = makeContext({ clock, timer, taskStorage, logger: log.logger });
  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);

  const stale = [];
  timer.insert('t1', TRIGGER, 10_500, () => stale.push('stale'));

  const fired = [];
  scheduleGuarded(ctx, task, 11_000, (current) => fired.push(current));

  assert.deepEqual(timer.ops(), ['insert', 'hasTask', 'delete', 'insert']);
  assert.equal(log.warnings().length, 1);
  assert.equal(timer.size(), 1);
  assert.equal(timer.get('t1', TRIGGER).at, 11_000);

  timer.fire('t1', TRIGGER);
  assert.deepEqual(stale, [], '旧闭包已被删除');
  assert.deepEqual(fired, [task]);
});

test('B10 §10-3: onFire 抛错不吞，向上交给 B02 onError', () => {
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const ctx = makeContext({ clock, timer, taskStorage });
  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);

  const boom = new Error('handler boom');
  scheduleGuarded(ctx, task, 11_000, () => {
    throw boom;
  });

  assert.throws(
    () => timer.fire('t1', TRIGGER),
    (error) => error === boom,
  );
});

test('B10 §10-6: buildTriggerMessage 构造完整 trigger 消息（无 probe）', () => {
  const task = makeTask({ taskId: 't1', sessionId: 's1', version: 4 });

  const message = buildTriggerMessage(task, { triggerUtcTime: 123_456 });

  assert.deepEqual(message, {
    opt: 'trigger',
    taskId: 't1',
    sessionId: 's1',
    taskVersion: 4,
    triggerUtcTime: 123_456,
    isSingleTask: false,
    isDelayWake: false,
  });
});

test('B10 §10-6: buildTriggerMessage 保留 sessionId=null、isSingleTask=true 与 probe', () => {
  const task = makeTask({ taskId: 't1', sessionId: null, version: 2 });
  const probe = {
    kind: 'shell',
    ok: true,
    stdout: 'hello',
    stderr: '',
    exitCode: 0,
    signal: null,
    truncated: false,
    timedOut: false,
    durationMs: 12,
  };

  const message = buildTriggerMessage(task, {
    triggerUtcTime: 999,
    isSingleTask: true,
    probe,
  });

  assert.deepEqual(message, {
    opt: 'trigger',
    taskId: 't1',
    sessionId: null,
    taskVersion: 2,
    triggerUtcTime: 999,
    isSingleTask: true,
    isDelayWake: false,
    probe,
  });
  assert.equal(message.probe, probe, 'probe 原样传递');
});

test('B10 §10-6: buildTriggerMessage 的 probe 为 null/undefined 时省略字段', () => {
  const task = makeTask({ taskId: 't1' });

  for (const probe of [undefined, null, false]) {
    const message = buildTriggerMessage(task, { triggerUtcTime: 1, probe });
    assert.equal(Object.hasOwn(message, 'probe'), false);
  }
});

test('B10 context: buildTriggerMessage 不修改 task', () => {
  const task = makeTask({ taskId: 't1', version: 7 });
  const before = JSON.stringify(task);

  buildTriggerMessage(task, { triggerUtcTime: 1, isSingleTask: true });

  assert.equal(JSON.stringify(task), before);
});

test('B10 context: Trigger 桩记录方法调用顺序（供 manager 测试复用）', () => {
  const trigger = makeTrigger({ types: ['at'] });
  const ctx = makeContext();

  trigger.getSupportTriggerType();
  trigger.validateConfig({});
  trigger.listen(ctx, makeTask());
  trigger.remove(ctx, makeTask());

  assert.deepEqual(trigger.calls.order, [
    'getSupportTriggerType',
    'validateConfig',
    'listen',
    'remove',
  ]);
});

test('B10 scheduleGuarded: 非有限 / 非数字的 at → TriggerCoreError invalid-input', () => {
  const ctx = makeContext();
  const task = makeTask({ taskId: 't1' });
  for (const at of [Number.NaN, Number.POSITIVE_INFINITY, '1000', null]) {
    assert.throws(
      () => scheduleGuarded(ctx, task, at, () => {}),
      (error) => error?.name === 'TriggerCoreError' && error.code === 'invalid-input',
      `应拒绝 at=${String(at)}`,
    );
  }
  assert.equal(ctx.timer.calls?.insert?.length ?? 0, 0, '非法 at 不能插槽');
});
