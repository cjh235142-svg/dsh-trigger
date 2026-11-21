import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import { AtTrigger, AfterTrigger } from '../../src/trigger-time/at.js';
import { DAY_MS } from '../../src/trigger-time/time.js';
import { makeHarness, makeTask } from './helpers.mjs';

const TRIGGER = SLOT.TRIGGER;
const NEW_YORK = 'America/New_York';

/**
 * @param {object} [overrides]
 */
function makeAtTask(overrides = {}) {
  const { triggerConfig = { kind: 'at', at: '2026-01-01T09:30:00' }, ...rest } = overrides;
  return makeTask({ triggerType: 'at', triggerConfig, ...rest });
}

test('B11 §10-8: at 未来时间按 IANA 时区换算后插入 trigger 槽', () => {
  const harness = makeHarness({ timeZone: NEW_YORK });
  const trigger = new AtTrigger();
  const task = makeAtTask();
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  // 2026-01-01 09:30 America/New_York（EST，UTC-5）→ 14:30Z
  assert.equal(harness.timer.inserts().length, 1);
  assert.equal(harness.timer.inserts()[0].slot, TRIGGER);
  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 0, 1, 14, 30, 0));
  assert.equal(harness.log.debugs().length, 0);
});

test('B11 §10-8: at 已过期（epoch <= now）→ 跳过，不排期不发信号，log debug', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AtTrigger();
  // now = 2026-01-01T00:00:00Z
  const task = makeAtTask({ triggerConfig: { kind: 'at', at: '2025-12-31T23:59:59' } });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.sendTrigger.messages.length, 0);
  assert.ok(harness.log.debugs().length >= 1);
  assert.match(harness.log.text('debug'), new RegExp(task.taskId));
});

test('B11 §10-8: at 恰好等于 now 也视为过期（<= now）', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const task = makeTask({
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:00:00' },
  });
  harness.taskStorage.putTask(task);

  new AtTrigger().listen(harness.ctx, task);

  assert.equal(harness.timer.size(), 0);
});

test('B11 §10-8: at 落在 DST spring-forward gap → 视为过期跳过', () => {
  // now 在 2026-03-08 00:00Z（纽约 3 月 7 日 19:00）
  const harness = makeHarness({
    timeZone: NEW_YORK,
    now: Date.UTC(2026, 2, 8, 0, 0, 0),
  });
  const trigger = new AtTrigger();
  const task = makeAtTask({ triggerConfig: { kind: 'at', at: '2026-03-08T02:30:00' } });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.sendTrigger.messages.length, 0);
  assert.match(harness.log.text('debug'), /gap|DST|不存在|跳过/);
});

test('B11 §10-8: at 落在 DST fall-back overlap → 取较早瞬间 05:30Z', () => {
  const harness = makeHarness({
    timeZone: NEW_YORK,
    now: Date.UTC(2026, 9, 31, 12, 0, 0),
  });
  const trigger = new AtTrigger();
  const task = makeAtTask({ triggerConfig: { kind: 'at', at: '2026-11-01T01:30:00' } });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.inserts().length, 1);
  assert.equal(harness.timer.get(task.taskId).at, Date.UTC(2026, 10, 1, 5, 30, 0));
});

test('B11 §10-8: at 触发后发消息、不 rearm，消息 isSingleTask=true', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AtTrigger();
  const task = makeTask({
    taskId: 'at-1',
    sessionId: 's-1',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:01:00' },
    version: 7,
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);
  const scheduledAt = harness.timer.get(task.taskId).at;
  harness.clock.set(scheduledAt);
  harness.timer.fire(task.taskId);

  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.sendTrigger.messages.length, 1);
  assert.deepEqual(harness.sendTrigger.messages[0], {
    opt: 'trigger',
    taskId: 'at-1',
    sessionId: 's-1',
    taskVersion: 7,
    triggerUtcTime: scheduledAt,
    isSingleTask: true,
    isDelayWake: false,
  });
});

test('B11 §10-12: at 的 isSingleShot=true，periodic/cron（另测）为 false', () => {
  const trigger = new AtTrigger();
  assert.equal(trigger.isSingleShot(makeTask({ triggerType: 'at' })), true);
});

test('B11 §10-8: at.nextAt 未来返回 epoch；过期/gap 返回 null', () => {
  const harness = makeHarness({ timeZone: NEW_YORK });
  const trigger = new AtTrigger();

  const future = makeTask({
    triggerConfig: { kind: 'at', at: '2026-01-01T09:30:00' },
  });
  assert.equal(trigger.nextAt(harness.ctx, future), Date.UTC(2026, 0, 1, 14, 30, 0));

  const past = makeTask({ triggerConfig: { kind: 'at', at: '2025-01-01T00:00:00' } });
  assert.equal(trigger.nextAt(harness.ctx, past), null);

  const gap = makeTask({ triggerConfig: { kind: 'at', at: '2026-03-08T02:30:00' } });
  assert.equal(trigger.nextAt(harness.ctx, gap), null);
});

