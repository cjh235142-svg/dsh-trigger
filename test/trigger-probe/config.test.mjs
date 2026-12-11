/**
 * B13 §7.1/§7.6、§10-18：shell/web 探针配置校验（严格 allowlist + clamp）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createProbeTriggers } from '../../src/trigger-probe/index.js';
import { makeHarness, makeSecurity, makeTask, isInvalidConfig, isInvalidInput, shellResult } from './helpers.mjs';

/**
 * @param {'shell' | 'web'} kind
 * @param {object} config
 */
function validate(kind, config) {
  const { trigger } = makeHarness({ kind });
  trigger.validateConfig(config);
}

/**
 * @param {'shell' | 'web'} kind
 * @param {object} config
 */
function assertInvalid(kind, config) {
  const { trigger } = makeHarness({ kind });
  assert.throws(() => trigger.validateConfig(config), isInvalidConfig);
}

/** @param {object} config */
const shellConfig = (config = {}) => ({ kind: 'shell', command: 'uptime', ...config });
/** @param {object} config */
const webConfig = (config = {}) => ({ kind: 'web', url: 'https://example.com/health', ...config });

test('B13: shell command 支持简单管道（逐段白名单由 B03 校验）', () => {
  validate('shell', shellConfig({ command: "uptime | awk '{print $1}'" }))
  assertInvalid('shell', shellConfig({ command: 'uptime; rm -rf /' }))
})

// ---- 类型声明 ----

test('B13: shell/web 触发器分别声明自己的触发类型', () => {
  const { triggers } = makeHarness({ kind: 'shell' });
  assert.deepEqual(triggers.shell.getSupportTriggerType(), ['shell']);
  assert.deepEqual(triggers.web.getSupportTriggerType(), ['web']);
});

// ---- 基础形状与 kind ----

test('B13 §10-18: 合法的最小 shell 配置通过校验', () => {
  assert.doesNotThrow(() => validate('shell', shellConfig()));
});

test('B13 §10-18: 合法的最小 web 配置通过校验', () => {
  assert.doesNotThrow(() => validate('web', webConfig()));
});

test('B13 §10-18: config 不是对象 / kind 缺失 / kind 不匹配 → invalid-input', () => {
  assertInvalid('shell', null);
  assertInvalid('shell', 'uptime');
  assertInvalid('shell', []);
  assertInvalid('shell', { command: 'uptime' });
  assertInvalid('shell', { kind: 'web', command: 'uptime' });
  assertInvalid('web', { kind: 'shell', url: 'https://example.com/' });
});

test('B13 §10-18: 未知字段被严格拒绝', () => {
  assertInvalid('shell', shellConfig({ shell: 'sh' }));
  assertInvalid('shell', shellConfig({ maxBytes: 1024 }));
  assertInvalid('web', webConfig({ command: 'uptime' }));
  assertInvalid('web', webConfig({ maxOutputBytes: 1024 }));
});

// ---- shell 字段 ----

test('B13 §10-18: command 必填、非空字符串且通过 B03 纯解析', () => {
  assertInvalid('shell', { kind: 'shell' });
  assertInvalid('shell', shellConfig({ command: '' }));
  assertInvalid('shell', shellConfig({ command: 42 }));
  assertInvalid('shell', shellConfig({ command: 'echo hi; rm -rf /' }));
  assertInvalid('shell', shellConfig({ command: 'echo `whoami`' }));
  assertInvalid('shell', shellConfig({ command: 'echo "unterminated' }));
  assert.doesNotThrow(() =>
    validate('shell', shellConfig({ command: "printf '%s' \"a b\"" })),
  );
});

test('B13 §10-18: cwd 必须是绝对路径字符串（非 /tmp）', () => {
  assertInvalid('shell', shellConfig({ cwd: 'relative/dir' }));
  assertInvalid('shell', shellConfig({ cwd: '' }));
  assertInvalid('shell', shellConfig({ cwd: 42 }));
  assertInvalid('shell', shellConfig({ cwd: '/tmp/work' }));
  assert.doesNotThrow(() => validate('shell', shellConfig({ cwd: '/var/log' })));
});

