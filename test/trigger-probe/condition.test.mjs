/**
 * B13 §7.3/§7.4、§10-23/24：条件求值（probe.* / 默认 / None / 编译失败）与 ProbeInfo 归一化。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createConditionContext } from '../../src/trigger-probe/condition.js';
import {
  flush,
  makeHarness,
  makeSecurity,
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

/**
 * 跑一轮 shell/web 探针。
 *
 * @param {{
 *   kind?: 'shell' | 'web',
 *   config?: object,
 *   result?: object,
 *   clock?: number,
 *   taskName?: string,
 * }} [options]
 */
async function runOnce(options = {}) {
  const kind = options.kind ?? 'shell';
  const security = makeSecurity();
  if (kind === 'shell') {
    security.setShellHandler(async () => options.result ?? shellResult());
  } else {
    security.setWebHandler(async () => options.result ?? webResult());
  }
  const harness = makeHarness({
    kind,
    taskConfig: options.config ?? (kind === 'shell' ? shellConfig() : webConfig()),
    security,
    now: options.clock ?? 1_000_000,
    taskOptions: { name: options.taskName ?? 'probe-task' },
  });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();
  return harness;
}

// ---- 默认条件 ----

test('B13 §10-23: shell 默认条件 = probe.ok；ok=true 命中，ok=false 不命中', async () => {
  const hit = await runOnce({ result: shellResult({ ok: true, exitCode: 0 }) });
  assert.equal(hit.send.messages.length, 1);

  const miss = await runOnce({ result: shellResult({ ok: false, exitCode: 1 }) });
  assert.equal(miss.send.messages.length, 0);
  assert.equal(miss.timer.get(miss.task.taskId).at, miss.clock.now() + 5_000);
});

test('B13 §10-23: web 默认条件 = probe.ok；2xx 命中，非 2xx 不命中', async () => {
  const hit = await runOnce({ kind: 'web', result: webResult({ ok: true, status: 204 }) });
  assert.equal(hit.send.messages.length, 1);

  const miss = await runOnce({ kind: 'web', result: webResult({ ok: false, status: 503 }) });
  assert.equal(miss.send.messages.length, 0);
  assert.equal(miss.timer.get(miss.task.taskId).at, miss.clock.now() + 5_000);
});

// ---- 自定义条件 ----

test('B13 §10-23: 自定义表达式可使用 probe.stdout / probe.exitCode', async () => {
  const condition = 'probe.exitCode == 0 && contains(probe.stdout, "ready")';

  const hit = await runOnce({
    config: shellConfig({ condition }),
    result: shellResult({ ok: true, exitCode: 0, stdout: 'service ready' }),
  });
  assert.equal(hit.send.messages.length, 1);

  const miss = await runOnce({
    config: shellConfig({ condition }),
    result: shellResult({ ok: true, exitCode: 0, stdout: 'starting up' }),
  });
  assert.equal(miss.send.messages.length, 0);
});

test('B13 §10-23: 自定义 web 条件可使用 probe.status / probe.body', async () => {
  const condition = 'probe.status == 200 && contains(probe.body, "healthy")';

  const hit = await runOnce({
    kind: 'web',
    config: webConfig({ condition }),
    result: webResult({ ok: true, status: 200, body: 'all healthy' }),
  });
  assert.equal(hit.send.messages.length, 1);

  const miss = await runOnce({
    kind: 'web',
    config: webConfig({ condition }),
    result: webResult({ ok: true, status: 200, body: 'degraded' }),
  });
  assert.equal(miss.send.messages.length, 0);
});

test('B13 §10-23: 条件求值为 None / false 都不命中', async () => {
  const none = await runOnce({
    config: shellConfig({ condition: 'probe.signal' }),
    result: shellResult({ signal: null }),
  });
  assert.equal(none.send.messages.length, 0);

  const falseLiteral = await runOnce({
    config: shellConfig({ condition: 'false' }),
    result: shellResult(),
  });
  assert.equal(falseLiteral.send.messages.length, 0);

  const undefinedVar = await runOnce({
    config: shellConfig({ condition: 'missingVar' }),
    result: shellResult(),
  });
  assert.equal(undefinedVar.send.messages.length, 0);
});

