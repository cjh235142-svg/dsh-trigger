/**
 * B03 §2：安全策略存储 —— 缺失/加载/版本/损坏隔离/原子更新/COW/串行写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createSecurity } from './helpers.mjs';
import { StoreError } from '../../src/core/errors.js';
import { securityFile } from '../../src/core/paths.js';
import {
  assertSecurityError,
  createSpawnMock,
  exists,
  listNames,
  makeClock,
  makeLogger,
  makeRoot,
  readPolicyFile,
  readPolicyText,
  writePolicyFile,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

const FIXED_NOW = 1_763_730_000_000;

function makeSecurity(t, options) {
  const { root, clock, logger, spawn } = options;
  const security = createSecurity({
    root,
    clock,
    logger,
    spawnImpl: spawn,
  });
  t.after(() => security.close());
  return security;
}

test('B03 策略: 缺文件 → 空策略 + 默认 fakeIpCidrs，不建文件', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });

  assert.equal(security.getSandboxStatus(), 'unavailable');
  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: [],
    webWhitelist: [],
    fakeIpCidrs: ['198.18.0.0/15'],
  });

  await security.open();

  assert.equal(security.getSandboxStatus(), 'bwrap');
  assert.equal(spawn.selfChecks().length, 1);
  assert.deepEqual(await listNames(root), [], 'open 不创建 security.json');

  const policy = security.getPolicy();
  assert.deepEqual(policy, {
    shellWhitelist: [],
    webWhitelist: [],
    fakeIpCidrs: ['198.18.0.0/15'],
  });
  assert.ok(Object.isFrozen(policy), '策略对象冻结');
  assert.ok(Object.isFrozen(policy.shellWhitelist), '白名单数组冻结');
  assert.ok(Object.isFrozen(policy.webWhitelist));
  assert.ok(Object.isFrozen(policy.fakeIpCidrs));
});

test('B03 策略: 正常加载 shell/web 白名单与自定义 fakeIpCidrs', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const written = await writePolicyFile(root, {
    shellWhitelist: ['uptime', 'df -h', '/usr/bin/systemctl status'],
    webWhitelist: ['https://api.example.com/v1/', 'http://ifconfig.me/ip'],
    fakeIpCidrs: ['10.0.0.0/8'],
  });

  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();

  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: ['uptime', 'df -h', '/usr/bin/systemctl status'],
    webWhitelist: ['https://api.example.com/v1/', 'http://ifconfig.me/ip'],
    fakeIpCidrs: ['10.0.0.0/8'],
  });
  assert.equal(await readPolicyText(root), written.text, 'open 不改写文件');
});

test('B03 策略: formatVersion !== 1 → StoreError(format-version)，不改文件、不隔离、不自检；修复后可重开', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger, errors } = makeLogger();
  const spawn = createSpawnMock();
  await mkdir(root, { recursive: true, mode: 0o700 });
  const original = `${JSON.stringify(
    {
      formatVersion: 2,
      updatedAt: 123,
      shell: { whitelist: ['uptime'] },
      web: { whitelist: [], fakeIpCidrs: ['198.18.0.0/15'] },
    },
    null,
    2,
  )}\n`;
  await writeFile(securityFile(root), original);

  const security = makeSecurity(t, { root, clock, logger, spawn });

  await assert.rejects(security.open(), (error) => {
    assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
    assert.equal(error.name, 'StoreError');
    assert.equal(error.code, 'format-version');
    return true;
  });

  assert.equal(await readFile(securityFile(root), 'utf8'), original, '文件内容不变');
  assert.deepEqual(await listNames(root), ['security.json'], '不隔离、不额外建文件');
  assert.equal(errors().length, 0, '版本不匹配不是损坏，不记 error');
  assert.equal(spawn.selfChecks().length, 0, '加载失败不跑自检');
  assert.equal(security.getSandboxStatus(), 'unavailable');
  assert.deepEqual(security.getPolicy().shellWhitelist, []);

  // 修复版本后 open 可以重试（失败的 open 不缓存）。
  await writePolicyFile(root, { shellWhitelist: ['uptime'] });
  await security.open();
  assert.deepEqual(security.getPolicy().shellWhitelist, ['uptime']);
  assert.equal(spawn.selfChecks().length, 1);
});

test('B03 策略: JSON 坏 / 形状非法 → 隔离 .corrupt-<now> + 空策略 + logger.error', async (t) => {
  const cases = [
    { name: 'bad-json', content: '{ not json' },
    { name: 'top-level-array', content: '[]' },
    { name: 'top-level-scalar', content: '"hello"' },
    {
      name: 'missing-format-version',
      content: JSON.stringify({ shell: { whitelist: [] }, web: { whitelist: [] } }),
    },
    {
      name: 'shell-not-object',
      content: JSON.stringify({ formatVersion: 1, shell: [], web: { whitelist: [] } }),
    },
    {
      name: 'shell-whitelist-not-array',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: 'uptime' },
        web: { whitelist: [] },
      }),
    },
    {
      name: 'shell-item-not-string',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [42] },
        web: { whitelist: [] },
      }),
    },
    {
      name: 'shell-item-empty',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [''] },
        web: { whitelist: [] },
      }),
    },
    {
      name: 'shell-item-unparseable',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: ['df; rm -rf /'] },
        web: { whitelist: [] },
      }),
    },
    {
      name: 'web-whitelist-not-array',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [] },
        web: { whitelist: null },
      }),
    },
    {
      name: 'web-item-invalid-url',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [] },
        web: { whitelist: ['ftp://example.com/'] },
      }),
    },
    {
      name: 'web-item-userinfo',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [] },
        web: { whitelist: ['https://user:pass@example.com/'] },
      }),
    },
    {
      name: 'fake-ip-invalid-cidr',
      content: JSON.stringify({
        formatVersion: 1,
        shell: { whitelist: [] },
        web: { whitelist: [], fakeIpCidrs: ['not-a-cidr'] },
      }),
    },
    {
      name: 'missing-web-object',
      content: JSON.stringify({ formatVersion: 1, shell: { whitelist: [] } }),
    },
  ];

  for (const item of cases) {
    await t.test(item.name, async (t) => {
      const root = await makeRoot(t);
      const clock = makeClock(FIXED_NOW);
      const { logger, errors } = makeLogger();
      const spawn = createSpawnMock();
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(securityFile(root), item.content);

      const security = makeSecurity(t, { root, clock, logger, spawn });
      await security.open();

      assert.deepEqual(security.getPolicy(), {
        shellWhitelist: [],
        webWhitelist: [],
        fakeIpCidrs: ['198.18.0.0/15'],
      });
      assert.ok(errors().length >= 1, '应记录 logger.error');

      const corruptName = `security.json.corrupt-${clock.now()}`;
      assert.deepEqual(await listNames(root), [corruptName], '原文件改名隔离');
      assert.equal(await exists(securityFile(root)), false);
      assert.equal(await readFile(path.join(root, corruptName), 'utf8'), item.content);
      assert.equal(spawn.selfChecks().length, 1, '隔离后仍可继续自检');
    });
  }
});

test('B03 策略: 隔离文件名重名时追加 -1 序号，旧隔离文件保留', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await mkdir(root, { recursive: true, mode: 0o700 });
  const garbage = '{ broken';
  await writeFile(securityFile(root), garbage);
  const firstCorrupt = path.join(root, `security.json.corrupt-${clock.now()}`);
  await writeFile(firstCorrupt, 'older corrupt file');

  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();

  assert.equal(await readFile(firstCorrupt, 'utf8'), 'older corrupt file');
  assert.equal(
    await readFile(path.join(root, `security.json.corrupt-${clock.now()}-1`), 'utf8'),
    garbage,
  );
  assert.equal(await exists(securityFile(root)), false);
});

test('B03 策略: updatePolicy 原子写盘，整体替换数组，写成功后才换快照', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();

  await security.updatePolicy({
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com/'],
  });

  const first = await readPolicyFile(root);
  assert.deepEqual(first, {
    formatVersion: 1,
    updatedAt: FIXED_NOW,
    shell: { whitelist: ['uptime'] },
    web: {
      whitelist: ['https://example.com/'],
      fakeIpCidrs: ['198.18.0.0/15'],
    },
  });
  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com/'],
    fakeIpCidrs: ['198.18.0.0/15'],
  });

  clock.advance(1_000);
  await security.updatePolicy({
    shellWhitelist: ['df', 'uptime -p'],
    webWhitelist: [],
    fakeIpCidrs: ['10.0.0.0/8', 'fd00::/8'],
  });

  const second = await readPolicyFile(root);
  assert.equal(second.updatedAt, FIXED_NOW + 1_000);
  assert.deepEqual(second.shell.whitelist, ['df', 'uptime -p']);
  assert.deepEqual(second.web.whitelist, []);
  assert.deepEqual(second.web.fakeIpCidrs, ['10.0.0.0/8', 'fd00::/8']);
  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: ['df', 'uptime -p'],
    webWhitelist: [],
    fakeIpCidrs: ['10.0.0.0/8', 'fd00::/8'],
  });

  // 只给一个字段时其他字段保留当前快照。
  await security.updatePolicy({ webWhitelist: ['https://example.org/x'] });
  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: ['df', 'uptime -p'],
    webWhitelist: ['https://example.org/x'],
    fakeIpCidrs: ['10.0.0.0/8', 'fd00::/8'],
  });
});

test('B03 策略: 写盘失败 → StoreError(storage-error)，内存/磁盘停在旧版本，后续写恢复', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();
  await security.updatePolicy({ shellWhitelist: ['uptime'] });
  const beforeText = await readPolicyText(root);
  const beforePolicy = security.getPolicy();

  await chmod(root, 0o500);
  try {
    await assert.rejects(
      security.updatePolicy({ shellWhitelist: ['df'] }),
      (error) => {
        assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
        assert.equal(error.code, 'storage-error');
        assert.ok(error.cause, 'storage-error 应保留底层 cause');
        return true;
      },
    );
    assert.deepEqual(security.getPolicy(), beforePolicy, '失败不换内存快照');
    assert.equal(await readPolicyText(root), beforeText, '失败不改写文件');
  } finally {
    await chmod(root, 0o700);
  }

  await security.updatePolicy({ shellWhitelist: ['df'] });
  assert.deepEqual(security.getPolicy().shellWhitelist, ['df']);
});

test('B03 策略: 并发 updatePolicy 串行合并，后一个基于前一个快照', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();

  await Promise.all([
    security.updatePolicy({ shellWhitelist: ['uptime'] }),
    security.updatePolicy({ webWhitelist: ['https://example.com/'] }),
  ]);

  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: ['uptime'],
    webWhitelist: ['https://example.com/'],
    fakeIpCidrs: ['198.18.0.0/15'],
  });
  const persisted = await readPolicyFile(root);
  assert.deepEqual(persisted.shell.whitelist, ['uptime']);
  assert.deepEqual(persisted.web.whitelist, ['https://example.com/']);

  await Promise.all([
    security.updatePolicy({ shellWhitelist: ['df'] }),
    security.updatePolicy({ shellWhitelist: ['cat'] }),
  ]);
  assert.deepEqual(security.getPolicy().shellWhitelist, ['cat'], '按入队顺序后者胜出');
});

test('B03 策略: updatePolicy 只做 shape 校验，非法输入 SecurityError(invalid-input) 且不落盘', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });
  await security.open();

  const cases = [
    null,
    [],
    'x',
    { shellWhitelist: 'uptime' },
    { shellWhitelist: [''] },
    { shellWhitelist: [42] },
    { shellWhitelist: ['df; rm -rf /'] },
    { webWhitelist: ['ftp://example.com/'] },
    { webWhitelist: ['https://user:pass@example.com/'] },
    { fakeIpCidrs: ['bad'] },
    { fakeIpCidrs: ['10.0.0.0/33'] },
    { fakeIpCidrs: ['2001:db8::/129'] },
    { unknown: [] },
  ];

  for (const patch of cases) {
    await assert.rejects(
      security.updatePolicy(patch),
      (error) => assertSecurityError(error, 'invalid-input'),
    );
  }

  assert.equal(await exists(securityFile(root)), false, '非法 patch 不写文件');
  assert.deepEqual(security.getPolicy(), {
    shellWhitelist: [],
    webWhitelist: [],
    fakeIpCidrs: ['198.18.0.0/15'],
  });
});

test('B03 策略: open 幂等（并发/重复只自检一次）', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock(FIXED_NOW);
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  const security = makeSecurity(t, { root, clock, logger, spawn });

  await Promise.all([security.open(), security.open(), security.open()]);
  await security.open();
  assert.equal(spawn.selfChecks().length, 1);
});