test('B13 §10-18: timeoutMs 类型非法 → invalid-input；合法值原样交给 B03', async () => {
  assertInvalid('shell', shellConfig({ timeoutMs: '5000' }));
  assertInvalid('shell', shellConfig({ timeoutMs: Number.NaN }));
  assertInvalid('shell', shellConfig({ timeoutMs: Number.POSITIVE_INFINITY }));

  const harness = makeHarness({ kind: 'shell', taskConfig: shellConfig({ timeoutMs: 5_000 }) });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(harness.security.shellRequests.length, 1);
  assert.equal(harness.security.shellRequests[0].timeoutMs, 5_000);
});

// ---- web 字段 ----

test('B13 §10-18: url 必填且通过 B03 格式校验', () => {
  assertInvalid('web', { kind: 'web' });
  assertInvalid('web', webConfig({ url: '' }));
  assertInvalid('web', webConfig({ url: 42 }));
  assertInvalid('web', webConfig({ url: 'ftp://example.com/x' }));
  assertInvalid('web', webConfig({ url: '/relative' }));
  assertInvalid('web', webConfig({ url: 'https://user:pass@example.com/' }));
  // 静态 SSRF（内网主机名/非公网 IP 字面量）不在 validateConfig 里拒绝：
  // validateConfig 在启动恢复时也会运行，拒绝会让历史任务被静默跳过；改由 B16 创建期
  // 可运行性预检（B03 checkWebUrl → blocked-url）拒绝。详见 test/lifecycle/preflight.test.mjs。
  assert.doesNotThrow(() => validate('web', webConfig({ url: 'https://example.com/x' })));
  assert.doesNotThrow(() => validate('web', webConfig({ url: 'http://localhost:3000/health' })));
});

test('B13 §10-18: maxBytes 类型非法 → invalid-input；合法值原样交给 B03', async () => {
  assertInvalid('web', webConfig({ maxBytes: '1024' }));
  assertInvalid('web', webConfig({ maxBytes: Number.NaN }));

  const harness = makeHarness({
    kind: 'web',
    taskConfig: webConfig({ maxBytes: 2_048 }),
  });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(harness.security.webRequests.length, 1);
  assert.equal(harness.security.webRequests[0].maxBytes, 2_048);
});

// ---- intervalMs ----

test('B13 §10-18: intervalMs 缺省 60s；首次排期 = now + intervalMs', () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: { kind: 'shell', command: 'uptime' },
  });
  harness.trigger.listen(harness.ctx, harness.task);
  const entry = harness.timer.get(harness.task.taskId);
  assert.equal(entry.at, harness.clock.now() + 60_000);
});

test('B13 §10-18: intervalMs clamp 到 [1s, 24h]', () => {
  const tooSmall = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10 }),
  });
  tooSmall.trigger.listen(tooSmall.ctx, tooSmall.task);
  assert.equal(tooSmall.timer.get(tooSmall.task.taskId).at, tooSmall.clock.now() + 1_000);

  const tooLarge = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 90_000_000 }),
  });
  tooLarge.trigger.listen(tooLarge.ctx, tooLarge.task);
  assert.equal(
    tooLarge.timer.get(tooLarge.task.taskId).at,
    tooLarge.clock.now() + 86_400_000,
  );
});

test('B13 §10-18: intervalMs 非正整数 → invalid-input', () => {
  assertInvalid('shell', shellConfig({ intervalMs: 0 }));
  assertInvalid('shell', shellConfig({ intervalMs: -1 }));
  assertInvalid('shell', shellConfig({ intervalMs: 1.5 }));
  assertInvalid('shell', shellConfig({ intervalMs: '5000' }));
  assertInvalid('shell', shellConfig({ intervalMs: Number.NaN }));
});

