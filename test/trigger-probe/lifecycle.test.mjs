/**
 * B13 §7.2/§7.5、§10-21/27：await 后版本/存在性/available/epoch 校验，remove，nextAt，单飞防御。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  flush,
  makeGate,
  makeHarness,
  makeSecurity,
  makeTask,
  shellResult,
} from './helpers.mjs';

/** @param {object} [overrides] */
const shellConfig = (overrides = {}) => ({
  kind: 'shell',
  command: 'uptime',
  intervalMs: 5_000,
  ...overrides,
});

/**
 * 让 task-1 进入在飞状态，返回 gate 与请求计数。
 *
 * @param {object} [options]
 */
function startFlight(options = {}) {
  const gate = makeGate();
  const security = makeSecurity().setShellHandler(() => gate.promise);
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig(options.config),
    security,
  });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  return { ...harness, gate, security };
}

/**
 * 把当前任务替换成新版本（模拟 B09 updateTask）。
 *
 * @param {object} harness
 * @param {object} [overrides]
 */
function replaceTask(harness, overrides = {}) {
  const current = harness.storage.get(harness.task.taskId);
  const next = makeTask({
    taskId: current.taskId,
    sessionId: current.sessionId,
    triggerType: current.config.triggerType,
    triggerConfig: current.config.triggerConfig,
    version: current.version + 1,
    available: true,
    name: current.config.name,
    ...overrides,
  });
  harness.storage.putTask(next);
  return next;
}

// ---- await 后校验（§10-21） ----

test('B13 §10-21: 在飞期间任务版本变化 → 结果丢弃，不发送、不 rearm', async () => {
  const harness = startFlight();
  replaceTask(harness);

  harness.gate.resolve(shellResult({ stdout: 'late' }));
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
});

test('B13 §10-21: 在飞期间任务被删除 → 结果丢弃，不发送、不 rearm', async () => {
  const harness = startFlight();
  harness.storage.removeTask(harness.task.taskId);

  harness.gate.resolve(shellResult());
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
});

test('B13 §10-21: 在飞期间任务变为不可用 → 结果丢弃，不发送、不 rearm', async () => {
  const harness = startFlight();
  replaceTask(harness, { available: false });

  harness.gate.resolve(shellResult());
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
});

test('B13 §10-21: 在飞期间任务变化 + 探针失败 → 也不 rearm', async () => {
  const harness = startFlight();
  replaceTask(harness);

  const failure = new Error('超时');
  failure.name = 'SecurityError';
  failure.code = 'timeout';
  harness.gate.reject(failure);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.log.warnings().length, 0);
});

test('B13 §10-21: timer 到期前版本已变化 → 护栏直接丢弃，不执行探针', async () => {
  const security = makeSecurity();
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  replaceTask(harness);

  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(security.shellRequests.length, 0);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.send.messages.length, 0);
});

test('B13 §10-21: timer 到期前任务被删除 → 不执行探针、不 rearm', async () => {
  const security = makeSecurity();
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.storage.removeTask(harness.task.taskId);

  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(security.shellRequests.length, 0);
  assert.equal(harness.timer.size(), 0);
});

// ---- epoch（§10-27） ----

test('B13 §10-27: 在飞期间重新 listen → 旧 Promise 返回后按 epoch 丢弃，不发送', async () => {
  const harness = startFlight();
  const insertsBefore = harness.timer.inserts().length;

  // 同一版本、同一 task 重新 listen：epoch 递增并排下一轮。
  harness.trigger.listen(harness.ctx, harness.task);
  assert.equal(harness.timer.inserts().length, insertsBefore + 1);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);

  harness.gate.resolve(shellResult({ stdout: 'old epoch' }));
  await flush();

  assert.equal(harness.send.messages.length, 0);
  // 只有重新 listen 排的那一次；旧结果没有再 rearm。
  assert.equal(harness.timer.inserts().length, insertsBefore + 1);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-27: 在飞期间 remove → 旧 Promise 返回后丢弃，不发送、不 rearm', async () => {
  const harness = startFlight();

  harness.trigger.remove(harness.ctx, harness.task);
  harness.gate.resolve(shellResult({ stdout: 'after remove' }));
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);
});

// ---- remove / nextAt ----

test('B13 §7.2: remove 删除 trigger 槽并清理状态；无槽时静默', () => {
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig() });
  harness.trigger.listen(harness.ctx, harness.task);
  assert.equal(harness.timer.has(harness.task.taskId), true);

  harness.trigger.remove(harness.ctx, harness.task);
  assert.equal(harness.timer.has(harness.task.taskId), false);
  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);

  // 已经删过：再次 remove 不抛错。
  assert.doesNotThrow(() => harness.trigger.remove(harness.ctx, harness.task));
});

