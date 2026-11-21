/**
 * B03 §5/§6：生命周期 —— open 幂等、close 后执行/更新拒绝、读策略仍可用、close drain 写队列。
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
  readPolicyFile,
  rejectsWithSecurityError,
  writePolicyFile,
} from './helpers.mjs';

test('B03 close: 关闭后 runShell/fetchUrl/updatePolicy reject storage-error，读策略可用', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const dns = createDnsMock({ 'api.example.com': ['93.184.216.34'] });
  const request = createRequestMock([]);
  await writePolicyFile(root, {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://api.example.com/'],
  });
  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: spawn,
    dnsImpl: dns,
    requestImpl: request,
  });
  await security.open();
  const policy = security.getPolicy();

  const closing = security.close();
  assert.equal(security.close(), closing, 'close 幂等，返回同一个 Promise');
  await closing;
  assert.equal(security.close(), closing, '重复 close 仍返回同一 Promise');

  await rejectsWithSecurityError(security.runShell({ command: 'uptime' }), 'storage-error');
  await rejectsWithSecurityError(
    security.fetchUrl({ url: 'https://api.example.com/' }),
    'storage-error',
  );
  await rejectsWithSecurityError(
    security.updatePolicy({ shellWhitelist: ['df'] }),
    'storage-error',
  );
  assert.deepEqual(security.getPolicy(), policy, '关闭后 getPolicy 仍可读');
  assert.equal(security.getSandboxStatus(), 'bwrap');

  await assert.rejects(security.open(), (error) => {
    assert.equal(error.name, 'SecurityError');
    assert.equal(error.code, 'storage-error');
    return true;
  });

  assert.equal(spawn.execs().length, 0, '关闭后不执行命令');
  assert.equal(dns.calls.length, 0, '关闭后不解析');
  assert.equal(request.calls.length, 0, '关闭后不请求');
});

test('B03 close: 无 open 时 close 安全；flush 在 close 后 resolve', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  await security.close();
  await security.close();
  await security.flush();
  assert.deepEqual(security.getPolicy().shellWhitelist, []);
});

test('B03 close: drain 已入队的 updatePolicy，写盘完成后 close 才 resolve', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  await security.open();

  const updating = security.updatePolicy({ shellWhitelist: ['uptime'] });
  const closing = security.close();
  await closing;
  await updating;

  const persisted = await readPolicyFile(root);
  assert.deepEqual(persisted.shell.whitelist, ['uptime'], 'close 前入队的写已完成');
  assert.deepEqual(security.getPolicy().shellWhitelist, ['uptime']);
});

test('B03 flush: 等当前写队列清空', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());
  await security.open();

  security.updatePolicy({ shellWhitelist: ['uptime'] });
  await security.flush();
  assert.deepEqual(security.getPolicy().shellWhitelist, ['uptime']);
});

test('B03 updatePolicy: 未 open 时先 open 再写策略', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());

  await security.updatePolicy({ shellWhitelist: ['uptime'] });

  assert.equal(security.getSandboxStatus(), 'bwrap');
  assert.equal(spawn.selfChecks().length, 1);
  assert.deepEqual(security.getPolicy().shellWhitelist, ['uptime']);
  const persisted = await readPolicyFile(root);
  assert.deepEqual(persisted.shell.whitelist, ['uptime']);
});
