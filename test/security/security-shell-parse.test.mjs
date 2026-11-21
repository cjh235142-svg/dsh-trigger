/**
 * B03 §3.1/§3.2：命令解析（不经过 shell）与 token 前缀白名单。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSecurity } from '../../src/security/index.js';
import { matchCommand, parseCommand } from '../../src/security/shell.js';
import {
  createSpawnMock,
  makeClock,
  makeLogger,
  makeRoot,
  rejectsWithSecurityError,
  writePolicyFile,
} from './helpers.mjs';

test('B03 命令解析: 引号、连续空白、空参数', () => {
  const cases = [
    { input: 'df -h', expected: ['df', '-h'] },
    { input: '  df   -h   /  ', expected: ['df', '-h', '/'] },
    { input: 'df\t-h', expected: ['df', '-h'] },
    { input: 'echo "a b"', expected: ['echo', 'a b'] },
    { input: "echo 'a b'", expected: ['echo', 'a b'] },
    { input: 'echo "a \'b\'"', expected: ['echo', "a 'b'"] },
    { input: 'echo \'a "b"\'', expected: ['echo', 'a "b"'] },
    { input: 'echo ""', expected: ['echo', ''] },
    { input: 'echo "a"\'b\'', expected: ['echo', 'ab'] },
    { input: '"df" -h', expected: ['df', '-h'] },
    { input: 'echo "a;b"', expected: ['echo', 'a;b'] },
    { input: 'echo "a|b"', expected: ['echo', 'a|b'] },
    { input: 'echo "$HOME $(id)"', expected: ['echo', '$HOME $(id)'] },
    { input: 'echo \'a;b & c\'', expected: ['echo', 'a;b & c'] },
    { input: 'echo a\\ b', expected: ['echo', 'a\\', 'b'] },
  ];

  for (const item of cases) {
    assert.deepEqual(parseCommand(item.input), item.expected, item.input);
  }
});

test('B03 命令解析: 空命令 / 未闭合引号 / 控制字符 → invalid-input', async () => {
  const inputs = [
    '',
    '   ',
    '""',
    "''",
    'echo "unterminated',
    "echo 'unterminated",
    'df; rm -rf /',
    'df && rm -rf /',
    'df | cat',
    'df > /tmp/x',
    'df < /etc/passwd',
    'df `id`',
    'df $(id)',
    'df $HOME',
    'df (x)',
    'df {x}',
    'df\n-h',
    'df\r-h',
    'df \u0000 -h',
    null,
    undefined,
    42,
  ];

  for (const input of inputs) {
    await assert.rejects(async () => parseCommand(input), (error) => {
      assert.equal(error.name, 'SecurityError');
      assert.equal(error.code, 'invalid-input');
      return true;
    });
  }
});

test('B03 白名单: token 前缀逐项严格相等、大小写敏感、空白名单全拒', () => {
  const cases = [
    { command: ['uptime'], whitelist: [['uptime']], expected: true },
    { command: ['df', '-h'], whitelist: [['df']], expected: true },
    { command: ['df', '-h', '/'], whitelist: [['df', '-h']], expected: true },
    { command: ['df', '-h'], whitelist: [['df', '-i']], expected: false },
    { command: ['df', '-h'], whitelist: [['df', '-h', '--extra']], expected: false },
    { command: ['df'], whitelist: [['df', '-h']], expected: false },
    { command: ['DF'], whitelist: [['df']], expected: false },
    { command: ['df', '-H'], whitelist: [['df', '-h']], expected: false },
    { command: ['dfx'], whitelist: [['df']], expected: false },
    { command: ['df', '-h'], whitelist: [], expected: false },
    {
      command: ['/usr/bin/systemctl', 'status'],
      whitelist: [['/usr/bin/systemctl', 'status']],
      expected: true,
    },
    {
      command: ['df', '-h'],
      whitelist: [
        ['uptime'],
        ['df'],
      ],
      expected: true,
    },
  ];

  for (const item of cases) {
    assert.equal(
      matchCommand(item.command, item.whitelist),
      item.expected,
      JSON.stringify(item),
    );
  }
});

test('B03 白名单: 未命中/非法命令在 spawn 之前拒绝（注入 spawn 零调用）', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock();
  await writePolicyFile(root, { shellWhitelist: ['df -h'] });
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());
  await security.open();

  await rejectsWithSecurityError(security.runShell({ command: 'df -i' }), 'not-whitelisted');
  await rejectsWithSecurityError(security.runShell({ command: 'rm -rf /' }), 'not-whitelisted');
  assert.equal(spawn.execs().length, 0, '不命中白名单不产生进程');

  await rejectsWithSecurityError(security.runShell({ command: 'df; rm -rf /' }), 'invalid-input');
  await rejectsWithSecurityError(security.runShell({ command: '   ' }), 'invalid-input');
  await rejectsWithSecurityError(security.runShell({ command: 'df -h', cwd: 'relative' }), 'invalid-input');
  assert.equal(spawn.execs().length, 0, '非法输入不产生进程');
});
