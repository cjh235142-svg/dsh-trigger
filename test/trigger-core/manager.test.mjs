import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { createTriggerManager } from '../../src/trigger-core/index.js';
import { scheduleGuarded } from '../../src/trigger-core/context.js';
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

const TRIGGER = SLOT.TRIGGER;

/**
 * 创建会真实排期（经 scheduleGuarded）的 manager + trigger 组合。
 *
 * @param {{
 *   timerHooks?: object,
 *   storageHooks?: object,
 *   triggerOptions?: object,
 *   clockValue?: number,
 * }} [options]
 */
function makeSchedulingHarness(options = {}) {
  const log = makeLogger();
  const clock = makeClock(options.clockValue ?? 10_000);
  const timer = makeTimer(options.timerHooks);
  const taskStorage = makeTaskStorage(options.storageHooks);
  const sendTrigger = makeSendTrigger();
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock,
    random: () => 0.5,
    timeZone: 'Asia/Shanghai',
    logger: log.logger,
    sendTrigger,
  });
  const trigger = makeTrigger({
    types: ['at'],
    onListen: (ctx, task) => {
      scheduleGuarded(ctx, task, ctx.clock.now() + 1_000, () => {});
    },
    onRemove: (ctx, task) => {
      if (ctx.timer.hasTask(task.taskId, TRIGGER)) {
        ctx.timer.delete(task.taskId, TRIGGER);
      }
    },
    ...options.triggerOptions,
  });
  manager.register(trigger);
  return { manager, trigger, timer, taskStorage, clock, log, sendTrigger };
}

// ---- listenTask / removeTask（§10-2、§10-7） ----

test('B10 §10-2: listenTask 按 triggerType 分派，先 validateConfig 再 listen，并注入完整 ctx', () => {
  const { manager, timer, taskStorage, clock, log } = makeManager();
  const trigger = makeTrigger({ types: ['at'] });
  manager.register(trigger);

  const task = makeTask({
    taskId: 't1',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:00:00' },
  });
  manager.listenTask(task);

  assert.deepEqual(trigger.calls.order, ['getSupportTriggerType', 'validateConfig', 'listen']);
  assert.equal(trigger.calls.validateConfig[0], task.config.triggerConfig);
  assert.equal(trigger.calls.listen.length, 1);

  const seen = trigger.calls.listen[0];
  assert.equal(seen.task, task);
  assert.equal(seen.ctx.timer, timer);
  assert.equal(seen.ctx.taskStorage, taskStorage);
  assert.equal(seen.ctx.clock, clock);
  assert.equal(seen.ctx.timeZone, 'Asia/Shanghai');
  assert.equal(seen.ctx.random(), 0.25);
  assert.equal(typeof seen.ctx.logger.debug, 'function');
  assert.equal(typeof seen.ctx.sendTrigger, 'function');
  assert.equal(log.errors().length, 0);
});

test('B10 §10-2: 未注册 triggerType → log error、不排期、不抛错', () => {
  const { manager, timer, log } = makeManager();
  manager.register(makeTrigger({ types: ['at'] }));

  assert.doesNotThrow(() => manager.listenTask(makeTask({ taskId: 't9', triggerType: 'unknown' })));

  assert.equal(timer.inserts().length, 0);
  assert.equal(timer.size(), 0);
  assert.equal(log.errors().length, 1);
  assert.match(log.text('error'), /unknown/);
  assert.match(log.text('error'), /t9/);
});

