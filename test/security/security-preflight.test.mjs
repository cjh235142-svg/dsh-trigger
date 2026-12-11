/**
 * B03 只读预检：checkShellCommand / checkWebUrl。
 *
 * 预检只做"创建期就能确定"的判定（白名单 + shell 沙箱状态），不执行命令、
 * 不发请求、不 spawn 子进程；用于 B13/B16 在创建探针任务时提前给出
 * "需要配置白名单"的提示。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSecurity } from './helpers.mjs';
import {
  createSpawnMock,
  makeClock,
  makeLogger,
  makeRoot,
  rejectsWithSecurityError,
  writePolicyFile,
} from './helpers.mjs';

const SHELL_WHITELIST = ['uptime', 'df', 'systemctl is-active'];
const WEB_WHITELIST = ['https://example.com/api'];

/**
 * @param {import('node:test').TestContext} t
 * @param {{ shellWhitelist?: string[], webWhitelist?: string[], spawn?: object }} [options]
 */
async function makeSecurity(t, options = {}) {
  const root = await makeRoot(t);
  await writePolicyFile(root, {
    shellWhitelist: options.shellWhitelist ?? SHELL_WHITELIST,
    webWhitelist: options.webWhitelist ?? WEB_WHITELIST,
  });
  const spawnImpl = createSpawnMock(options.spawn ?? {});
  const security = createSecurity({
    root,
    clock: makeClock(),
    logger: makeLogger().logger,
    spawnImpl,
    ...(options.dnsImpl === undefined ? {} : { dnsImpl: options.dnsImpl }),
    ...(options.requestImpl === undefined ? {} : { requestImpl: options.requestImpl }),
  });
  await security.open();
  t.after(async () => {
    await security.close();
  });
  return { security, spawnImpl };
}

test('B03 preflight: shell 命令命中白名单 token 前缀 → ok，且不 spawn 执行进程', async (t) => {
  const { security, spawnImpl } = await makeSecurity(t);

  const ok = security.checkShellCommand({ command: 'systemctl is-active nginx' });
  assert.deepEqual(ok, {
    ok: true,
    argv: ['systemctl', 'is-active', 'nginx'],
    stages: [['systemctl', 'is-active', 'nginx']],
  });
  // 仅自检一次；预检本身不执行命令。
  assert.equal(spawnImpl.execs().length, 0);
});

test('B03 preflight: shell 白名单为空/不命中 → not-whitelisted（含 argv 与原因）', async (t) => {
  const { security } = await makeSecurity(t, { shellWhitelist: [] });

  const denied = security.checkShellCommand({ command: 'systemctl is-active nginx' });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'not-whitelisted');
  assert.deepEqual(denied.argv, ['systemctl', 'is-active', 'nginx']);
  assert.match(denied.message, /白名单/);
});

test('B03 preflight: token 前缀整段命中（df -h 命中 df；systemctl status 不命中 systemctl is-active）', async (t) => {
  const { security } = await makeSecurity(t);

  assert.equal(security.checkShellCommand({ command: 'df -h' }).ok, true);
  assert.equal(security.checkShellCommand({ command: 'uptime' }).ok, true);

  const partial = security.checkShellCommand({ command: 'systemctl status nginx' });
  assert.equal(partial.ok, false);
  assert.equal(partial.code, 'not-whitelisted');
});

test('B03 preflight: 沙箱不可用时已白名单命令 → sandbox-unavailable', async (t) => {
  const { security } = await makeSecurity(t, {
    spawn: { selfCheckError: new Error('bwrap 不存在') },
  });
  assert.equal(security.getSandboxStatus(), 'unavailable');

  const denied = security.checkShellCommand({ command: 'uptime' });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'sandbox-unavailable');
  assert.match(denied.message, /沙箱/);
});

test('B03 preflight: 白名单判定先于沙箱判定', async (t) => {
  const { security } = await makeSecurity(t, {
    shellWhitelist: [],
    spawn: { selfCheckError: new Error('bwrap 不存在') },
  });

  const denied = security.checkShellCommand({ command: 'rm -rf /' });
  assert.equal(denied.code, 'not-whitelisted');
  // 双重失败：白名单不命中时也带上沙箱状态，B16 文案可一并提示。
  assert.equal(denied.sandboxUnavailable, true);
});

test('B03 preflight: shell 命令语法非法 → 抛 SecurityError(invalid-input)', async (t) => {
  const { security } = await makeSecurity(t);

  assert.throws(
    () => security.checkShellCommand({ command: 'df; rm -rf /' }),
    (error) => error?.name === 'SecurityError' && error.code === 'invalid-input',
  );
  assert.throws(
    () => security.checkShellCommand({ command: '' }),
    (error) => error?.name === 'SecurityError' && error.code === 'invalid-input',
  );
});

test('B03 preflight: web URL 命中白名单 → ok，且不发起请求', async (t) => {
  const { security } = await makeSecurity(t);

  const ok = security.checkWebUrl({ url: 'https://example.com/api/v1/status?x=1' });
  assert.deepEqual(ok, { ok: true, url: 'https://example.com/api/v1/status?x=1' });
});