// ---- condition ----

test('B13 §10-18: condition 字符串在创建期用 B01 编译校验', () => {
  assert.doesNotThrow(() => validate('shell', shellConfig({ condition: 'probe.ok' })));
  assert.doesNotThrow(() =>
    validate('shell', shellConfig({ condition: 'probe.exitCode == 0 && contains(probe.stdout, "ok")' })),
  );
  assert.doesNotThrow(() => validate('web', webConfig({ condition: 'probe.status == 200' })));
});

test('B13 §10-18: condition 编译失败 / 非字符串 → invalid-input', () => {
  assertInvalid('shell', shellConfig({ condition: 'probe.stdout ==' }));
  assertInvalid('shell', shellConfig({ condition: '' }));
  assertInvalid('shell', shellConfig({ condition: 42 }));
  assertInvalid('web', webConfig({ condition: '(((' }));
});

// ---- once ----

test('B13 §10-18: once 必须是 boolean（缺省 false）', () => {
  assert.doesNotThrow(() => validate('shell', shellConfig({ once: true })));
  assert.doesNotThrow(() => validate('shell', shellConfig({ once: false })));
  assertInvalid('shell', shellConfig({ once: 'true' }));
  assertInvalid('shell', shellConfig({ once: 1 }));
  assertInvalid('web', webConfig({ once: null }));
});

test('B13 §10-18: isSingleShot 只在 once === true 时为 true', () => {
  const { trigger } = makeHarness({ kind: 'shell' });
  assert.equal(trigger.isSingleShot(makeTask({ triggerConfig: shellConfig() })), false);
  assert.equal(
    trigger.isSingleShot(makeTask({ triggerConfig: shellConfig({ once: false }) })),
    false,
  );
  assert.equal(
    trigger.isSingleShot(makeTask({ triggerConfig: shellConfig({ once: true }) })),
    true,
  );
  assert.equal(trigger.isSingleShot({ config: {} }), false);
  assert.equal(trigger.isSingleShot(undefined), false);
});

// ---- burst ----

test('B13 §10-18: burst 形状非法 → invalid-input', () => {
  assertInvalid('shell', shellConfig({ burst: true }));
  assertInvalid('shell', shellConfig({ burst: 'fast' }));
  assertInvalid('shell', shellConfig({ burst: [] }));
  assertInvalid('shell', shellConfig({ burst: { unknown: 1 } }));
  assertInvalid('shell', shellConfig({ burst: { intervalMs: 0 } }));
  assertInvalid('shell', shellConfig({ burst: { intervalMs: 1.5 } }));
  assertInvalid('shell', shellConfig({ burst: { windowMs: 0 } }));
  assertInvalid('shell', shellConfig({ burst: { windowMs: '1000' } }));
  assertInvalid('web', webConfig({ burst: null }));
});

test('B13 §10-18: burst:false / 省略 表示不启用；对象形状合法则通过', () => {
  assert.doesNotThrow(() => validate('shell', shellConfig({ burst: false })));
  assert.doesNotThrow(() => validate('shell', shellConfig()));
  assert.doesNotThrow(() => validate('shell', shellConfig({ burst: {} })));
  assert.doesNotThrow(() =>
    validate('shell', shellConfig({ burst: { intervalMs: 2_000, windowMs: 10_000 } })),
  );
});

test('B13 §10-18: burst 缺省间隔 = max(1000, floor(intervalMs/4))，首命中后立即体现', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 20_000, burst: {} }),
  });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(harness.send.messages.length, 1);
  assert.equal(
    harness.timer.get(harness.task.taskId).at,
    harness.clock.now() + 5_000,
  );
});