test('B10 §10-2: validateConfig 抛错 → log error、不 listen、不抛错', () => {
  const { manager, timer, log } = makeManager();
  const boom = new Error('bad trigger config');
  const trigger = makeTrigger({ types: ['at'], validateError: boom });
  manager.register(trigger);

  const task = makeTask({ taskId: 't1', triggerType: 'at' });

  assert.doesNotThrow(() => manager.listenTask(task));
  assert.equal(trigger.calls.validateConfig.length, 1);
  assert.equal(trigger.calls.listen.length, 0);
  assert.equal(timer.size(), 0);
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 §10-7: trigger.listen 抛错 → log error，不影响同 manager 的其它任务', () => {
  const { manager, log } = makeManager();
  const boom = new Error('listen boom');
  let attempts = 0;
  const trigger = makeTrigger({
    types: ['at'],
    onListen() {
      attempts += 1;
      if (attempts === 1) {
        throw boom;
      }
    },
  });
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenTask(makeTask({ taskId: 'bad' })));
  assert.doesNotThrow(() => manager.listenTask(makeTask({ taskId: 'good' })));

  assert.equal(trigger.calls.listen.length, 2);
  assert.equal(trigger.calls.listen[1].task.taskId, 'good');
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 §10-2: available=false 的 task 不 validate/listen（只 debug）', () => {
  const { manager, log } = makeManager();
  const trigger = makeTrigger({ types: ['at'] });
  manager.register(trigger);

  manager.listenTask(makeTask({ taskId: 't1', available: false }));

  assert.equal(trigger.calls.validateConfig.length, 0);
  assert.equal(trigger.calls.listen.length, 0);
  assert.equal(log.errors().length, 0);
  assert.equal(log.debugs().length, 1);
});

test('B10 §10-2: 畸形 task 不抛错（null/数字/缺 config）', () => {
  const { manager, log } = makeManager();
  manager.register(makeTrigger({ types: ['at'] }));

  for (const task of [undefined, null, 42, {}, { taskId: 'x' }, { taskId: 'x', available: true }]) {
    assert.doesNotThrow(() => manager.listenTask(task));
  }
  assert.ok(log.errors().length >= 3, '至少畸形对象应记录 error');
});

test('B10 §10-7: removeTask 调用子类 remove；子类抛错只 log，不向外抛', () => {
  const { manager, log } = makeManager();
  const task = makeTask({ taskId: 't1' });
  const trigger = makeTrigger({ types: ['at'] });
  manager.register(trigger);
  manager.listenTask(task);

  manager.removeTask(task);
  assert.equal(trigger.calls.remove.length, 1);
  assert.equal(trigger.calls.remove[0].task, task);
  assert.equal(trigger.calls.remove[0].ctx.timer, trigger.calls.listen[0].ctx.timer);

  const boom = new Error('remove boom');
  const badTrigger = makeTrigger({ types: ['after'], removeError: boom });
  manager.register(badTrigger);
  const badTask = makeTask({ taskId: 't2', triggerType: 'after' });
  manager.listenTask(badTask);

  assert.doesNotThrow(() => manager.removeTask(badTask));
  assert.equal(badTrigger.calls.remove.length, 1);
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 §10-7: removeTask 未注册类型 / 畸形 task / 关闭后调用均不抛错', () => {
  const { manager, log } = makeManager();
  manager.register(makeTrigger({ types: ['at'] }));

  assert.doesNotThrow(() => manager.removeTask(makeTask({ triggerType: 'unknown' })));
  assert.equal(log.errors().length, 1);
  assert.doesNotThrow(() => manager.removeTask(undefined));
  assert.doesNotThrow(() => manager.removeTask(null));
  assert.ok(log.errors().length >= 3, '畸形 task 只 log，不抛错');

  manager.close();
  const errorsBeforeClose = log.errors().length;
  assert.doesNotThrow(() => manager.removeTask(makeTask()));
  assert.equal(log.errors().length, errorsBeforeClose, '关闭后 remove 不应再分派或报错');
});

// ---- updateTask（§10-4） ----

