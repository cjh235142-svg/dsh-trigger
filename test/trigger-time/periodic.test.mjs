import test from 'node:test';
import assert from 'node:assert/strict';

import { SLOT } from '../../src/contracts/index.js';
import {
  PeriodicTrigger,
  RandomTrigger,
  computePeriodicDelay,
} from '../../src/trigger-time/periodic.js';
import {
  applyJitter,
  sampleExponential,
  sampleNormal,
  sampleRandomDelay,
  sampleUniform,
} from '../../src/trigger-time/random.js';
import { DAY_MS, HOUR_MS } from '../../src/trigger-time/time.js';
import { makeHarness, makeTask } from './helpers.mjs';

const TRIGGER = SLOT.TRIGGER;

/**
 * @param {object} [overrides]
 */
function makePeriodicTask(overrides = {}) {
  const { triggerConfig = { kind: 'periodic', intervalMs: 5000 }, ...rest } = overrides;
  return makeTask({ triggerType: 'periodic', triggerConfig, ...rest });
}

// ---- 纯采样函数 ----

test('B11 §10-10: sampleUniform 在 [min,max] 内按 random 线性插值', () => {
  assert.equal(sampleUniform(2000, 6000, () => 0), 2000);
  assert.equal(sampleUniform(2000, 6000, () => 0.5), 4000);
  assert.equal(sampleUniform(2000, 6000, () => 0.999), 2000 + 4000 * 0.999);
});

test('B11 §10-10: sampleNormal 用 Box-Muller，结果截断到 >= 1', () => {
  const sequence = [0.5, 0];
  let index = 0;
  const value = sampleNormal(5000, 1000, () => sequence[index++]);
  // z = sqrt(-2*ln(0.5)) * cos(0) = 1.177410...
  const expected = 5000 + 1000 * Math.sqrt(-2 * Math.log(0.5));
  assert.ok(Math.abs(value - expected) < 1e-9, `${value} vs ${expected}`);

  // 极端负样本仍截断到 1（u1=0.5, u2=0.5 → cos(π) = -1）。
  let negativeIndex = 0;
  const negativeSequence = [0.5, 0.5];
  assert.equal(
    sampleNormal(1, 1000, () => negativeSequence[negativeIndex++]),
    1,
  );
  // random 返回边界 0/1 不产生 NaN/Infinity。
  assert.ok(Number.isFinite(sampleNormal(1000, 10, () => 0)));
  assert.ok(Number.isFinite(sampleNormal(1000, 10, () => 1)));
});

test('B11 §10-10: sampleExponential 公式 -mean*ln(1-r)，r=0 时兜底 1ms', () => {
  assert.equal(sampleExponential(1000, () => 0), 1);
  const value = sampleExponential(1000, () => 0.5);
  assert.ok(Math.abs(value - 1000 * Math.log(2)) < 1e-9);
  // 负 random 产生负值 → 截断到 1。
  assert.equal(sampleExponential(1000, () => -1), 1);
  // 非有限输入 → NaN，由 sampleRandomDelay 用 fallback 兜底。
  assert.equal(sampleRandomDelay({ kind: 'exponential', meanMs: 1000 }, () => Number.NaN, 5000), 5000);
});

test('B11 §10-10: sampleRandomDelay 采样非有限/<=0 时用 interval 兜底', () => {
  const fallback = 5000;
  // uniform 的 NaN 结果
  assert.equal(
    sampleRandomDelay({ kind: 'uniform', minMs: 1000, maxMs: 2000 }, () => Number.NaN, fallback),
    fallback,
  );
  // normal 的 Infinity 结果（stddev 极大）
  assert.equal(
    sampleRandomDelay(
      { kind: 'normal', meanMs: 1000, stddevMs: 1e308 },
      () => Number.NaN,
      fallback,
    ),
    fallback,
  );
  // 正常采样
  assert.equal(
    sampleRandomDelay({ kind: 'uniform', minMs: 1000, maxMs: 3000 }, () => 0.5, fallback),
    2000,
  );
});

