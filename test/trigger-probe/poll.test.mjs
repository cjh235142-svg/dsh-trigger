/**
 * B13 §7.2、§10-19/20/22/26：轮询、异步单飞、命中/未命中、burst、once、执行失败。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  flush,
  makeGate,
  makeHarness,
  makeSecurity,
  makeTask,
  probeOf,
  shellResult,
  webResult,
} from './helpers.mjs';

/** @param {object} [overrides] */
const shellConfig = (overrides = {}) => ({
  kind: 'shell',
  command: 'uptime',
  intervalMs: 5_000,
  ...overrides,
});

/** @param {object} [overrides] */
const webConfig = (overrides = {}) => ({
  kind: 'web',
  url: 'https://example.com/health',
  intervalMs: 5_000,
  ...overrides,
});

test('B13 §10-19: listen 首次排期在 now + intervalMs，不立即执行', () => {
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig() });
  harness.trigger.listen(harness.ctx, harness.task);

  const entry = harness.timer.get(harness.task.taskId);
  assert.equal(entry.at, harness.clock.now() + 5_000);
  assert.equal(entry.slot, 'trigger');
  assert.equal(harness.security.shellRequests.length, 0);
  assert.equal(harness.send.messages.length, 0);
});

test('B13 §10-20: Promise 未 settle 时没有下一次排期（trigger 槽为空）', async () => {
  const gate = makeGate();
  const security = makeSecurity().setShellHandler(() => gate.promise);
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);

  // 探针已发起，但尚未 settle：不 rearm、不发消息。
  assert.equal(security.shellRequests.length, 1);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.send.messages.length, 0);

  gate.resolve(shellResult({ ok: false, exitCode: 3 }));
  await flush();

  // settle 后才出现下一次排期，且从完成时刻起算。
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
  assert.equal(harness.send.messages.length, 0);
});

test('B13 §10-19: 未命中在完成后按 intervalMs rearm（轮询间隔从完成时刻起算）', async () => {
  const gate = makeGate();
  const security = makeSecurity().setShellHandler(() => gate.promise);
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.clock.advance(5_000);
  harness.timer.fire(harness.task.taskId);

  // 探针耗时 7s（超过间隔）：完成后仍从完成时刻 + interval 起算，不堆积。
  harness.clock.advance(7_000);
  gate.resolve(shellResult({ ok: false, exitCode: 1 }));
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-19: 命中默认继续轮询，消息带 probe/probe 输出与正确字段', async () => {
  const security = makeSecurity().setShellHandler(async () =>
    shellResult({ stdout: 'load 0.42', exitCode: 0 }),
  );
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1);
  const message = harness.send.messages[0];
  assert.equal(message.opt, 'trigger');
  assert.equal(message.taskId, harness.task.taskId);
  assert.equal(message.sessionId, harness.task.sessionId);
  assert.equal(message.taskVersion, harness.task.version);
  assert.equal(message.triggerUtcTime, harness.clock.now());
  assert.equal(message.isSingleTask, false);
  assert.equal(message.isDelayWake, false);
  const probe = probeOf(message);
  assert.equal(probe.kind, 'shell');
  assert.equal(probe.ok, true);
  assert.equal(probe.stdout, 'load 0.42');

  // 默认 burst 关闭：命中后仍按 intervalMs 继续。
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-19: web 命中携带 web 结果，默认按 intervalMs 继续', async () => {
  const security = makeSecurity().setWebHandler(async () =>
    webResult({ status: 200, body: 'healthy' }),
  );
  const harness = makeHarness({ kind: 'web', taskConfig: webConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1);
  const probe = probeOf(harness.send.messages[0]);
  assert.equal(probe.kind, 'web');
  assert.equal(probe.ok, true);
  assert.equal(probe.status, 200);
  assert.equal(probe.body, 'healthy');
  assert.equal(probe.finalUrl, 'https://example.com/');
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-26: once=true 命中后不 rearm，消息 isSingleTask=true', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ once: true }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.send.messages[0].isSingleTask, true);
  assert.equal(harness.timer.size(), 0);
  assert.equal(harness.trigger.nextAt(harness.ctx, harness.task), null);
});

test('B13 §10-26: once=true 未命中仍继续轮询（when once only stops on hit）', async () => {
  const security = makeSecurity().setShellHandler(async () =>
    shellResult({ ok: false, exitCode: 7 }),
  );
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ once: true }),
    security,
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-25: 命中后进入 burst 窗口，窗口内用 burstIntervalMs', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 2_000, windowMs: 10_000 } }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000);

  // 窗口内的未命中轮询也用突发间隔。
  harness.clock.advance(2_000);
  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000);
});

test('B13 §10-25: burst 窗口过期后回到 intervalMs', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 2_000, windowMs: 6_000 } }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  harness.clock.advance(7_000);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1 + 1); // 第二次仍命中（默认 handler ok）
  // 第二次命中刷新窗口 → 又回到突发间隔；先确认窗口中点行为。
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000);

  // 用未命中的 probe 验证窗口过期后的常规间隔。
  harness.security.setShellHandler(async () => shellResult({ ok: false, exitCode: 1 }));
  harness.clock.advance(7_000); // 超过第二次命中刷新的 6s 窗口
  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 10_000);
});

test('B13 §10-25: 每次命中都刷新 burst 窗口', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 2_000, windowMs: 6_000 } }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  harness.clock.advance(5_000); // 原窗口在 +6s 结束
  harness.timer.fire(harness.task.taskId);
  await flush();

  // 第二次命中把窗口刷新到 now + 6s：此时仍未命中轮询，仍用突发间隔。
  harness.security.setShellHandler(async () => shellResult({ ok: false, exitCode: 1 }));
  harness.clock.advance(2_000); // 距第二次命中 2s，仍在刷新后的窗口内
  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000);
});

