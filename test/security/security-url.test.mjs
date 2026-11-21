/**
 * B03 §4.1/§4.2：URL 校验与白名单匹配（scheme/host/port/path 边界，query 不参与）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  compileWebWhitelist,
  matchesWebWhitelist,
  validateUrl,
} from '../../src/security/url.js';
import {
  clampShellOutputBytes,
  clampTimeout,
  clampWebMaxBytes,
} from '../../src/security/limits.js';

test('B03 URL 校验: 只接受绝对 http(s)、拒绝 userinfo/控制字符/相对 URL', () => {
  const valid = [
    'https://example.com',
    'http://example.com/a/b?q=1#frag',
    'HTTPS://EXAMPLE.COM/v1',
    'https://example.com:8443/x',
    'http://[::1]:8080/x',
  ];
  for (const raw of valid) {
    const url = validateUrl(raw);
    assert.ok(url instanceof URL, raw);
  }

  const invalid = [
    '',
    '   ',
    null,
    undefined,
    42,
    'example.com/path',
    '//example.com/x',
    '/relative',
    'ftp://example.com/x',
    'file:///etc/passwd',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'https://example.com/\n',
    'https://example.com/\t',
    'https://example.com/\u0000',
    ' https://example.com/',
    'https://example.com/ ',
    'http:///x',
    'https://example.com:99999/',
  ];
  for (const raw of invalid) {
    assert.throws(
      () => validateUrl(raw),
      (error) => {
        assert.equal(error.name, 'SecurityError');
        assert.equal(error.code, 'invalid-input');
        return true;
      },
      String(raw),
    );
  }
});

test('B03 URL 白名单: scheme/host(大小写不敏感)/有效端口/path 边界', () => {
  const compile = (entry) => compileWebWhitelist([entry]);

  const cases = [
    { entry: 'https://api.example.com/v1/', url: 'https://api.example.com/v1/x', expected: true },
    { entry: 'https://api.example.com/v1/', url: 'https://api.example.com/v2/x', expected: false },
    { entry: 'https://api.example.com/v1/', url: 'https://api.example.com/v1', expected: false },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v1', expected: true },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v1/', expected: true },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v1/x', expected: true },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v10', expected: false },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v1x', expected: false },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com/v1?q=1', expected: true },
    {
      entry: 'https://api.example.com/v1?foo=bar',
      url: 'https://api.example.com/v1/x?other=1',
      expected: true,
    },
    { entry: 'https://api.example.com/v1#hash', url: 'https://api.example.com/v1', expected: true },
    { entry: 'https://api.example.com/', url: 'https://api.example.com/anything/here', expected: true },
    { entry: 'https://api.example.com', url: 'https://api.example.com/anything', expected: true },
    { entry: 'https://API.Example.COM/v1', url: 'https://api.example.com/v1/x', expected: true },
    { entry: 'HTTPS://api.example.com/v1', url: 'https://api.example.com/v1', expected: true },
    { entry: 'http://api.example.com/v1', url: 'https://api.example.com/v1', expected: false },
    { entry: 'https://api.example.com/v1', url: 'http://api.example.com/v1', expected: false },
    { entry: 'https://api.example.com:8443/v1', url: 'https://api.example.com:8443/v1', expected: true },
    { entry: 'https://api.example.com:8443/v1', url: 'https://api.example.com/v1', expected: false },
    { entry: 'https://api.example.com:443/v1', url: 'https://api.example.com/v1', expected: true },
    { entry: 'https://api.example.com/v1', url: 'https://api.example.com:8443/v1', expected: false },
    { entry: 'https://example.com/', url: 'https://foo.example.com/', expected: false },
    { entry: 'https://example.com/', url: 'https://example.com.evil.test/', expected: false },
    { entry: 'http://[::1]:8080/x', url: 'http://[::1]:8080/x/y', expected: true },
    { entry: 'http://[::1]:8080/x', url: 'http://[::2]:8080/x', expected: false },
    { entry: 'https://example.com/v1', url: 'https://example.com/V1', expected: false },
  ];

  for (const item of cases) {
    const compiled = compile(item.entry);
    assert.equal(
      matchesWebWhitelist(validateUrl(item.url), compiled),
      item.expected,
      `${item.entry} vs ${item.url}`,
    );
  }

  assert.equal(matchesWebWhitelist(validateUrl('https://example.com/'), []), false, '空白名单全拒');
});

test('B03 URL 白名单: 非法白名单项在编译期拒绝', () => {
  for (const entry of ['ftp://example.com/', 'not-a-url', 'https://user:pass@example.com/']) {
    assert.throws(
      () => compileWebWhitelist([entry]),
      (error) => {
        assert.equal(error.name, 'SecurityError');
        assert.equal(error.code, 'invalid-input');
        return true;
      },
      entry,
    );
  }
});

test('B03 限制 clamp: 超时 [1s,60s]、shell 输出 [1KB,1MB]、web 响应 [1KB,4MB]', () => {
  assert.equal(clampTimeout(undefined), 10_000);
  assert.equal(clampTimeout(1), 1_000);
  assert.equal(clampTimeout(5_000), 5_000);
  assert.equal(clampTimeout(120_000), 60_000);

  assert.equal(clampShellOutputBytes(undefined), 64 * 1024);
  assert.equal(clampShellOutputBytes(10), 1_024);
  assert.equal(clampShellOutputBytes(500 * 1024), 500 * 1024);
  assert.equal(clampShellOutputBytes(2 * 1024 * 1024), 1024 * 1024);

  assert.equal(clampWebMaxBytes(undefined), 256 * 1024);
  assert.equal(clampWebMaxBytes(10), 1_024);
  assert.equal(clampWebMaxBytes(1024 * 1024), 1024 * 1024);
  assert.equal(clampWebMaxBytes(8 * 1024 * 1024), 4 * 1024 * 1024);
});