test('B13 §10-18: burst.intervalMs clamp 到 [1s, intervalMs]', async () => {
  const tooSmall = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 100 } }),
  });
  tooSmall.trigger.listen(tooSmall.ctx, tooSmall.task);
  tooSmall.timer.fire(tooSmall.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(tooSmall.timer.get(tooSmall.task.taskId).at, tooSmall.clock.now() + 1_000);

  const tooLarge = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 60_000 } }),
  });
  tooLarge.trigger.listen(tooLarge.ctx, tooLarge.task);
  tooLarge.timer.fire(tooLarge.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(tooLarge.timer.get(tooLarge.task.taskId).at, tooLarge.clock.now() + 10_000);
});

test('B13 §10-18: burst.windowMs 缺省 5min、clamp 到 [1s, 24h]', async () => {
  // 缺省窗口：命中后 4:59 仍用突发间隔，5:00 后回到常规间隔。
  const defaults = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 1_000 } }),
  });
  defaults.trigger.listen(defaults.ctx, defaults.task);
  defaults.timer.fire(defaults.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  defaults.security.setShellHandler(async () => shellResult({ ok: false, exitCode: 1 }));
  defaults.clock.advance(299_000);
  defaults.timer.fire(defaults.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    defaults.timer.get(defaults.task.taskId).at,
    defaults.clock.now() + 1_000,
  );
  defaults.clock.advance(2_000);
  defaults.timer.fire(defaults.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    defaults.timer.get(defaults.task.taskId).at,
    defaults.clock.now() + 10_000,
  );

  // windowMs=1 → clamp 1000：命中后 999ms 内是突发间隔，1000ms 后回到常规间隔。
  const clamped = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 10_000, burst: { intervalMs: 1_000, windowMs: 1 } }),
  });
  clamped.trigger.listen(clamped.ctx, clamped.task);
  clamped.timer.fire(clamped.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  clamped.security.setShellHandler(async () => shellResult({ ok: false, exitCode: 1 }));
  clamped.clock.advance(500);
  clamped.timer.fire(clamped.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    clamped.timer.get(clamped.task.taskId).at,
    clamped.clock.now() + 1_000,
  );
  clamped.clock.advance(600);
  clamped.timer.fire(clamped.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    clamped.timer.get(clamped.task.taskId).at,
    clamped.clock.now() + 10_000,
  );
});

// ---- 工厂装配 ----

test('B13: createProbeTriggers 依赖非法 → StoreError invalid-input', async () => {
  const { createProbeTriggers } = await import('../../src/trigger-probe/index.js');
  assert.throws(() => createProbeTriggers(), isInvalidInput);
  assert.throws(() => createProbeTriggers({ security: {} }), isInvalidInput);
  assert.throws(
    () => createProbeTriggers({ security: { runShell: () => {} } }),
    isInvalidInput,
  );
  assert.throws(
    () => createProbeTriggers({ security: { runShell: () => {}, fetchUrl: () => {} }, expression: {} }),
    isInvalidInput,
  );
});

test('B13 §10-18: burst.windowMs 上限 clamp 到 24h', async () => {
  const harness = makeHarness({
    kind: 'shell',
    taskConfig: shellConfig({ intervalMs: 60_000, burst: { intervalMs: 1_000, windowMs: 90_000_000 } }),
  });
  harness.trigger.listen(harness.ctx, harness.task);
  harness.timer.fire(harness.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));

  harness.security.setShellHandler(async () => shellResult({ ok: false, exitCode: 1 }));
  harness.clock.advance(86_400_001); // 超过 24h：窗口已过期
  harness.timer.fire(harness.task.taskId);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(harness.timer.get(harness.task.taskId).at, harness.clock.now() + 60_000);
});

test('B13: createProbeTriggers 返回冻结数组 [shell, web]', () => {
  const triggers = createProbeTriggers({ security: makeSecurity() });
  assert.equal(Array.isArray(triggers), true);
  assert.equal(Object.isFrozen(triggers), true);
  assert.equal(triggers.length, 2);
  assert.deepEqual(
    triggers.map((trigger) => trigger.getSupportTriggerType()[0]).sort(),
    ['shell', 'web'],
  );
});