test('B03 preflight: web 白名单为空/path 边界不命中 → not-whitelisted', async (t) => {
  const { security } = await makeSecurity(t, { webWhitelist: [] });

  const denied = security.checkWebUrl({ url: 'https://example.com/api' });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'not-whitelisted');
  assert.match(denied.message, /白名单/);

  const scoped = await makeSecurity(t, { webWhitelist: ['https://example.com/api'] });
  // /v1 是 /api 的子路径（命中）；/apix 不是（不命中）。
  assert.equal(scoped.security.checkWebUrl({ url: 'https://example.com/api/v1' }).ok, true);
  assert.equal(scoped.security.checkWebUrl({ url: 'https://example.com/apix' }).ok, false);
  // scheme/port 是白名单边界的一部分。
  assert.equal(scoped.security.checkWebUrl({ url: 'http://example.com/api' }).ok, false);
  assert.equal(scoped.security.checkWebUrl({ url: 'https://example.com:8443/api' }).ok, false);
});

test('B03 preflight: web URL 非法 → 抛 SecurityError(invalid-input)', async (t) => {
  const { security } = await makeSecurity(t);

  await rejectsWithSecurityError(
    Promise.resolve().then(() => security.checkWebUrl({ url: 'ftp://example.com/' })),
    'invalid-input',
  );
  await rejectsWithSecurityError(
    Promise.resolve().then(() => security.checkWebUrl({ url: 'not-a-url' })),
    'invalid-input',
  );
});

test('B03 preflight: web 内网主机名/非公网 IP 字面量 → blocked-url（即使白名单命中）', async (t) => {
  // 白名单故意包含这些目标：SSRF 静态拒绝优先于白名单，加白名单也放行不了。
  const { security } = await makeSecurity(t, {
    webWhitelist: [
      'http://localhost:8080/',
      'http://198.18.0.5/',
      'http://127.0.0.1/',
      'https://[::1]/',
      'https://router.local/',
      'https://printer.home.arpa/',
    ],
  });

  for (const url of [
    'http://localhost:8080/health',
    'http://198.18.0.5/foo',
    'http://127.0.0.1/x',
    'https://[::1]/x',
    'https://router.local/admin',
    'https://printer.home.arpa/x',
  ]) {
    const denied = security.checkWebUrl({ url });
    assert.equal(denied.ok, false, `应拒绝 ${url}`);
    assert.equal(denied.code, 'blocked-url', `原因应为 blocked-url: ${url}`);
    assert.match(denied.message, /禁止访问/, `应说明静态拦截原因: ${url}`);
  }
});

test('B03 preflight: 预检不发起 DNS/HTTP（注入会抛错的 dns/request）', async (t) => {
  const dnsImpl = () => {
    throw new Error('dnsImpl 不应被调用');
  };
  const requestImpl = () => {
    throw new Error('requestImpl 不应被调用');
  };
  const { security } = await makeSecurity(t, { dnsImpl, requestImpl });

  assert.deepEqual(security.checkWebUrl({ url: 'https://example.com/api' }), {
    ok: true,
    url: 'https://example.com/api',
  });
  assert.equal(security.checkWebUrl({ url: 'https://other.example/' }).code, 'not-whitelisted');
});

test('B03 preflight: open() 之前策略为空 → 必然 not-whitelisted，且预检不触发 open/自检', async (t) => {
  const root = await makeRoot(t);
  await writePolicyFile(root, {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com'],
  });
  const spawnImpl = createSpawnMock({});
  const security = createSecurity({
    root,
    clock: makeClock(),
    logger: makeLogger().logger,
    spawnImpl,
  });
  t.after(async () => {
    await security.close();
  });

  assert.equal(security.getSandboxStatus(), 'unavailable');
  const shell = security.checkShellCommand({ command: 'uptime' });
  assert.equal(shell.ok, false);
  assert.equal(shell.code, 'not-whitelisted');
  assert.equal(security.checkWebUrl({ url: 'https://example.com/' }).code, 'not-whitelisted');
  // 预检只读：不会替调用方 open()，也不会跑 bwrap 自检。
  assert.equal(spawnImpl.selfChecks().length, 0);
  assert.deepEqual(security.getPolicy().shellWhitelist, []);
});

test('B03 preflight: close() 后仍可只读预检（不执行、不再 spawn）', async (t) => {
  const { security, spawnImpl } = await makeSecurity(t);
  await security.close();

  assert.equal(security.checkShellCommand({ command: 'uptime' }).ok, true);
  assert.equal(security.checkWebUrl({ url: 'https://example.com/api' }).ok, true);
  assert.equal(spawnImpl.execs().length, 0);
});

test('B03 preflight: request 非对象 → SecurityError(invalid-input)', async (t) => {
  const { security } = await makeSecurity(t);

  assert.throws(
    () => security.checkShellCommand(null),
    (error) => error?.name === 'SecurityError' && error.code === 'invalid-input',
  );
  assert.throws(
    () => security.checkWebUrl('https://example.com/'),
    (error) => error?.name === 'SecurityError' && error.code === 'invalid-input',
  );
});