test('B13 §7.2: nextAt 反映最近一次排期；执行中为 null；settle 后恢复', async () => {
  const gate = makeGate();
  const security = makeSecurity().setShellHandler(() => gate.promise);
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);

  harness.trigger.listen(harness.ctx, harness.task);
  assert.equal(
    harness.trigger.nextAt(harness.ctx, harness.task),
    harness.clock.now() + 5_000,
  );

  harness.timer.fire(harness.task.taskId);
  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);

  gate.resolve(shellResult({ ok: false, exitCode: 1 }));
  await flush();
  assert.equal(
    harness.trigger.nextAt(harness.ctx, harness.task),
    harness.clock.now() + 5_000,
  );
});

test('B13: nextAt 对未知任务返回 null', () => {
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig() });
  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);
  assert.equal(harness.trigger.nextAt(harness.ctx, { taskId: 'missing', config: {} }), null);
});

// ---- 单飞防御（§10-20） ----

test('B13 §10-20: 执行中再次触发（防御路径）→ log warn、不重复执行、必须 rearm', async () => {
  const harness = startFlight();
  const requestsBefore = harness.security.shellRequests.length;

  // 异常时序：旧探针还在飞时重新 listen 并让新排期也到期。
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.security.shellRequests.length, requestsBefore, '不得启动第二个探针');
  assert.equal(harness.log.warnings().length, 1);
  assert.match(harness.log.text('warn'), /执行中|in-flight|单飞/);

  // 在飞不能吞掉轮询：必须排下一次，否则永久停摆。
  assert.equal(harness.timer.size(), 1);
  assert.equal(
    harness.timer.get(harness.task.taskId).at,
    harness.clock.now() + 5_000,
  );

  // 旧探针 settle 后因 epoch 不匹配被丢弃，但新排期保留。
  harness.gate.resolve(shellResult());
  await flush();
  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.has(harness.task.taskId), true);
});

test('B13 §7.2/§10-20: 在飞跨 remove+listen 仍单飞，新 tick warn 并 rearm，放行后继续轮询', async () => {
  const harness = startFlight();
  harness.trigger.remove(harness.ctx, harness.task);

  // 新版本重新 listen：旧探针的 Promise 仍在飞。
  const next = replaceTask(harness);
  harness.trigger.listen(harness.ctx, next);
  const requestsBefore = harness.security.shellRequests.length;

  harness.timer.fire(next.taskId);
  await flush();

  assert.equal(
    harness.security.shellRequests.length,
    requestsBefore,
    '旧探针未 settle 前不得启动第二个探针',
  );
  assert.equal(harness.log.warnings().length, 1);
  assert.equal(harness.timer.has(next.taskId), true, '被单飞挡下的 tick 必须 rearm');
  assert.equal(harness.timer.get(next.taskId).at, harness.clock.now() + 5_000);

  // 旧探针 settle：按 epoch/版本丢弃，不影响新排期。
  harness.gate.resolve(shellResult({ stdout: 'stale' }));
  await flush();
  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.get(next.taskId).at, harness.clock.now() + 5_000);

  // 排期到点后新探针正常执行（gate 已放行），轮询继续。
  harness.clock.advance(5_000);
  harness.timer.fire(next.taskId);
  await flush();
  assert.equal(harness.security.shellRequests.length, requestsBefore + 1);
  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.send.messages[0].taskVersion, next.version);
  assert.equal(harness.timer.has(next.taskId), true);
});

test('B13 §10-27: remove 后重新 listen（新版本）能正常开始新一轮轮询', async () => {
  const harness = startFlight();
  harness.trigger.remove(harness.ctx, harness.task);

  const next = replaceTask(harness);
  harness.trigger.listen(harness.ctx, next);
  harness.gate.resolve(shellResult({ stdout: 'stale' }));
  await flush();
  assert.equal(harness.send.messages.length, 0);

  harness.timer.fire(next.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.send.messages[0].taskVersion, next.version);
});

test('B13 §10-21: await 后读取任务抛错 → 丢弃结果、不发送、不 rearm', async () => {
  const harness = startFlight();
  harness.storage.getTaskById = () => {
    throw new Error('storage down');
  };

  harness.gate.resolve(shellResult());
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.log.warnings().length, 1);
  assert.match(harness.log.text('warn'), /读取任务失败/);
});
