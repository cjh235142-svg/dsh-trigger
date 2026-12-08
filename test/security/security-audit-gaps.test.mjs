/**
 * B03 覆盖率审计补测：默认 request 工厂、IP 字面量、重定向非法目标、尾点 host、
 * 策略不可读、spawn 同步抛错、fake-ip /0 防护。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { chmod, readdir } from 'node:fs/promises';

import { createDefaultRequest } from '../../src/security/index.js';
import { createSecurity } from './helpers.mjs';
import { StoreError } from '../../src/core/errors.js';
import {
  SELF_CHECK_ARGS,
  createDnsMock,
  createRequestMock,
  createSpawnMock,
  exists,
  isSelfCheck,
  makeClock,
  makeLogger,
  makeRoot,
  rejectsWithSecurityError,
  respondWith,
  writePolicyFile,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

const PUBLIC_A = '93.184.216.34';
const PUBLIC_V6 = '2606:4700:4700::1111';

async function openWeb(t, options = {}) {
  const root = await makeRoot(t);
  const clock = options.clock ?? makeClock();
  const { logger } = makeLogger();
  await writePolicyFile(root, { webWhitelist: options.webWhitelist ?? [] });
  const dns = createDnsMock(options.dnsTable ?? {});
  const request = createRequestMock(options.requestHandlers ?? []);
  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: createSpawnMock(),
    dnsImpl: dns,
    requestImpl: request,
  });
  t.after(() => security.close());
  await security.open();
  return { root, clock, security, dns, request };
}

test('B03 默认 request 工厂按协议选择 http/https 模块', () => {
  const httpCalls = [];
  const httpsCalls = [];
  const request = createDefaultRequest(
    { request: (...args) => httpCalls.push(args) },
    { request: (...args) => httpsCalls.push(args) },
  );

  request({ protocol: 'http:' }, () => {});
  request({ protocol: 'https:' }, () => {});
  assert.equal(httpCalls.length, 1);
  assert.equal(httpsCalls.length, 1);
  assert.equal(httpCalls[0][0].protocol, 'http:');
  assert.equal(httpsCalls[0][0].protocol, 'https:');
});

test('B03 web: 公网 IPv4 字面量直接连接、不查 DNS、HTTPS 不设 SNI', async (t) => {
  const { security, dns, request } = await openWeb(t, {
    webWhitelist: [`https://${PUBLIC_A}/`],
    requestHandlers: [(call) => respondWith(call, { status: 200, body: 'ok' })],
  });

  const result = await security.fetchUrl({ url: `https://${PUBLIC_A}/x` });
  assert.equal(result.ok, true);
  assert.equal(dns.calls.length, 0, 'IP 字面量不应触发 DNS');
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].options.hostname, PUBLIC_A);
  assert.equal(request.calls[0].options.servername, undefined, 'IP 字面量不应设置 SNI');
});

test('B03 web: 公网 IPv6 字面量去掉方括号、不查 DNS、不设 SNI', async (t) => {
  const { security, dns, request } = await openWeb(t, {
    webWhitelist: [`https://[${PUBLIC_V6}]/`],
    requestHandlers: [(call) => respondWith(call, { status: 200, body: 'ok' })],
  });

  const result = await security.fetchUrl({ url: `https://[${PUBLIC_V6}]/x` });
  assert.equal(result.ok, true);
  assert.equal(dns.calls.length, 0);
  assert.equal(request.calls[0].options.hostname, PUBLIC_V6);
  assert.equal(request.calls[0].options.servername, undefined);
});

test('B03 web: 尾点 host 归一化后命中白名单，连接用无尾点 hostname', async (t) => {
  const { security, dns, request } = await openWeb(t, {
    webWhitelist: ['https://api.example.com/v1/'],
    dnsTable: { 'api.example.com': [{ address: PUBLIC_A, family: 4 }] },
    requestHandlers: [(call) => respondWith(call, { status: 200, body: 'ok' })],
  });

  const result = await security.fetchUrl({ url: 'https://api.example.com./v1/x' });
  assert.equal(result.ok, true);
  assert.equal(dns.calls[0].hostname, 'api.example.com', 'DNS 查询用归一化 host');
  assert.equal(request.calls[0].options.hostname, 'api.example.com');
});

test('B03 web: 尾点 localhost 仍快速拒绝', async (t) => {
  const { security, dns } = await openWeb(t, {
    webWhitelist: ['https://localhost./'],
  });
  await rejectsWithSecurityError(security.fetchUrl({ url: 'https://localhost./x' }), 'blocked-url');
  assert.equal(dns.calls.length, 0);
});

test('B03 web: 重定向到非 http(s) / 带 userinfo 的目标 → http-error', async (t) => {
  for (const location of ['ftp://api.example.com/x', 'https://user:pass@api.example.com/x']) {
    const { security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/'],
      dnsTable: { 'api.example.com': [{ address: PUBLIC_A, family: 4 }] },
      requestHandlers: [
        (call) => respondWith(call, { status: 302, headers: { Location: location } }),
      ],
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/x' }),
      'http-error',
    );
  }
});

test('B03 策略: security.json 不可读 → storage-error、不隔离、恢复后可重试', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下文件权限不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  await writePolicyFile(root, { shellWhitelist: ['uptime'] });
  const file = `${root}/security.json`;
  await chmod(file, 0o000);

  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: createSpawnMock(),
  });
  t.after(() => security.close());

  await assert.rejects(security.open(), (error) => {
    assert.ok(error instanceof StoreError);
    assert.equal(error.code, 'storage-error');
    return true;
  });
  const names = await readdir(root);
  assert.ok(names.includes('security.json'), '不可读不隔离');
  assert.equal(names.some((name) => name.includes('.corrupt-')), false);

  await chmod(file, 0o600);
  const retry = createSecurity({ root, clock, logger, spawnImpl: createSpawnMock() });
  t.after(() => retry.close());
  await retry.open();
  assert.deepEqual(retry.getPolicy().shellWhitelist, ['uptime']);
});

test('B03 策略: 形状非法 → 隔离 + 空策略；fakeIpCidrs /0 拒绝', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await writePolicyFile(root, { webWhitelist: [''] });

  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());
  await security.open();
  assert.deepEqual(security.getPolicy().webWhitelist, [], '坏策略 → 空策略（全拒）');
  const names = await readdir(root);
  assert.ok(
    names.some((name) => name.startsWith('security.json.corrupt-')),
    '坏策略应被隔离',
  );

  for (const fakeIpCidrs of [['0.0.0.0/0'], ['::/0']]) {
    await assert.rejects(
      security.updatePolicy({ fakeIpCidrs }),
      (error) => error.name === 'SecurityError' && error.code === 'invalid-input',
      `应拒绝 ${fakeIpCidrs[0]}`,
    );
  }
});

test('B03 shell: spawnImpl 同步抛错 → SecurityError(spawn)', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  await writePolicyFile(root, { shellWhitelist: ['uptime'] });

  const selfCheckChild = () => {
    const child = new EventEmitter();
    child.pid = 123;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout.destroy = () => {};
    child.stderr.destroy = () => {};
    child.kill = () => true;
    queueMicrotask(() => child.emit('close', 0, null));
    return child;
  };

  const spawnImpl = (command, args) => {
    if (isSelfCheck(args)) {
      return selfCheckChild();
    }
    throw new Error('sync spawn boom');
  };
  spawnImpl.calls = [];

  const security = createSecurity({ root, clock, logger, spawnImpl });
  t.after(() => security.close());
  await security.open();

  await assert.rejects(
    security.runShell({ command: 'uptime' }),
    (error) => {
      assert.equal(error.name, 'SecurityError');
      assert.equal(error.code, 'spawn');
      return true;
    },
  );
});