test('B11 §10-10: applyJitter 在 base 上叠加 uniform(-jitter,+jitter)，结果 >= 1', () => {
  assert.equal(applyJitter(10_000, 2000, () => 0), 8000);
  assert.equal(applyJitter(10_000, 2000, () => 0.5), 10_000);
  assert.equal(applyJitter(10_000, 2000, () => 0.999), 10_000 + 2000 * 0.998);
  // 0 抖动 = 原值
  assert.equal(applyJitter(10_000, 0, () => 0), 10_000);
  // 抖动大于 base 时截断到 1
  assert.equal(applyJitter(500, 5000, () => 0), 1);
  // random 非有限 → 不抖动
  assert.equal(applyJitter(10_000, 2000, () => Number.NaN), 10_000);
});

test('B11 §10-10: computePeriodicDelay 固定间隔 + clamp [1s,24h]', () => {
  assert.equal(computePeriodicDelay({ kind: 'periodic', intervalMs: 5000 }, () => 0.5), 5000);
  assert.equal(computePeriodicDelay({ kind: 'periodic', intervalMs: 10 }, () => 0.5), 1000);
  assert.equal(
    computePeriodicDelay({ kind: 'periodic', intervalMs: 400 * HOUR_MS }, () => 0.5),
    24 * HOUR_MS,
  );
});

test('B11 §10-10: computePeriodicDelay 抖动与随机分布组合', () => {
  // interval 10s + jitter 2s, random 0 → 8s
  assert.equal(
    computePeriodicDelay({ kind: 'periodic', intervalMs: 10_000, jitterMs: 2000 }, () => 0),
    8000,
  );
  // interval 10s + jitter 2s, random 0.5 → 10s
  assert.equal(
    computePeriodicDelay({ kind: 'periodic', intervalMs: 10_000, jitterMs: 2000 }, () => 0.5),
    10_000,
  );
  // 纯 uniform 替代固定间隔：min 2s max 6s, random 0.5 → 4s
  assert.equal(
    computePeriodicDelay(
      {
        kind: 'periodic',
        intervalMs: 30_000,
        random: { kind: 'uniform', minMs: 2000, maxMs: 6000 },
      },
      () => 0.5,
    ),
    4000,
  );
  // 采样非法 → interval 兜底
  assert.equal(
    computePeriodicDelay(
      {
        kind: 'periodic',
        intervalMs: 30_000,
        random: { kind: 'uniform', minMs: 2000, maxMs: 6000 },
      },
      () => Number.NaN,
    ),
    30_000,
  );
});

// ---- Trigger 生命周期 ----

test('B11 §10-10: periodic listen 固定间隔插入 trigger 槽，isSingleShot=false', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask();
  harness.taskStorage.putTask(task);
  const now = harness.clock.now();

  assert.equal(trigger.isSingleShot(task), false);
  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.inserts().length, 1);
  assert.equal(harness.timer.get(task.taskId).at, now + 5000);
});

test('B11 §10-10: periodic 触发时先 rearm 再发消息，每次 now+delay', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({
    taskId: 'periodic-1',
    triggerConfig: { kind: 'periodic', intervalMs: 5000 },
  });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  const firstAt = harness.timer.get(task.taskId).at;
  harness.clock.set(firstAt);

  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 1);
  assert.equal(harness.sendTrigger.messages[0].isSingleTask, false);
  assert.equal(harness.sendTrigger.messages[0].triggerUtcTime, firstAt);
  assert.equal(harness.timer.inserts().length, 2, '应重新插入一次 trigger 槽');
  assert.equal(harness.timer.get(task.taskId).at, firstAt + 5000);
});

