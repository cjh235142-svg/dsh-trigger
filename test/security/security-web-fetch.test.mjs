/**
 * B03 §4.4–§4.6：web GET 连接固定、手动重定向、超时、大小限制、响应头与返回形状。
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

const PUBLIC_A = '93.184.216.34';
const PUBLIC_B = '93.184.216.35';

async function openWeb(t, options = {}) {
  const root = await makeRoot(t);
  const clock = options.clock ?? makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await writePolicyFile(root, {
    webWhitelist: options.webWhitelist ?? [],
  });
  const dns = createDnsMock(
    options.dnsTable ?? {
      'api.example.com': [{ address: PUBLIC_A, family: 4 }],
      'b.example.com': [{ address: PUBLIC_B, family: 4 }],
    },
  );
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

function callLookup(lookup, hostname, lookupOptions = {}) {
  return new Promise((resolve, reject) => {
    lookup(hostname, lookupOptions, (error, address, family) => {
      if (error) {
        reject(error);
      } else {
        resolve({ address, family });
      }
    });
  });
}

test('B03 web 连接固定: GET + 自定义 lookup 只返回已校验地址，HTTPS SNI = 原 host', async (t) => {
  const { request, security, clock } = await openWeb(t, {
    webWhitelist: ['https://api.example.com/v1/'],
    requestHandlers: [
      (call) =>
        respondWith(call, {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': '8',
            'X-Secret': 'nope',
            'Last-Modified': 'Wed, 21 Oct 2026 07:28:00 GMT',
          },
          chunks: ['{"a":', '1}'],
        }),
    ],
  });

  const pending = security.fetchUrl({ url: 'https://api.example.com/v1/x?q=1' });
  clock.advance(15);
  const result = await pending;

  assert.equal(request.calls.length, 1);
  const call = request.calls[0];
  const { options } = call;
  assert.equal(call.ended, true);
  assert.equal(options.protocol, 'https:');
  assert.equal(options.hostname, 'api.example.com');
  assert.equal(options.path, '/v1/x?q=1');
  assert.equal(options.method, 'GET');
  assert.equal(options.servername, 'api.example.com');
  assert.equal(options.port ?? '', '');
  assert.equal(typeof options.lookup, 'function');

  const single = await callLookup(options.lookup, 'api.example.com', { family: 0 });
  assert.deepEqual(single, { address: PUBLIC_A, family: 4 });
  const all = await new Promise((resolve, reject) => {
    options.lookup('api.example.com', { all: true }, (error, addresses) => {
      if (error) {
        reject(error);
      } else {
        resolve(addresses);
      }
    });
  });
  assert.deepEqual(all, [{ address: PUBLIC_A, family: 4 }]);

  assert.deepEqual(result, {
    ok: true,
    status: 200,
    headers: {
      'content-type': 'application/json',
      'content-length': '8',
      'last-modified': 'Wed, 21 Oct 2026 07:28:00 GMT',
    },
    body: '{"a":1}',
    truncated: false,
    durationMs: 15,
    finalUrl: 'https://api.example.com/v1/x?q=1',
  });
});

test('B03 web 连接固定: http 无 SNI、显式端口保留、优先 IPv4', async (t) => {
  const { request, security } = await openWeb(t, {
    webWhitelist: ['http://plain.example.com:8080/'],
    dnsTable: {
      'plain.example.com': [
        { address: '2606:4700:4700::1111', family: 6 },
        { address: PUBLIC_A, family: 4 },
      ],
    },
    requestHandlers: [(call) => respondWith(call, { status: 200, body: 'ok' })],
  });

  const result = await security.fetchUrl({ url: 'http://plain.example.com:8080/x' });
  assert.equal(result.ok, true);
  const { options } = request.calls[0];
  assert.equal(options.protocol, 'http:');
  assert.equal(options.port, '8080');
  assert.equal(options.servername, undefined);
  assert.equal(options.hostname, 'plain.example.com');

  const pinned = await callLookup(options.lookup, 'plain.example.com', { family: 0 });
  assert.deepEqual(pinned, { address: PUBLIC_A, family: 4 }, '有 IPv4 时优先 IPv4');
});

test('B03 web 连接固定: 只有公网 IPv6 时 lookup 返回 IPv6', async (t) => {
  const v6 = '2606:4700:4700::1111';
  const { request, security } = await openWeb(t, {
    webWhitelist: ['https://v6.example.com/'],
    dnsTable: { 'v6.example.com': [{ address: v6, family: 6 }] },
    requestHandlers: [(call) => respondWith(call, { status: 200, body: 'v6' })],
  });

  await security.fetchUrl({ url: 'https://v6.example.com/' });
  const pinned = await callLookup(request.calls[0].options.lookup, 'v6.example.com', {});
  assert.deepEqual(pinned, { address: v6, family: 6 });
});

test('B03 web 返回: 非 2xx 返回 ok:false 不抛错；只保留白名单响应头', async (t) => {
  for (const item of [
    { status: 404, body: 'missing' },
    { status: 500, body: 'boom' },
    { status: 304, body: '' },
  ]) {
    await t.test(String(item.status), async (t) => {
      const { security } = await openWeb(t, {
        webWhitelist: ['https://api.example.com/'],
        requestHandlers: [
          (call) =>
            respondWith(call, {
              status: item.status,
              headers: {
                'content-type': 'text/plain',
                'set-cookie': 'session=secret',
                'x-internal': 'no',
                ...(item.headers ?? {}),
              },
              body: item.body,
            }),
        ],
      });

      const result = await security.fetchUrl({ url: 'https://api.example.com/x' });
      assert.equal(result.ok, false);
      assert.equal(result.status, item.status);
      assert.equal(result.truncated, false);
      assert.deepEqual(Object.keys(result.headers).sort(), ['content-type']);
      assert.equal(result.headers['set-cookie'], undefined);
      assert.equal(result.headers['x-internal'], undefined);
    });
  }
});

test('B03 web 重定向: 手动跟随 ≤3 跳，每跳重新做 URL/白名单/SSRF 校验，finalUrl 为最后一跳', async (t) => {
  const { dns, request, security } = await openWeb(t, {
    webWhitelist: ['https://api.example.com/', 'https://b.example.com/'],
    requestHandlers: [
      (call) => respondWith(call, { status: 302, headers: { location: 'https://b.example.com/next' } }),
      (call) => respondWith(call, { status: 200, body: 'done' }),
    ],
  });

  const result = await security.fetchUrl({ url: 'https://api.example.com/start' });
  assert.equal(result.ok, true);
  assert.equal(result.finalUrl, 'https://b.example.com/next');
  assert.equal(result.body, 'done');
  assert.equal(request.calls.length, 2);
  assert.equal(dns.calls.length, 2, '每跳都重新解析');
  assert.equal(request.calls[1].options.hostname, 'b.example.com');
  assert.equal(request.calls[1].options.servername, 'b.example.com');
  const pinned = await callLookup(request.calls[1].options.lookup, 'b.example.com', {});
  assert.deepEqual(pinned, { address: PUBLIC_B, family: 4 });

  // 相对 Location 基于当前 URL 解析。
  const relative = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
    requestHandlers: [
      (call) => respondWith(call, { status: 307, headers: { location: '/relative?x=1' } }),
      (call) => respondWith(call, { status: 200, body: 'rel' }),
    ],
  });
  const relativeResult = await relative.security.fetchUrl({ url: 'https://api.example.com/start' });
  assert.equal(relativeResult.finalUrl, 'https://api.example.com/relative?x=1');
  assert.equal(relative.request.calls[1].options.path, '/relative?x=1');
});

test('B03 web 重定向: 跨 host 不在白名单/跳到私网/超过 3 跳/缺 Location → 拒绝', async (t) => {
  await t.test('跨 host 不在白名单', async (t) => {
    const { request, security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/'],
      requestHandlers: [
        (call) => respondWith(call, { status: 302, headers: { location: 'https://evil.example.com/' } }),
      ],
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/start' }),
      'blocked-url',
    );
    assert.equal(request.calls.length, 1, '第二跳未发起连接');
  });

  await t.test('跳到私网地址（即使白名单命中）', async (t) => {
    const { request, security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/', 'https://127.0.0.1/'],
      requestHandlers: [
        (call) => respondWith(call, { status: 302, headers: { location: 'https://127.0.0.1/' } }),
      ],
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/start' }),
      'blocked-url',
    );
    assert.equal(request.calls.length, 1);
  });

  await t.test('超过 3 跳', async (t) => {
    const handlers = Array.from({ length: 6 }, (_, index) => (call) =>
      respondWith(call, {
        status: 302,
        headers: { location: `https://api.example.com/r${index + 2}` },
      }),
    );
    const { request, security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/'],
      requestHandlers: handlers,
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/r1' }),
      'http-error',
    );
    assert.equal(request.calls.length, 4, '初始请求 + 3 次跟随');
  });

  await t.test('301/302/303/307/308 缺 Location', async (t) => {
    for (const status of [301, 302, 303, 307, 308]) {
      const { request, security } = await openWeb(t, {
        webWhitelist: ['https://api.example.com/'],
        requestHandlers: [(call) => respondWith(call, { status })],
      });
      await rejectsWithSecurityError(
        security.fetchUrl({ url: 'https://api.example.com/start' }),
        'http-error',
      );
      assert.equal(request.calls.length, 1, String(status));
    }
  });
});

test('B03 web 重定向: 恰好 3 跳后 200 成功', async (t) => {
  const handlers = [
    (call) => respondWith(call, { status: 301, headers: { location: 'https://api.example.com/r2' } }),
    (call) => respondWith(call, { status: 302, headers: { location: 'https://api.example.com/r3' } }),
    (call) => respondWith(call, { status: 303, headers: { location: 'https://api.example.com/r4' } }),
    (call) => respondWith(call, { status: 200, body: 'arrived' }),
  ];
  const { request, security } = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
    requestHandlers: handlers,
  });
  const result = await security.fetchUrl({ url: 'https://api.example.com/r1' });
  assert.equal(result.ok, true);
  assert.equal(result.body, 'arrived');
  assert.equal(result.finalUrl, 'https://api.example.com/r4');
  assert.equal(request.calls.length, 4);
});

test('B03 web 大小: 超过 maxBytes 截断但不失败；默认 256KB，clamp [1KB, 4MB]', async (t) => {
  const truncatedRun = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
    requestHandlers: [
      (call) =>
        respondWith(call, {
          status: 200,
          chunks: [Buffer.alloc(600, 'a'), Buffer.alloc(600, 'b'), Buffer.alloc(100, 'c')],
        }),
    ],
  });
  const truncated = await truncatedRun.security.fetchUrl({
    url: 'https://api.example.com/big',
    maxBytes: 1_024,
  });
  assert.equal(truncated.ok, true, '截断不视为失败');
  assert.equal(truncated.truncated, true);
  assert.equal(Buffer.byteLength(truncated.body), 1_024);
  assert.equal(truncated.body, `${'a'.repeat(600)}${'b'.repeat(424)}`);
  assert.equal(truncatedRun.request.calls[0].response.destroyed, true, '超限停止读取');

  const clampedRun = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
    requestHandlers: [
      (call) => respondWith(call, { status: 200, body: Buffer.alloc(2_000, 'y') }),
    ],
  });
  const clamped = await clampedRun.security.fetchUrl({
    url: 'https://api.example.com/big',
    maxBytes: 10,
  });
  assert.equal(Buffer.byteLength(clamped.body), 1_024);
  assert.equal(clamped.truncated, true);

  const defaultRun = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
    requestHandlers: [
      (call) => respondWith(call, { status: 200, body: Buffer.alloc(300 * 1024, 'z') }),
    ],
  });
  const defaultResult = await defaultRun.security.fetchUrl({ url: 'https://api.example.com/big' });
  assert.equal(Buffer.byteLength(defaultResult.body), 256 * 1024);
  assert.equal(defaultResult.truncated, true);
});

test('B03 web 超时: 默认 10s、clamp [1s,60s]，到时 destroy 请求并抛 timeout', async (t) => {
  const cases = [
    { timeoutMs: undefined, delay: 10_000 },
    { timeoutMs: 5_000, delay: 5_000 },
    { timeoutMs: 1, delay: 1_000 },
    { timeoutMs: 120_000, delay: 60_000 },
  ];

  for (const item of cases) {
    const clock = makeClock();
    const { request, security } = await openWeb(t, {
      clock,
      webWhitelist: ['https://api.example.com/'],
      requestHandlers: [],
    });

    const pending = security.fetchUrl({
      url: 'https://api.example.com/slow',
      ...(item.timeoutMs === undefined ? {} : { timeoutMs: item.timeoutMs }),
    });
    await settle();
    assert.deepEqual(clock.delays(), [item.delay], String(item.timeoutMs));

    clock.fireAll();
    await rejectsWithSecurityError(pending, 'timeout');
    assert.equal(request.calls.length, 1);
    assert.equal(request.calls[0].destroyed, true);
  }
});

test('B03 web 错误: 请求器抛错/请求 error/响应 error → SecurityError(http-error)', async (t) => {
  await t.test('requestImpl 同步抛错', async (t) => {
    const root = await makeRoot(t);
    const clock = makeClock();
    const { logger } = makeLogger();
    const spawn = createSpawnMock();
    await writePolicyFile(root, { webWhitelist: ['https://api.example.com/'] });
    const dns = createDnsMock({ 'api.example.com': [PUBLIC_A] });
    const security = createSecurity({
      root,
      clock,
      logger,
      spawnImpl: spawn,
      dnsImpl: dns,
      requestImpl: () => {
        throw new Error('boom');
      },
    });
    t.after(() => security.close());
    await security.open();
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/' }),
      'http-error',
    );
  });

  await t.test('请求 error 事件', async (t) => {
    const { request, security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/'],
      requestHandlers: [
        (call) => {
          queueMicrotask(() => call.req.emit('error', new Error('ECONNRESET')));
        },
      ],
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/' }),
      'http-error',
    );
    assert.equal(request.calls.length, 1);
  });

  await t.test('响应 error 事件', async (t) => {
    const { security } = await openWeb(t, {
      webWhitelist: ['https://api.example.com/'],
      requestHandlers: [
        (call) => respondWith(call, { status: 200, error: new Error('stream reset') }),
      ],
    });
    await rejectsWithSecurityError(
      security.fetchUrl({ url: 'https://api.example.com/' }),
      'http-error',
    );
  });
});

test('B03 web 请求校验: 非法参数 invalid-input，且不解析不请求', async (t) => {
  const { dns, request, security } = await openWeb(t, {
    webWhitelist: ['https://api.example.com/'],
  });
  const cases = [
    null,
    {},
    { url: 42 },
    { url: '' },
    { url: 'https://api.example.com/', timeoutMs: '5000' },
    { url: 'https://api.example.com/', maxBytes: '1024' },
    { url: 'https://api.example.com/', maxBytes: Number.NaN },
    { url: 'https://api.example.com/', timeoutMs: Number.POSITIVE_INFINITY },
  ];
  for (const requestValue of cases) {
    await rejectsWithSecurityError(security.fetchUrl(requestValue), 'invalid-input');
  }
  assert.equal(dns.calls.length, 0);
  assert.equal(request.calls.length, 0);
});