test('B13 §10-23: 条件上下文含 taskId / taskName', async () => {
  const condition = 'taskId == "task-1" && taskName == "probe-task"';
  const hit = await runOnce({
    config: shellConfig({ condition }),
    result: shellResult(),
    taskName: 'probe-task',
  });
  assert.equal(hit.send.messages.length, 1);

  const miss = await runOnce({
    config: shellConfig({ condition }),
    result: shellResult(),
    taskName: 'another-name',
  });
  assert.equal(miss.send.messages.length, 0);
});

test('B13 §10-23: 条件上下文含本次 time.* 快照（Asia/Shanghai）', async () => {
  // 1_000_000ms = 1970-01-01T00:16:40Z → Asia/Shanghai 08:16:40。
  const hit = await runOnce({
    config: shellConfig({ condition: 'time.hour == 8 && time.minute == 16' }),
    result: shellResult(),
    clock: 1_000_000,
  });
  assert.equal(hit.send.messages.length, 1);
  assert.equal(hit.send.messages[0].triggerUtcTime, 1_000_000);

  const miss = await runOnce({
    config: shellConfig({ condition: 'time.hour == 9' }),
    result: shellResult(),
    clock: 1_000_000,
  });
  assert.equal(miss.send.messages.length, 0);
});

test('B13 §10-23: 条件编译失败兜底 —— 不发送、记日志、仍继续轮询', async () => {
  const harness = makeHarness({
    kind: 'shell',
    // 绕过 validateConfig 直接 listen，模拟创建期校验之后配置损坏的兜底路径。
    taskConfig: shellConfig({ condition: 'probe.stdout ==' }),
  });

  assert.doesNotThrow(() => harness.trigger.listen(harness.ctx, harness.task));
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.ok(harness.log.errors().length >= 1);
  assert.match(harness.log.text('error'), /条件/);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

// ---- ProbeInfo 归一化（§10-24） ----

test('B13 §10-24: shell 结果归一化全部字段', async () => {
  const harness = await runOnce({
    result: shellResult({
      ok: false,
      exitCode: 137,
      signal: 'SIGKILL',
      stdout: 'out',
      stderr: 'err',
      truncated: true,
      timedOut: true,
      durationMs: 9_876,
      sandbox: 'bwrap',
    }),
  });

  // ok=false 时默认条件不命中，不发消息；归一化用下面的强制条件验证。
  assert.equal(harness.send.messages.length, 0);

  const forced = await runOnce({
    config: shellConfig({ condition: 'true' }),
    result: shellResult({
      ok: true,
      exitCode: 3,
      signal: 'SIGTERM',
      stdout: 'out',
      stderr: 'err',
      truncated: true,
      timedOut: false,
      durationMs: 9_876,
      sandbox: 'bwrap',
    }),
  });
  assert.deepEqual(probeOf(forced.send.messages[0]), {
    kind: 'shell',
    ok: true,
    stdout: 'out',
    stderr: 'err',
    exitCode: 3,
    signal: 'SIGTERM',
    truncated: true,
    timedOut: false,
    durationMs: 9_876,
  });
});

test('B13 §10-24: web 结果归一化全部字段', async () => {
  const harness = await runOnce({
    kind: 'web',
    result: webResult({
      ok: true,
      status: 201,
      body: '<html>ok</html>',
      truncated: true,
      durationMs: 1_234,
      finalUrl: 'https://example.com/redirected',
      headers: { 'content-type': 'text/html' },
    }),
  });

  assert.deepEqual(probeOf(harness.send.messages[0]), {
    kind: 'web',
    ok: true,
    status: 201,
    body: '<html>ok</html>',
    finalUrl: 'https://example.com/redirected',
    truncated: true,
    timedOut: false,
    durationMs: 1_234,
  });
});

test('B13 §10-24: 结果缺字段时 ProbeInfo 有稳定缺省值', async () => {
  const shell = await runOnce({ result: { ok: true } });
  assert.deepEqual(probeOf(shell.send.messages[0]), {
    kind: 'shell',
    ok: true,
    stdout: '',
    stderr: '',
    exitCode: null,
    signal: null,
    truncated: false,
    timedOut: false,
    durationMs: 0,
  });

  const web = await runOnce({ kind: 'web', result: { ok: true } });
  assert.deepEqual(probeOf(web.send.messages[0]), {
    kind: 'web',
    ok: true,
    status: 0,
    body: '',
    finalUrl: '',
    truncated: false,
    timedOut: false,
    durationMs: 0,
  });
});

test('B13 §10-24: shell ok 缺省时按 exitCode/timedOut 推导', async () => {
  const success = await runOnce({ result: { exitCode: 0, timedOut: false } });
  assert.equal(probeOf(success.send.messages[0]).ok, true);

  const failure = await runOnce({ result: { exitCode: 1, timedOut: false } });
  assert.equal(failure.send.messages.length, 0);

  const timedOut = await runOnce({ result: { exitCode: 0, timedOut: true } });
  assert.equal(timedOut.send.messages.length, 0);
});

// ---- 条件编译缓存（§7.3） ----

test('B13 §7.3: 条件缓存 key = (taskId, version, condition)，失败也缓存', async () => {
  const { createConditionCache } = await import('../../src/trigger-probe/condition.js');
  let compiles = 0;
  let failOn = null;
  const engine = {
    compile(source) {
      compiles += 1;
      if (source === failOn) {
        throw new Error('boom');
      }
      return { type: 'program', mode: 'filter', statements: [], source };
    },
  };
  const cache = createConditionCache(engine);

  const first = cache.get('t1', 1, 'probe.ok');
  assert.equal(compiles, 1);
  assert.equal(cache.get('t1', 1, 'probe.ok'), first);
  assert.equal(compiles, 1);

  cache.get('t1', 2, 'probe.ok'); // 版本变化 → 重新编译
  assert.equal(compiles, 2);
  cache.get('t1', 2, 'probe.stdout'); // 条件变化 → 重新编译
  assert.equal(compiles, 3);
  cache.get('t2', 1, 'probe.ok'); // 任务变化 → 重新编译
  assert.equal(compiles, 4);

  failOn = 'bad(';
  const failed = cache.get('t3', 1, 'bad(');
  assert.equal(failed.program, null);
  assert.ok(failed.compileError instanceof Error);
  const failedAgain = cache.get('t3', 1, 'bad(');
  assert.equal(failedAgain, failed);
  assert.equal(compiles, 5);

  cache.delete('t1');
  cache.get('t1', 1, 'probe.ok');
  assert.equal(compiles, 6);
});

test('B13 §7.3: 同一版本的条件只编译一次（多轮轮询复用缓存）', async () => {
  const { compile, evaluate } = await import('../../src/expression/index.js');
  let compiles = 0;
  const expression = {
    compile(source, options) {
      compiles += 1;
      return compile(source, options);
    },
    evaluate,
  };
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.stdout == "never"' }),
    expression,
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(compiles, 1);
});

test('B13 §10-23: 条件求值抛错 → log warn + 按未命中 rearm，不发送', async () => {
  const expression = {
    compile: () => ({ type: 'program', mode: 'filter', statements: [], source: 'x' }),
    evaluate() {
      throw new Error('evaluate boom');
    },
  };
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.ok' }),
    expression,
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.log.warnings().length, 1);
  assert.match(harness.log.text('warn'), /条件/);
  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 5_000);
});

