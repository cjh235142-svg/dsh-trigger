/**
 * Windows 平台：bwrap 沙箱不存在时的失败关闭语义。
 *
 * 通过 `createSecurity({ platform: 'win32' })` 注入平台，在 POSIX CI 上也能验证。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSecurity } from './helpers.mjs';
import { makeClock, makeLogger, makeRoot } from './helpers.mjs';

test('B03 Windows: 沙箱状态为 unsupported-platform，且不尝试 spawn bwrap', async (t) => {
  const root = await makeRoot(t);
  const { logger } = makeLogger();
  const spawnCalls = [];
  const spawn = (...args) => {
    spawnCalls.push(args);
    throw new Error('Windows 上不应尝试 spawn bwrap');
  };
  const security = createSecurity({
    root,
    clock: makeClock(),
    logger,
    spawnImpl: /** @type {any} */ (spawn),
    platform: 'win32',
  });
  t.after(() => security.close());

  await security.open();

  assert.equal(security.getSandboxStatus(), 'unsupported-platform');
  assert.deepEqual(spawnCalls, []);
});

test('B03 Windows: 已白名单命令仍返回 unsupported-platform 并说明平台原因', async (t) => {
  const root = await makeRoot(t);
  const { logger } = makeLogger();
  const security = createSecurity({
    root,
    clock: makeClock(),
    logger,
    spawnImpl: /** @type {any} */ (() => {
      throw new Error('不应 spawn');
    }),
    platform: 'win32',
  });
  t.after(() => security.close());

  await security.open();
  await security.updatePolicy({ shellWhitelist: ['uptime'] });

  const checked = security.checkShellCommand({ command: 'uptime' });
  assert.equal(checked.ok, false);
  assert.equal(checked.code, 'unsupported-platform');
  assert.match(checked.message, /Windows/);
  assert.equal(checked.sandboxUnavailable, true);

  await assert.rejects(security.runShell({ command: 'uptime' }), (error) => {
    assert.match(error.message, /Windows/);
    return true;
  });
});

test('B03 Windows: 未白名单命令仍先报 not-whitelisted（与平台无关）', async (t) => {
  const root = await makeRoot(t);
  const { logger } = makeLogger();
  const security = createSecurity({
    root,
    clock: makeClock(),
    logger,
    spawnImpl: /** @type {any} */ (() => {
      throw new Error('不应 spawn');
    }),
    platform: 'win32',
  });
  t.after(() => security.close());

  await security.open();
  const checked = security.checkShellCommand({ command: 'uptime' });
  assert.equal(checked.code, 'not-whitelisted');
});
