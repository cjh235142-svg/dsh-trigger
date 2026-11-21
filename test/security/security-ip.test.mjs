/**
 * B03 §4.3：IP/CIDR 分类、SSRF 地址段、fake-ip 段匹配。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isFakeIp,
  isPublicAddress,
  normalizeIpLiteral,
  parseCidr,
} from '../../src/security/ip.js';

test('B03 SSRF: IPv4 私有/回环/链路本地/组播/保留段全部非公网', () => {
  const blocked = [
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.255',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.1.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.0.5',
    '192.0.2.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
  ];
  for (const address of blocked) {
    assert.equal(isPublicAddress(address), false, address);
  }

  const publicAddresses = [
    '1.1.1.1',
    '8.8.8.8',
    '93.184.216.34',
    '172.15.0.1',
    '172.32.0.1',
    '192.0.1.1',
    '198.20.0.1',
    '198.51.99.1',
    '203.0.114.1',
    '223.255.255.255',
  ];
  for (const address of publicAddresses) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('B03 SSRF: IPv6 未指定/回环/ULA/链路本地/组播/IPv4-mapped/NAT64', () => {
  const blocked = [
    '::',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'febf::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:192.168.1.1',
    '::ffff:198.18.0.5',
    '64:ff9b::7f00:1',
    '64:ff9b::c612:5',
    'not-an-ip',
    '',
  ];
  for (const address of blocked) {
    assert.equal(isPublicAddress(address), false, address);
  }

  const publicAddresses = [
    '2001:4860:4860::8888',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
  ];
  for (const address of publicAddresses) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('B03 fake-ip: CIDR 解析与段匹配（含 IPv4-mapped / NAT64 内嵌 IPv4）', () => {
  const cidr = parseCidr('198.18.0.0/15');
  assert.ok(cidr);
  assert.equal(cidr.family, 4);
  assert.equal(cidr.prefix, 15);
  assert.equal(cidr.bytes.length, 4);

  const v6 = parseCidr('fd00::/8');
  assert.ok(v6);
  assert.equal(v6.family, 6);
  assert.equal(v6.prefix, 8);
  assert.equal(v6.bytes.length, 16);

  for (const bad of ['', 'foo', '10.0.0.0', '10.0.0.0/33', '::/129', '10.0.0.0/x', '1.2.3.4/8/8', null, 42]) {
    assert.equal(parseCidr(bad), null, String(bad));
  }

  const defaults = ['198.18.0.0/15'];
  assert.equal(isFakeIp('198.18.0.5', defaults), true);
  assert.equal(isFakeIp('198.19.255.255', defaults), true);
  assert.equal(isFakeIp('198.20.0.1', defaults), false);
  assert.equal(isFakeIp('10.0.0.1', defaults), false);
  assert.equal(isFakeIp('::ffff:198.18.0.5', defaults), true);
  assert.equal(isFakeIp('64:ff9b::c612:5', defaults), true);
  assert.equal(isFakeIp('not-an-ip', defaults), false);

  assert.equal(isFakeIp('10.1.2.3', ['10.0.0.0/8']), true);
  assert.equal(isFakeIp('11.1.2.3', ['10.0.0.0/8']), false);
  assert.equal(isFakeIp('fd12::1', ['fd00::/8']), true);
  assert.equal(isFakeIp('fe80::1', ['fd00::/8']), false);
});

test('B03 SSRF: IP 字面量归一化（去方括号），主机名不算字面量', () => {
  assert.equal(normalizeIpLiteral('192.168.0.1'), '192.168.0.1');
  assert.equal(normalizeIpLiteral('[::1]'), '::1');
  assert.equal(normalizeIpLiteral('::1'), '::1');
  assert.equal(normalizeIpLiteral('example.com'), null);
  assert.equal(normalizeIpLiteral(''), null);
  assert.equal(normalizeIpLiteral('999.1.1.1'), null);
});

test('B03 ip: CGNAT 与 6to4/Teredo 按非公网处理', () => {
  for (const address of ['100.64.0.1', '100.127.255.254', '2002:0a00:0001::1', '2001:0000:4136:e378::1']) {
    assert.equal(isPublicAddress(address), false, `${address} 应判为非公网`);
  }
  assert.equal(isPublicAddress('100.63.255.255'), true, '100.63/16 不是 CGNAT');
  assert.equal(isPublicAddress('100.128.0.1'), true, '100.128/16 不是 CGNAT');
});