test('B13 §10-23: 条件编译失败只记一次 error（缓存失败结果）', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.stdout ==' }),
  });

  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await flush();
  harness.timer.fire(harness.task.taskId);
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.equal(harness.log.errors().length, 1);
});

test('B13 §7.3: 条件上下文边界——只认 vars/task/time，未知名 → None，不读 session/global', () => {
  const task = { taskId: 't1', config: { name: '任务' } };
  const vars = new Map([
    ['probe.kind', 'shell'],
    ['probe.ok', true],
    ['probe.exitCode', 0],
    ['probe.stdout', 'hi'],
    ['lastProbe.stdout', 'previous'],
    ['lastProbe.ok', false],
  ]);

  const withSnapshot = createConditionContext({
    vars,
    task,
    timeSnapshot: { hour: 9, slot: 'work_morning' },
  });
  assert.equal(withSnapshot.getVar('lastProbe.stdout'), 'previous');
  assert.equal(withSnapshot.getVar('lastProbe.ok'), false);
  assert.equal(withSnapshot.getVar('lastProbe.unknown'), undefined);
  assert.equal(withSnapshot.getVar('probe.stdout'), 'hi');
  assert.equal(withSnapshot.getVar('probe.unknown'), undefined);
  assert.equal(withSnapshot.getVar('time.hour'), 9);
  assert.equal(withSnapshot.getVar('time.unknown'), null);
  assert.equal(withSnapshot.getVar('global/x'), undefined);
  assert.equal(withSnapshot.getVar('sess-1/x'), undefined);
  assert.equal(withSnapshot.getVar('taskId'), 't1');
  assert.equal(withSnapshot.getVar('taskName'), '任务');

  const noSnapshot = createConditionContext({ vars, task });
  assert.equal(noSnapshot.getVar('time.hour'), null);
});