test('B10 §10-4: updateTask 先删旧 trigger 槽，再读最新 task，再按新配置重建', () => {
  const order = [];
  const { manager, trigger, timer, taskStorage } = makeSchedulingHarness({
    timerHooks: {
      onDelete: ({ taskId }) => order.push(`timer:delete:${taskId}`),
    },
    storageHooks: {
      onGetTaskById: (taskId) => order.push(`storage:get:${taskId}`),
    },
  });

  const v1 = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(v1);
  manager.listenTask(v1);
  assert.equal(timer.has('t1', TRIGGER), true);
  assert.equal(trigger.calls.listen.length, 1);

  order.length = 0;
  const v2 = makeTask({ taskId: 't1', version: 2, triggerConfig: { kind: 'at', at: 'v2' } });
  taskStorage.putTask(v2);
  manager.updateTask('t1');

  assert.deepEqual(order, ['timer:delete:t1', 'storage:get:t1'], '顺序必须是先删槽再读任务');
  assert.equal(trigger.calls.remove.length, 1);
  assert.equal(trigger.calls.remove[0].task, v1, 'remove 应收到旧 Task');
  assert.equal(trigger.calls.listen.length, 2);
  assert.equal(trigger.calls.listen[1].task, v2, 'listen 应收到新 Task');
  assert.equal(trigger.calls.validateConfig.at(-1), v2.config.triggerConfig);
  assert.equal(timer.has('t1', TRIGGER), true);
  assert.equal(timer.get('t1', TRIGGER).at, 11_000);
});

test('B10 §10-4: updateTask 时任务已删除 → 只删旧槽，不 listen', () => {
  const { manager, trigger, timer, taskStorage, log } = makeSchedulingHarness();
  const v1 = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(v1);
  manager.listenTask(v1);
  assert.equal(timer.has('t1', TRIGGER), true);

  taskStorage.removeTask('t1');
  manager.updateTask('t1');

  assert.equal(trigger.calls.remove.length, 1);
  assert.equal(trigger.calls.remove[0].task, v1);
  assert.equal(trigger.calls.listen.length, 1, '任务已删不能重建');
  assert.equal(timer.has('t1', TRIGGER), false);
  assert.ok(log.debugs().length >= 1);
});

test('B10 §10-4: updateTask 时任务 available=false → 删旧槽，不 validate/listen', () => {
  const { manager, trigger, timer, taskStorage } = makeSchedulingHarness();
  const v1 = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(v1);
  manager.listenTask(v1);

  const v2 = makeTask({ taskId: 't1', version: 2, available: false });
  taskStorage.putTask(v2);
  manager.updateTask('t1');

  assert.equal(trigger.calls.remove.length, 1);
  assert.equal(trigger.calls.validateConfig.length, 1, '只应有最初 listen 那次 validate');
  assert.equal(trigger.calls.listen.length, 1);
  assert.equal(timer.has('t1', TRIGGER), false);
});

test('B10 §10-4: updateTask 时旧任务从未 listen（也不存在）→ 不抛错、不 listen', () => {
  const { manager, trigger, timer, log } = makeSchedulingHarness();

  assert.doesNotThrow(() => manager.updateTask('missing'));

  assert.equal(trigger.calls.listen.length, 0);
  assert.equal(timer.size(), 0);
  assert.equal(log.errors().length, 0);
});

test('B10 §10-4: updateTask 改变 triggerType → 旧子类 remove、新子类 listen', () => {
  const { manager, trigger: atTrigger, timer, taskStorage } = makeSchedulingHarness();
  const cronTrigger = makeTrigger({ types: ['cron'] });
  manager.register(cronTrigger);

  const v1 = makeTask({ taskId: 't1', version: 1, triggerType: 'at' });
  taskStorage.putTask(v1);
  manager.listenTask(v1);

  const v2 = makeTask({ taskId: 't1', version: 2, triggerType: 'cron' });
  taskStorage.putTask(v2);
  manager.updateTask('t1');

  assert.equal(atTrigger.calls.listen.length, 1);
  assert.equal(atTrigger.calls.remove.length, 1);
  assert.equal(atTrigger.calls.remove[0].task, v1);
  assert.equal(cronTrigger.calls.validateConfig.length, 1);
  assert.equal(cronTrigger.calls.validateConfig[0], v2.config.triggerConfig);
  assert.equal(cronTrigger.calls.listen.length, 1);
  assert.equal(cronTrigger.calls.listen[0].task, v2);
  assert.equal(timer.has('t1', TRIGGER), false, '旧 at 槽已删除；cron 桩不排期');
});