test('B11 §10-10: periodic 回调内 rearm 先于 sendTrigger（发送时槽已存在）', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  /** @type {boolean | null} */
  let armedWhenSending = null;
  const sendTrigger = (message) => {
    armedWhenSending = harness.timer.has(message.taskId);
    harness.sendTrigger.messages.push(message);
  };
  harness.sendTrigger.messages = harness.sendTrigger.messages ?? [];

  const ctx = {
    ...harness.ctx,
    sendTrigger,
  };
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({ taskId: 'order-1' });
  harness.taskStorage.putTask(task);

  trigger.listen(ctx, task);
  harness.clock.advance(5000);
  harness.timer.fire(task.taskId);

  assert.equal(armedWhenSending, true);
  assert.equal(harness.timer.has(task.taskId), true);
});

test('B11 §10-10: periodic jitter 每次 rearm 重新采样', () => {
  const values = [0, 0.999];
  let index = 0;
  const harness = makeHarness({
    timeZone: 'UTC',
    random: () => values[Math.min(index++, values.length - 1)],
  });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({
    taskId: 'jitter-1',
    triggerConfig: { kind: 'periodic', intervalMs: 10_000, jitterMs: 2000 },
  });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  const firstAt = harness.timer.get(task.taskId).at;
  assert.equal(firstAt, harness.clock.now() + 8000); // random=0

  harness.clock.set(firstAt);
  harness.timer.fire(task.taskId);

  const secondAt = harness.timer.get(task.taskId).at;
  // random=0.999 → 10000 + 2000*(2*0.999-1)=11996
  assert.equal(secondAt, firstAt + 10_000 + 2000 * (2 * 0.999 - 1));
});

test('B11 §10-10: periodic jitter 大于 interval 时 delay 至少 1ms', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => 0 });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({
    taskId: 'clamp-1',
    triggerConfig: { kind: 'periodic', intervalMs: 1000, jitterMs: 1000 },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.get(task.taskId).at, harness.clock.now() + 1);
});

test('B11 §10-10: periodic 触发后 rearm 失败仍发消息（try/finally）', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({ taskId: 'rearm-fail' });
  harness.taskStorage.putTask(task);

  // 首次 listen 正常插入；fire 时让 rearm 的 insert 抛错。
  trigger.listen(harness.ctx, task);
  harness.timer.insert = () => {
    throw new Error('timer closed');
  };

  harness.clock.advance(5000);
  assert.throws(() => harness.timer.fire(task.taskId), /timer closed/);
  // rearm 抛错发生在 send 之前的 try 中，finally 仍发送。
  assert.equal(harness.sendTrigger.messages.length, 1);
});

test('B11 §10-10: periodic 触发前任务版本变化 → 不 rearm 不发消息', () => {
  const harness = makeHarness({ timeZone: 'UTC' });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({ taskId: 'version-1', version: 1 });
  harness.taskStorage.putTask(task);
  trigger.listen(harness.ctx, task);

  harness.taskStorage.putTask(
    makePeriodicTask({ taskId: 'version-1', version: 2 }),
  );
  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
});

test('B11 §10-10: periodic.nextAt = now + 采样 delay', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => 0.5 });
  const trigger = new PeriodicTrigger();
  const task = makePeriodicTask({
    triggerConfig: { kind: 'periodic', intervalMs: 5000, jitterMs: 1000 },
  });
  assert.equal(trigger.nextAt(harness.ctx, task), harness.clock.now() + 5000);
});

test('B11: periodic/random remove 删除已有槽，缺失时静默', () => {
  for (const trigger of [new PeriodicTrigger(), new RandomTrigger()]) {
    const harness = makeHarness({ timeZone: 'UTC' });
    const task = makeTask({ taskId: `periodic-remove-${trigger.getSupportTriggerType()[0]}` });

    assert.doesNotThrow(() => trigger.remove(harness.ctx, task));
    assert.equal(harness.timer.deletes().length, 0);

    harness.timer.insert(task.taskId, TRIGGER, harness.clock.now() + 1000, () => {});
    trigger.remove(harness.ctx, task);

    assert.equal(harness.timer.size(), 0);
    assert.equal(harness.timer.deletes().length, 1);
  }
});

