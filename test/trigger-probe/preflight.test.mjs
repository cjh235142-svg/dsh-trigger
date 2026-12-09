/**
 * B13 探针创建期可运行性预检（`checkRunnable`）。
 *
 * 只依赖注入的 B03 桩：验证 issue 形状、suggestion 取值与"B03 没有预检能力时
 * 退化为不预检（交给运行期失败关闭）"。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createProbeTriggers } from '../../src/trigger-probe/index.js';

/**
 * @param {Record<string, unknown>} [overrides]
 */
function makeSecurity(overrides = {}) {
  return {
    runShell: async () => ({ ok: true }),
    fetchUrl: async () => ({ ok: true, status: 200 }),
    ...overrides,
  };
}

/**
 * @param {ReturnType<typeof createProbeTriggers>} triggers
 * @param {'shell' | 'web'} type
 */
function triggerOf(triggers, type) {
  const trigger = triggers.find((item) => item.getSupportTriggerType().includes(type));
  assert.equal(trigger !== undefined, true, `缺少 ${type} 触发器`);
  return trigger;
}

test('B13 preflight: shell 命令不在白名单 → issue（code/message/suggestion=原命令）', () => {
  const triggers = createProbeTriggers({
    security: makeSecurity({
      checkShellCommand: ({ command }) => ({
        ok: false,
        code: 'not-whitelisted',
        message: `命令不在 shell 白名单内: ${command.trim().split(' ')[0]}`,
        argv: command.split(' '),
      }),
    }),
  });

  const issue = triggerOf(triggers, 'shell').checkRunnable({
    kind: 'shell',
    command: '  systemctl is-active nginx  ',
    intervalMs: 60_000,
  });
  assert.deepEqual(issue, {
    code: 'not-whitelisted',
    message: '命令不在 shell 白名单内: systemctl',
    suggestion: 'systemctl is-active nginx',
    sandboxUnavailable: false,
  });
});

test('B13 preflight: shell 命令在白名单 → null', () => {
  const triggers = createProbeTriggers({
    security: makeSecurity({
      checkShellCommand: ({ command }) => ({ ok: true, argv: command.split(' ') }),
    }),
  });

  assert.equal(
    triggerOf(triggers, 'shell').checkRunnable({ kind: 'shell', command: 'uptime' }),
    null,
  );
});

test('B13 preflight: web URL 不在白名单 → issue（suggestion=原 URL）', () => {
  const triggers = createProbeTriggers({
    security: makeSecurity({
      checkWebUrl: ({ url }) => ({
        ok: false,
        code: 'not-whitelisted',
        message: `URL 不在 web 白名单内: ${url}`,
        url,
      }),
    }),
  });

  const issue = triggerOf(triggers, 'web').checkRunnable({
    kind: 'web',
    url: ' https://example.com/api ',
    intervalMs: 60_000,
  });
  assert.deepEqual(issue, {
    code: 'not-whitelisted',
    message: 'URL 不在 web 白名单内:  https://example.com/api ',
    suggestion: 'https://example.com/api',
  });
});

test('B13 preflight: B03 无预检能力（旧替身）→ 不预检，返回 null', () => {
  const triggers = createProbeTriggers({ security: makeSecurity() });

  assert.equal(
    triggerOf(triggers, 'shell').checkRunnable({ kind: 'shell', command: 'uptime' }),
    null,
  );
  assert.equal(
    triggerOf(triggers, 'web').checkRunnable({ kind: 'web', url: 'https://example.com/' }),
    null,
  );
});

test('B13 preflight: 非对象配置 → null（形状校验由 validateConfig 负责）', () => {
  const triggers = createProbeTriggers({ security: makeSecurity() });
  assert.equal(triggerOf(triggers, 'shell').checkRunnable(null), null);
  assert.equal(triggerOf(triggers, 'shell').checkRunnable('shell'), null);
});

test('B13 preflight: B03 预检抛错 → 转成 preflight-error issue（不把裸错误抛给 B16）', () => {
  const triggers = createProbeTriggers({
    security: makeSecurity({
      checkShellCommand: () => {
        throw new Error('预检内部爆炸');
      },
    }),
  });

  const issue = triggerOf(triggers, 'shell').checkRunnable({ kind: 'shell', command: 'uptime' });
  assert.equal(issue.code, 'preflight-error');
  assert.match(issue.message, /预检内部爆炸/);
  assert.equal(issue.suggestion, '');
});

test('B13 preflight: B03 缺预检方法 → warn 一次并退化为不预检', () => {
  const warnings = [];
  const logger = {
    debug() {},
    info() {},
    error() {},
    warn(...args) {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    },
  };

  const triggers = createProbeTriggers({ security: makeSecurity(), logger });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /checkShellCommand/);
  assert.match(warnings[0], /checkWebUrl/);
  assert.equal(triggerOf(triggers, 'shell').checkRunnable({ kind: 'shell', command: 'uptime' }), null);
});


test('B13 shell: B03 报 unsupported-platform 时预检原样带出（Windows 失败关闭）', async () => {
  const { checkShellRunnable } = await import('../../src/trigger-probe/shell.js');
  const issue = checkShellRunnable(
    {
      checkShellCommand: () => ({
        ok: false,
        code: 'unsupported-platform',
        message: '当前平台不支持 shell 探针（Windows 没有 bwrap 沙箱），请改用 web 探针',
        sandboxUnavailable: true,
      }),
    },
    { command: 'uptime' },
  );
  assert.equal(issue.code, 'unsupported-platform');
  assert.equal(issue.sandboxUnavailable, true);
  assert.match(issue.message, /Windows/);
});