test('B13 §10-25: burst:false 关闭突发，命中后仍用 intervalMs', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: false }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 10_000);
});

test('B13 §10-22: 探针执行失败（SecurityError）→ log warn + rearm，不发送', async () => {
  const failure = new Error('命令不在 shell 白名单内');
  failure.name = 'SecurityError';
  failure.code = 'not-whitelisted';
  const security = makeSecurity().setShellHandler(async () => {
    throw failure;
  });
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.log.warnings().length, 1);
  assert.match(harness.log.text('warn'), /探针/);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-22/D-11: 失败连续段只上报一次，成功后重新计数', async () => {
  let calls = 0
  const security = makeSecurity().setShellHandler(async () => {
    calls += 1
    if (calls === 3) {
      return shellResult({ ok: true, stdout: 'UP', exitCode: 0 })
    }
    const failure = new Error(`fail-${calls}`)
    failure.name = 'SecurityError'
    failure.code = 'not-whitelisted'
    throw failure
  })
  const notifications = []
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig(),
    security,
    onProbeFailure: (task, error, at) => {
      notifications.push({ taskId: task.taskId, message: error.message, at })
    },
  })

  harness.trigger.listen(harness.ctx, harness.task)
  for (let index = 0; index < 4; index += 1) {
    harness.timer.fire(harness.task.taskId)
    await flush()
    harness.clock.advance(5_000)
  }

  assert.equal(calls, 4)
  assert.equal(harness.send.messages.length, 1, '只有第 3 次成功命中')
  assert.deepEqual(
    notifications.map((entry) => entry.message),
    ['fail-1', 'fail-4'],
    '失败连续段只上报一次；成功后重新计数',
  )
  assert.equal(notifications[0].taskId, harness.task.taskId)
  assert.ok(Number.isFinite(notifications[0].at))
})

test('B13: condition 求值错误按连续段去重上报，reason=condition-error', async () => {
  const security = makeSecurity().setShellHandler(async () =>
    shellResult({ ok: true, stdout: 'UP', exitCode: 0 }),
  )
  const notifications = []
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.ok == true && 1' }),
    security,
    onProbeFailure: (task, error, at, reason) => {
      notifications.push({ message: error.message, reason })
    },
  })

  harness.trigger.listen(harness.ctx, harness.task)
  for (let index = 0; index < 3; index += 1) {
    harness.timer.fire(harness.task.taskId)
    await flush()
    harness.clock.advance(5_000)
  }

  assert.equal(harness.send.messages.length, 0)
  assert.deepEqual(notifications.map((entry) => entry.reason), ['condition-error'])
  assert.match(notifications[0].message, /&&|boolean|type/i)
})

test('B13 §10-22: web 超时 reject → log warn + rearm，不发送', async () => {
  const timeout = new Error('请求超时');
  timeout.name = 'SecurityError';
  timeout.code = 'timeout';
  const security = makeSecurity().setWebHandler(async () => {
    throw timeout;
  });
  const harness = makeHarness({ kind: 'web', taskConfig: webConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.log.warnings().length, 1);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-22: B03 返回 timedOut/ok=false → 默认条件不命中，rearm', async () => {
  const security = makeSecurity().setShellHandler(async () =>
    shellResult({ ok: false, exitCode: null, timedOut: true, durationMs: 10_000 }),
  );
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-19: shell 请求字段正确（command/cwd/timeoutMs）', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ command: 'cat /proc/loadavg', cwd: '/var/log', timeoutMs: 3_000 }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.deepEqual(harness.security.shellRequests[0], {
    command: 'cat /proc/loadavg',
    cwd: '/var/log',
    timeoutMs: 3_000,
  });
});

test('B13 §10-19: web 请求字段正确（url/timeoutMs/maxBytes）', async () => {
  const harness = makeHarness({
    kind: 'web',
    taskConfig: webConfig({ timeoutMs: 2_000, maxBytes: 8_192 }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.deepEqual(harness.security.webRequests[0], {
    url: 'https://example.com/health',
    timeoutMs: 2_000,
    maxBytes: 8_192,
  });
});

test('B13 §10-19: 不同任务可并发轮询，互不影响', async () => {
  const security = makeSecurity();
  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig(), security });
  const other = makeTask({
    taskId: 'task-2',
    sessionId: 'session-2',
    triggerType: 'shell',
    triggerConfig: shellConfig(),
  });
  harness.storage.putTask(other);

  harness.trigger.listen(harness.ctx, harness.task);
  harness.trigger.listen(harness.ctx, other);

  assert.equal(harness.timer.size(), 2);
  harness.timer.fire('task-1');
  assert.equal(harness.timer.has('task-1'), false);
  assert.equal(harness.timer.has('task-2'), true);
  await flush();
  assert.equal(harness.send.messages.length, 1);
  assert.equal(harness.timer.has('task-2'), true);
});

test('B13 §7.2: burst 窗口内探针失败也用 burstIntervalMs rearm', async () => {
  const security = makeSecurity();
  let call = 0;
  security.setShellHandler(async () => {
    call += 1;
    if (call === 1) {
      return shellResult({ exitCode: 0, stdout: 'hit' });
    }
    throw new Error('probe fail in burst window');
  });
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 2_000, windowMs: 60_000 } }),
    security,
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 1, '首次命中');
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000);

  harness.clock.advance(2_000);
  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 1, '失败不发送');
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 2_000, '窗口内失败仍用 burst 间隔');
});