test('B10 §10-4/§10-7: updateTask 时旧子类 remove 抛错 → log 后继续重建新任务', () => {
  const boom = new Error('remove boom');
  const { manager, trigger, timer, taskStorage, log } = makeSchedulingHarness({
    triggerOptions: {
      onRemove() {
        throw boom;
      },
    },
  });

  const v1 = makeTask({ taskId: 't1', version: 1 });
  taskStorage.putTask(v1);
  manager.listenTask(v1);
  assert.equal(timer.has('t1', TRIGGER), true);

  const v2 = makeTask({ taskId: 't1', version: 2 });
  taskStorage.putTask(v2);

  assert.doesNotThrow(() => manager.updateTask('t1'));

  assert.equal(trigger.calls.remove.length, 1);
  assert.equal(trigger.calls.listen.length, 2, 'remove 失败不能阻止新配置 listen');
  assert.equal(trigger.calls.listen[1].task, v2);
  assert.ok(log.errors().some((entry) => entry.args.includes(boom)));
  assert.equal(timer.get('t1', TRIGGER).at, 11_000);
});

// ---- listenAll（§10-5） ----

test('B10 §10-5: listenAll 遍历 global + 全部 session，只排期 available 任务', () => {
  const taskStorage = makeTaskStorage();
  taskStorage
    .setTasks(null, [
      makeTask({ taskId: 'g1' }),
      makeTask({ taskId: 'g2', available: false }),
    ])
    .setTasks('s1', [makeTask({ taskId: 's1t', sessionId: 's1' })])
    .setTasks('s2', [makeTask({ taskId: 's2t', sessionId: 's2', available: false })]);

  const { manager, log } = makeManager({ taskStorage });
  const trigger = makeTrigger();
  manager.register(trigger);

  manager.listenAll();

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId),
    ['g1', 's1t'],
  );
  assert.equal(log.errors().length, 0);
});

test('B10 §10-5: listenAll 单个子类 listen 抛错不影响其它任务', () => {
  const taskStorage = makeTaskStorage();
  taskStorage
    .setTasks(null, [
      makeTask({ taskId: 'g1' }),
      makeTask({ taskId: 'g2' }),
    ])
    .setTasks('s1', [makeTask({ taskId: 's1t', sessionId: 's1' })]);

  const { manager, log } = makeManager({ taskStorage });
  const boom = new Error('listen boom');
  const trigger = makeTrigger({
    onListen(_ctx, task) {
      if (task.taskId === 'g1') {
        throw boom;
      }
    },
  });
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId),
    ['g1', 'g2', 's1t'],
  );
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 §10-5: listenAll 单个 scope 迭代器抛错不影响其它 scope', () => {
  const boom = new Error('iterator boom');
  const taskStorage = makeTaskStorage({
    iteratorErrors: new Map([['session:s1', boom]]),
  });
  taskStorage
    .setTasks(null, [makeTask({ taskId: 'g1' })])
    .setTasks('s1', [makeTask({ taskId: 's1t', sessionId: 's1' })])
    .setTasks('s2', [makeTask({ taskId: 's2t', sessionId: 's2' })]);

  const { manager, log } = makeManager({ taskStorage });
  const trigger = makeTrigger();
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());

  assert.deepEqual(
    trigger.calls.listen.map(({ task }) => task.taskId).sort(),
    ['g1', 's2t'],
  );
  assert.equal(log.errors().length, 1);
  assert.ok(log.errors()[0].args.includes(boom));
});