test('B11 at/after: remove 仅在 trigger 槽存在时删除，缺失时静默', () => {
  for (const trigger of [new AtTrigger(), new AfterTrigger()]) {
    const harness = makeHarness({ timeZone: 'UTC' });
    const task = makeTask({ taskId: `remove-${trigger.getSupportTriggerType()[0]}` });

    // 没有槽：不调用 delete，也不抛错。
    assert.doesNotThrow(() => trigger.remove(harness.ctx, task));
    assert.equal(harness.timer.deletes().length, 0);

    harness.timer.insert(task.taskId, TRIGGER, harness.clock.now() + 1000, () => {});
    assert.doesNotThrow(() => trigger.remove(harness.ctx, task));
    assert.equal(harness.timer.size(), 0);
    assert.equal(harness.timer.deletes().length, 1);
  }
});

test('B11: remove 时 hasTask 抛错被静默吞掉', () => {
  const harness = makeHarness({
    timer: {
      insert() {},
      delete() {
        throw new Error('should not delete');
      },
      hasTask() {
        throw new Error('timer closed');
      },
    },
  });
  assert.doesNotThrow(() => new AtTrigger().remove(harness.ctx, makeTask({})));
});

// ---- after ----

test('B11 §10-9: after 配置保存 delay，listen 时排期 now + delayMs', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AfterTrigger();
  const now = harness.clock.now();
  const task = makeTask({
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 5000 },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.inserts().length, 1);
  assert.equal(harness.timer.get(task.taskId).at, now + 5000);
  // 配置本身不被改写。
  assert.deepEqual(task.config.triggerConfig, { kind: 'after', delayMs: 5000 });
});

test('B11 §10-9: after 最小 1s、最大 365d clamp', () => {
  const cases = [
    [10, 1000],
    [1, 1000],
    [5000, 5000],
    [400 * DAY_MS, 365 * DAY_MS],
  ];
  for (const [delayMs, expected] of cases) {
    const harness = makeHarness({ timeZone: 'UTC' });
    const trigger = new AfterTrigger();
    const now = harness.clock.now();
    const task = makeTask({
      triggerType: 'after',
      triggerConfig: { kind: 'after', delayMs },
    });
    harness.taskStorage.putTask(task);

    trigger.listen(harness.ctx, task);

    assert.equal(harness.timer.get(task.taskId).at, now + expected, String(delayMs));
    assert.equal(trigger.nextAt(harness.ctx, task), now + expected, String(delayMs));
  }
});

test('B11 §10-9: after 触发后发消息、不 rearm，isSingleTask=true', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AfterTrigger();
  const task = makeTask({
    taskId: 'after-1',
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 2000 },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);
  const scheduledAt = harness.timer.get(task.taskId).at;
  harness.clock.set(scheduledAt);
  harness.timer.fire(task.taskId);

  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.sendTrigger.messages.length, 1);
  assert.equal(harness.sendTrigger.messages[0].isSingleTask, true);
  assert.equal(harness.sendTrigger.messages[0].triggerUtcTime, scheduledAt);
});

test('B11 §10-9: after 按 listen 时刻重新计时（重启不重置绝对时间）', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AfterTrigger();
  const task = makeTask({
    triggerType: 'after',
    triggerConfig: { kind: 'after', delayMs: 60_000 },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);
  const first = harness.timer.get(task.taskId).at;
  assert.equal(first, harness.clock.now() + 60_000);

  harness.clock.advance(10_000);
  trigger.remove(harness.ctx, task);
  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.get(task.taskId).at, harness.clock.now() + 60_000);
  assert.equal(harness.timer.get(task.taskId).at, first + 10_000);
});

test('B11 §10-12: after.isSingleShot=true', () => {
  assert.equal(new AfterTrigger().isSingleShot(makeTask({ triggerType: 'after' })), true);
});

test('B11: scheduleGuarded 版本护栏 — 触发前任务被更新则丢弃', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AtTrigger();
  const task = makeTask({
    taskId: 'guard-1',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:01:00' },
    version: 1,
  });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  harness.taskStorage.putTask(
    makeTask({
      taskId: 'guard-1',
      triggerType: 'at',
      triggerConfig: { kind: 'at', at: '2026-01-01T00:01:00' },
      version: 2,
    }),
  );

  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
});

test('B11: scheduleGuarded 任务被删除后触发 → 丢弃', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new AtTrigger();
  const task = makeTask({
    taskId: 'gone-1',
    triggerType: 'at',
    triggerConfig: { kind: 'at', at: '2026-01-01T00:01:00' },
  });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  harness.taskStorage.removeTask(task.taskId);
  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 0);
});