// ---- lastProbe（B13 上一次探针值，仅在探针内存状态里，不持久化） ----

test('B13: lastProbe.* 可见且首轮为 None —— None 参与比较 → None → 不命中', async () => {
  // 条件 `probe.stdout != lastProbe.stdout`：首轮 lastProbe 为 None，
  // None 参与 != 比较结果是 None（视作不命中）；同值轮不命中；值变化才命中。
  const outputs = ['A', 'A', 'B'];
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.stdout != lastProbe.stdout' }),
    security: makeSecurity().setShellHandler(async () => shellResult({ stdout: outputs.shift() })),
  });
  harness.trigger.listen(harness.ctx, harness.task);

  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 0, '首轮 lastProbe=None → 不命中');

  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 0, '同值 → 不命中');

  harness.timer.fire(harness.task.taskId);
  await flush();
  assert.equal(harness.send.messages.length, 1, '值变化 → 命中');
  const message = harness.send.messages[0];
  assert.equal(probeOf(message).stdout, 'B');
  assert.equal(probeOf(message, 'lastProbe.').stdout, 'A');
});

test('B13: 探针执行失败不更新 lastProbe（失败轮不污染基线）', async () => {
  let calls = 0;
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'probe.stdout != lastProbe.stdout' }),
    security: makeSecurity().setShellHandler(async () => {
      calls += 1;
      if (calls === 2) {
        throw new Error('probe boom');
      }
      return shellResult({ stdout: 'B' });
    }),
  });
  harness.trigger.listen(harness.ctx, harness.task);

  harness.timer.fire(harness.task.taskId); // 成功 B：首轮 lastProbe=None → 不命中，基线=B
  await flush();
  harness.timer.fire(harness.task.taskId); // 失败：不更新基线
  await flush();
  harness.timer.fire(harness.task.taskId); // 成功 B：与基线相同 → 不命中
  await flush();

  assert.equal(harness.send.messages.length, 0);
  assert.ok(harness.log.warnings().some((entry) => /探针执行失败/.test(String(entry.args[0]))));
});

test('B13: remove 后重新 listen 丢弃 lastProbe 基线', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ condition: 'lastProbe.stdout == "A"' }),
    security: makeSecurity().setShellHandler(async () => shellResult({ stdout: 'A' })),
  });
  harness.trigger.listen(harness.ctx, harness.task);

  harness.timer.fire(harness.task.taskId); // 首轮 lastProbe=None → 不命中
  await flush();
  assert.equal(harness.send.messages.length, 0);

  harness.timer.fire(harness.task.taskId); // 上一轮=A → 命中
  await flush();
  assert.equal(harness.send.messages.length, 1);

  harness.trigger.remove(harness.ctx, harness.task);
  harness.trigger.listen(harness.ctx, harness.task);

  harness.timer.fire(harness.task.taskId); // 基线已随 state 删除 → None → 不命中
  await flush();
  assert.equal(harness.send.messages.length, 1);
});

test('B13: web 探针同样带 lastProbe.*（status/body/finalUrl 平铺）', async () => {
  const bodies = ['v1', 'v1', 'v2'];
  const harness = makeHarness({
    kind: 'web',
    taskConfig: webConfig({ condition: 'probe.status == 200 && probe.body != lastProbe.body' }),
    security: makeSecurity().setWebHandler(async () =>
      webResult({ status: 200, body: bodies.shift(), finalUrl: 'https://example.com/health' }),
    ),
  });
  harness.trigger.listen(harness.ctx, harness.task);

  harness.timer.fire(harness.task.taskId); // 首轮 lastProbe=None → 不命中
  await flush();
  assert.equal(harness.send.messages.length, 0);

  harness.timer.fire(harness.task.taskId); // 同 body → 不命中
  await flush();
  assert.equal(harness.send.messages.length, 0);

  harness.timer.fire(harness.task.taskId); // body 变化 → 命中
  await flush();
  assert.equal(harness.send.messages.length, 1);
  const message = harness.send.messages[0];
  assert.equal(probeOf(message).body, 'v2');
  assert.equal(probeOf(message).status, 200);
  assert.equal(probeOf(message, 'lastProbe.').body, 'v1');
  assert.equal(probeOf(message, 'lastProbe.').status, 200);
  assert.equal(probeOf(message, 'lastProbe.').finalUrl, 'https://example.com/health');
});