test('B10 §10-5: listenAll 中 listSessions 抛错 → global 仍然被遍历', () => {
  const boom = new Error('listSessions boom');
  const taskStorage = makeTaskStorage({ listSessionsError: boom });
  taskStorage.setTasks(null, [makeTask({ taskId: 'g1' })]);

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

test('B10 §10-5: 空 taskStorage 的 listenAll / close 后的 listenAll 均安全', () => {
  const { manager, taskStorage, log } = makeManager();
  const trigger = makeTrigger();
  manager.register(trigger);

  assert.doesNotThrow(() => manager.listenAll());
  assert.equal(trigger.calls.listen.length, 0);

  taskStorage.setTasks(null, [makeTask({ taskId: 'g1' })]);
  manager.close();
  const callsBefore = taskStorage.calls.length;
  assert.doesNotThrow(() => manager.listenAll());
  assert.equal(trigger.calls.listen.length, 0);
  assert.equal(taskStorage.calls.length, callsBefore, 'close 后 listenAll 不应再读存储');
  assert.equal(log.errors().length, 0);
});

// ---- close（§10-8） ----

test('B10 §10-8: close 清空注册表与内部状态；之后 manager 方法不再分派', () => {
  const { manager, trigger, timer, taskStorage } = makeSchedulingHarness();
  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);
  manager.listenTask(task);

  assert.equal(timer.has('t1', TRIGGER), true);
  manager.close();

  assert.equal(manager.getTriggerType('at'), undefined, 'close 清空类型表');
  assert.equal(manager.getTriggerType('cron'), undefined);

  assert.doesNotThrow(() => manager.listenTask(task));
  assert.equal(trigger.calls.listen.length, 1, 'close 后 listenTask 不再分派');

  assert.doesNotThrow(() => manager.removeTask(task));
  assert.equal(trigger.calls.remove.length, 0, 'close 后 removeTask 不再分派');

  assert.doesNotThrow(() => manager.updateTask('t1'));
  assert.equal(trigger.calls.listen.length, 1, 'close 后 updateTask 不再分派');

  assert.doesNotThrow(() => manager.close());
});

test('B10 §10-8: close 不主动碰 timer（不删槽；由 B19 先 timer.close）', () => {
  const { manager, timer, taskStorage } = makeSchedulingHarness();
  const task = makeTask({ taskId: 't1' });
  taskStorage.putTask(task);
  manager.listenTask(task);

  const opsBefore = timer.ops().length;
  manager.close();

  assert.equal(timer.ops().length, opsBefore, 'manager.close 不应调用 timer');
  assert.equal(timer.has('t1', TRIGGER), true);
});

test('B10 manager: listen 半成功（先插槽再抛错）→ 回滚子类 remove 与 timer 槽', () => {
  const log = makeLogger();
  const clock = makeClock(10_000);
  const timer = makeTimer();
  const taskStorage = makeTaskStorage();
  const sendTrigger = makeSendTrigger();
  const halfFailed = makeTrigger({
    types: ['at'],
    onListen: (ctx, task) => {
      // 先模拟子类插入 trigger 槽，再抛错（半成功）
      scheduleGuarded(ctx, task, clock.now() + 1_000, () => {});
      throw new Error('listen boom after slot');
    },
  });
  const manager = createTriggerManager({
    timer,
    taskStorage,
    clock,
    random: () => 0.25,
    timeZone: 'Asia/Shanghai',
    logger: log.logger,
    sendTrigger,
  });
  manager.register(halfFailed);

  const task = makeTask({ taskId: 'half', triggerType: 'at', config: { triggerType: 'at', triggerConfig: {} } });
  manager.listenTask(task);

  assert.equal(halfFailed.calls.order.includes('listen'), true);
  assert.equal(halfFailed.calls.order.includes('remove'), true, '失败后应调用子类 remove 清理');
  assert.equal(timer.hasTask('half', TRIGGER), false, '失败后 trigger 槽必须清空');
  assert.equal(log.errors().length >= 1, true);
});
