/**
 * B03 §4.3：web 探针 SSRF 拦截、DNS 多地址、fake-ip 代理例外与策略更新生效。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSecurity } from '../../src/security/index.js';
import {
  createDnsMock,
  createRequestMock,
  createSpawnMock,
  makeClock,
  makeLogger,
  makeRoot,
  rejectsWithSecurityError,
  respondWith,
  settle,
  writePolicyFile,
} from './helpers.mjs';

async function openWeb(t, options = {}) {
  const root = await makeRoot(t);
  const clock = options.clock ?? makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await writePolicyFile(root, {
    webWhitelist: options.webWhitelist ?? [],
    fakeIpCidrs: options.fakeIpCidrs,
  });
  const dns = createDnsMock(options.dnsTable ?? {});
  const request = createRequestMock(options.requestHandlers ?? []);
  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: spawn,
    dnsImpl: dns,
    requestImpl: request,
  });
  t.after(() => security.close());
  await security.open();
  return { root, clock, logger, spawn, dns, request, security };
}

test('B03 SSRF: 私有/回环/链路本地/组播/IPv4-mapped/NAT64 字面量 → blocked-url，不解析不请求', async (t) => {
  const urls = [
    'https://127.0.0.1/',
    'https://10.0.0.1/',
    'https://192.168.1.1/',
    'https://169.254.1.1/',
    'https://224.0.0.1/',
    'https://198.18.0.5/',
    'https://[::1]/',
    'https://[::]/',
    'https://[fc00::1]/',
    'https://[fe80::1]/',
    'https://[ff02::1]/',
    'https://[::ffff:192.168.1.1]/',
    'https://[64:ff9b::7f00:1]/',
  ];
  const { dns, request, security } = await openWeb(t, {
    webWhitelist: urls.map((value) => new URL(value).origin + '/'),
  });

  for (const url of urls) {
    await rejectsWithSecurityError(security.fetchUrl({ url }), 'blocked-url');
  }
  assert.equal(dns.calls.length, 0, 'IP 字面量不做 DNS 解析');
  assert.equal(request.calls.length, 0, '被拦截的地址不发起连接');
});

test('B03 SSRF: localhost / *.localhost / *.local / *.internal / *.home.arpa 快速拒绝', async (t) => {
  const urls = [
    'https://localhost/',
    'https://sub.localhost/',
    'https://router.local/',
    'https://metadata.internal/',
    'https://printer.home.arpa/',
    'https://home.arpa/',
  ];
  const { dns, request, security } = await openWeb(t, {
    webWhitelist: urls.map((value) => `${new URL(value).protocol}//${new URL(value).host}/`),
  });

  for (const url of urls) {
    await rejectsWithSecurityError(security.fetchUrl({ url }), 'blocked-url');
  }
  assert.equal(dns.calls.length, 0, '主机名快速拒绝在 DNS 解析之前');
  assert.equal(request.calls.length, 0);
});

test('B03 SSRF: DNS 返回私网/混合/空/失败 → blocked-url；全公网 → 放行', async (t) => {
  const privateCases = [
    { name: 'private', addresses: ['93.184.216.34', '10.0.0.7'] },
    { name: 'loopback', addresses: ['127.0.0.1'] },
    { name: 'ipv6-ula', addresses: ['fd00::1'] },
    { name: 'empty', addresses: [] },
    { name: 'dns-error', addresses: Object.assign(new Error('SERVFAIL'), { code: 'SERVFAIL' }) },
    { name: 'invalid-entry', addresses: [{ address: 'not-an-ip', family: 4 }] },
  ];

  for (const item of privateCases) {
    await t.test(item.name, async (t) => {
      const { request, security } = await openWeb(t, {
        webWhitelist: ['https://public.example.com/'],
        dnsTable: { 'public.example.com': item.addresses },
      });
      await rejectsWithSecurityError(
        security.fetchUrl({ url: 'https://public.example.com/x' }),
        'blocked-url',
      );
      assert.equal(request.calls.length, 0);
    });
  }

  const { dns, request, security } = await openWeb(t, {
    webWhitelist: ['https://public.example.com/'],
    dnsTable: {
      'public.example.com': [
        { address: '93.184.216.34', family: 4 },
        { address: '2606:4700:4700::1111', family: 6 },
      ],
    },
    requestHandlers: [
      (call) => respondWith(call, { status: 200, body: 'ok' }),
    ],
  });

  const result = await security.fetchUrl({ url: 'https://public.example.com/x' });
  assert.equal(result.ok, true);
  assert.equal(result.body, 'ok');
  assert.equal(dns.calls.length, 1);
  assert.equal(dns.calls[0].hostname, 'public.example.com');
  assert.equal(dns.calls[0].options.all, true);
  assert.equal(request.calls.length, 1);
});

test('B03 fake-ip: 解析结果全部落在 fakeIpCidrs → 放行并固定到假 IP', async (t) => {
  const { request, security } = await openWeb(t, {
    webWhitelist: ['https://proxied.example.com/'],
    dnsTable: {
      'proxied.example.com': ['198.18.0.5', '198.18.0.6'],
    },
    requestHandlers: [
      (call) => respondWith(call, { status: 200, headers: { 'content-type': 'text/plain' }, body: 'via-proxy' }),
    ],
  });

  const result = await security.fetchUrl({ url: 'https://proxied.example.com/v1' });
  assert.equal(result.ok, true);
  assert.equal(result.body, 'via-proxy');
  assert.equal(request.calls.length, 1);

  const { lookup, hostname } = request.calls[0].options;
  assert.equal(hostname, 'proxied.example.com');
  const pinned = await new Promise((resolve, reject) => {
    lookup('proxied.example.com', { family: 0 }, (error, address) => {
      if (error) {
        reject(error);
      } else {
        resolve(address);
      }
    });
  });
  assert.equal(pinned, '198.18.0.5', '连接固定到已校验的假 IP');
});

test('B03 fake-ip: 混有真实私网地址 → blocked-url，不请求', async (t) => {
  const { request, security } = await openWeb(t, {
    webWhitelist: ['https://proxied.example.com/'],
    dnsTable: {
      'proxied.example.com': ['198.18.0.5', '10.0.0.7'],
    },
  });
  await rejectsWithSecurityError(
    security.fetchUrl({ url: 'https://proxied.example.com/' }),
    'blocked-url',
  );
  assert.equal(request.calls.length, 0);

  const mixedPublic = await openWeb(t, {
    webWhitelist: ['https://proxied2.example.com/'],
    dnsTable: {
      'proxied2.example.com': ['198.18.0.5', '8.8.8.8'],
    },
  });
  await rejectsWithSecurityError(
    mixedPublic.security.fetchUrl({ url: 'https://proxied2.example.com/' }),
    'blocked-url',
  );
  assert.equal(mixedPublic.request.calls.length, 0);
});

test('B03 fake-ip: updatePolicy 整体替换 fakeIpCidrs，下一跳生效', async (t) => {
  const requestHandlers = [(call) => respondWith(call, { status: 200, body: 'intranet' })];
  const { security, request, dns } = await openWeb(t, {
    webWhitelist: ['https://intranet.example.com/'],
    dnsTable: { 'intranet.example.com': ['10.1.2.3'] },
    requestHandlers,
  });

  await rejectsWithSecurityError(
    security.fetchUrl({ url: 'https://intranet.example.com/health' }),
    'blocked-url',
  );
  assert.equal(request.calls.length, 0);

  await security.updatePolicy({ fakeIpCidrs: ['10.0.0.0/8'] });
  const allowed = await security.fetchUrl({ url: 'https://intranet.example.com/health' });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.body, 'intranet');
  assert.equal(request.calls.length, 1);
  assert.equal(dns.calls.length, 2, '每一跳都重新解析');

  await security.updatePolicy({ fakeIpCidrs: ['198.18.0.0/15'] });
  await rejectsWithSecurityError(
    security.fetchUrl({ url: 'https://intranet.example.com/health' }),
    'blocked-url',
  );
  assert.equal(request.calls.length, 1);
});

test('B03 web: 空白名单/未命中白名单 → blocked-url；非法 URL → invalid-input，均不请求', async (t) => {
  const empty = await openWeb(t, { webWhitelist: [] });
  await rejectsWithSecurityError(
    empty.security.fetchUrl({ url: 'https://public.example.com/' }),
    'blocked-url',
  );
  await rejectsWithSecurityError(
    empty.security.fetchUrl({ url: 'https://public.example.com/', timeoutMs: 5_000 }),
    'blocked-url',
  );
  assert.equal(empty.dns.calls.length, 0);
  assert.equal(empty.request.calls.length, 0);

  const scoped = await openWeb(t, {
    webWhitelist: ['https://api.example.com/v1/'],
    dnsTable: { 'api.example.com': ['93.184.216.34'], 'evil.example.com': ['93.184.216.34'] },
  });
  await rejectsWithSecurityError(
    scoped.security.fetchUrl({ url: 'https://evil.example.com/' }),
    'blocked-url',
  );
  await rejectsWithSecurityError(
    scoped.security.fetchUrl({ url: 'https://api.example.com/v10/' }),
    'blocked-url',
  );
  assert.equal(scoped.request.calls.length, 0);

  for (const url of ['ftp://example.com/', 'not-a-url', 'https://user:pass@example.com/']) {
    await rejectsWithSecurityError(scoped.security.fetchUrl({ url }), 'invalid-input');
  }
  assert.equal(scoped.dns.calls.length, 0);
  assert.equal(scoped.request.calls.length, 0);
});

test('B03 SSRF: dnsImpl 同步抛错 → blocked-url，不请求', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await writePolicyFile(root, { webWhitelist: ['https://api.example.com/'] });
  const request = createRequestMock([]);
  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: spawn,
    dnsImpl: () => {
      throw new Error('sync dns failure');
    },
    requestImpl: request,
  });
  t.after(() => security.close());
  await security.open();

  await rejectsWithSecurityError(
    security.fetchUrl({ url: 'https://api.example.com/' }),
    'blocked-url',
  );
  assert.equal(request.calls.length, 0);
});