test('B11 §10-12: periodic/random 的 isSingleShot=false; cron 另测', () => {
  const task = makePeriodicTask();
  assert.equal(new PeriodicTrigger().isSingleShot(task), false);
  assert.equal(new RandomTrigger().isSingleShot(task), false);
});

// ---- random 触发类型 ----

test('B11 §10-10: random 触发类型从 RandomSpec 采样，intervalMs 作兜底', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => 0.5 });
  const trigger = new RandomTrigger();
  const task = makeTask({
    taskId: 'random-1',
    triggerType: 'random',
    triggerConfig: {
      kind: 'random',
      intervalMs: 30_000,
      random: { kind: 'uniform', minMs: 2000, maxMs: 6000 },
    },
  });
  harness.taskStorage.putTask(task);
  const now = harness.clock.now();

  trigger.listen(harness.ctx, task);
  assert.equal(harness.timer.get(task.taskId).at, now + 4000);

  const firstAt = harness.timer.get(task.taskId).at;
  harness.clock.set(firstAt);
  harness.timer.fire(task.taskId);

  assert.equal(harness.sendTrigger.messages.length, 1);
  assert.equal(harness.sendTrigger.messages[0].isSingleTask, false);
  assert.equal(harness.timer.get(task.taskId).at, firstAt + 4000);
});

test('B11 §10-10: random 触发类型采样非法 → intervalMs 兜底', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => Number.NaN });
  const trigger = new RandomTrigger();
  const task = makeTask({
    taskId: 'random-fallback',
    triggerType: 'random',
    triggerConfig: {
      kind: 'random',
      intervalMs: 7000,
      random: { kind: 'uniform', minMs: 2000, maxMs: 6000 },
    },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);

  assert.equal(harness.timer.get(task.taskId).at, harness.clock.now() + 7000);
});

test('B11 §10-10: random 触发类型 exponential 分布可重复 rearm', () => {
  const harness = makeHarness({ timeZone: 'UTC', random: () => 0.5 });
  const trigger = new RandomTrigger();
  const task = makeTask({
    taskId: 'random-exp',
    triggerType: 'random',
    triggerConfig: {
      kind: 'random',
      intervalMs: 30_000,
      random: { kind: 'exponential', meanMs: 1000 },
    },
  });
  harness.taskStorage.putTask(task);

  trigger.listen(harness.ctx, task);
  const firstAt = harness.timer.get(task.taskId).at;
  assert.equal(firstAt, harness.clock.now() + Math.round(1000 * Math.log(2)));

  harness.clock.set(firstAt);
  harness.timer.fire(task.taskId);
  assert.equal(harness.timer.get(task.taskId).at, firstAt + Math.round(1000 * Math.log(2)));
});

test('B11: periodic 的 intervalMs 上限 clamp 到 24h、下限 clamp 到 1s', () => {
  assert.equal(
    computePeriodicDelay({ kind: 'periodic', intervalMs: 1 }, () => 0.5),
    1000,
  );
  assert.equal(
    computePeriodicDelay({ kind: 'periodic', intervalMs: 2 * DAY_MS }, () => 0.5),
    24 * HOUR_MS,
  );
});

test('B11 §5.3: random 与 jitterMs 同时指定时先采样再叠加抖动', () => {
  const config = {
    kind: 'periodic',
    intervalMs: 30_000,
    jitterMs: 1_000,
    random: { kind: 'uniform', minMs: 2_000, maxMs: 6_000 },
  };
  // uniform 0.5 → 4000；jitter 0.5 → +0 → 4000
  assert.equal(computePeriodicDelay(config, () => 0.5), 4_000);
  // uniform 0 → 2000；jitter 0 → -1000 → 1000
  assert.equal(computePeriodicDelay(config, () => 0), 1_000);
});
