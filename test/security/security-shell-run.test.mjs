/**
 * B03 §3.3：bwrap 沙箱执行、argv/env/cwd、无网络隔离、超时、截断与结果形状。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createSecurity } from '../../src/security/index.js';
import {
  createSpawnMock,
  makeClock,
  makeLogger,
  makeRoot,
  rejectsWithSecurityError,
  waitFor,
  writePolicyFile,
} from './helpers.mjs';

const SHELL_WHITELIST = ['uptime', 'df', 'cat', 'sleep', '/usr/bin/systemctl status'];

function expectedEnv() {
  const env = { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp' };
  if (process.env.LANG) {
    env.LANG = process.env.LANG;
  }
  return env;
}

function expectedBwrapArgs(argv, cwd = '/') {
  const args = [
    '--ro-bind',
    '/',
    '/',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    '--unshare-pid',
    '--die-with-parent',
    '--chdir',
    cwd,
    '--setenv',
    'PATH',
    '/usr/local/bin:/usr/bin:/bin',
    '--setenv',
    'HOME',
    '/tmp',
  ];
  if (process.env.LANG) {
    args.push('--setenv', 'LANG', process.env.LANG);
  }
  args.push('--', ...argv);
  return args;
}

async function openSecurity(t, spawnOptions = {}) {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock(spawnOptions);
  await writePolicyFile(root, { shellWhitelist: SHELL_WHITELIST });
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());
  await security.open();
  return { root, clock, logger, spawn, security };
}

async function startRun(security, spawn, request) {
  const before = spawn.execs().length;
  const pending = security.runShell(request);
  const exec = await waitFor(() => spawn.execs()[before], '应已 spawn 子进程');
  return { pending, exec };
}

test('B03 沙箱: argv/env/cwd 正确，包含只读根 + tmpfs /tmp + 独立 pid + die-with-parent，且不断网', async (t) => {
  const { clock, spawn, security } = await openSecurity(t);
  const { pending, exec } = await startRun(security, spawn, { command: 'df -h /' });

  assert.equal(exec.command, 'bwrap');
  assert.deepEqual(exec.args, expectedBwrapArgs(['df', '-h', '/']));
  assert.equal(exec.args.includes('--unshare-net'), false, 'shell 探针不断网');
  assert.ok(exec.args.includes('--ro-bind'), '只读根');
  assert.ok(exec.args.includes('--tmpfs'), '/tmp 为 tmpfs');
  assert.ok(exec.args.includes('--unshare-pid'), '独立 pid namespace');
  assert.ok(exec.args.includes('--die-with-parent'), '父进程退出即清理');

  assert.equal(exec.options.detached, true, '独立进程组，便于 kill(-pid)');
  assert.deepEqual(exec.options.env, expectedEnv(), '只传最小环境');
  assert.notEqual(exec.options.env, process.env);
  assert.deepEqual(exec.options.stdio, ['ignore', 'pipe', 'pipe']);

  clock.advance(42);
  exec.child.stdout.emit('data', Buffer.from('hello'));
  exec.child.stderr.emit('data', Buffer.from('warn'));
  exec.child.emit('close', 0, null);

  const result = await pending;
  assert.deepEqual(result, {
    ok: true,
    exitCode: 0,
    signal: null,
    stdout: 'hello',
    stderr: 'warn',
    truncated: false,
    timedOut: false,
    durationMs: 42,
    sandbox: 'bwrap',
  });
});

test('B03 沙箱: 显式 cwd 进入 --chdir；相对/不存在/非目录//tmp cwd → invalid-input 且不 spawn', async (t) => {
  const { spawn, security, root } = await openSecurity(t);

  const hostCwd = process.cwd(); // 不能在 /tmp 下（沙箱 tmpfs 遮蔽，runShell 会拒绝）
  const { pending, exec } = await startRun(security, spawn, { command: 'df', cwd: hostCwd });
  assert.deepEqual(exec.args, expectedBwrapArgs(['df'], hostCwd));
  exec.child.emit('close', 0, null);
  await pending;

  const before = spawn.execs().length;
  const filePath = path.join(root, 'not-a-dir');
  await writeFile(filePath, 'x');
  for (const cwd of ['relative/path', '/definitely/not/here-b03', filePath, '/tmp', '/tmp/sub']) {
    await rejectsWithSecurityError(security.runShell({ command: 'df', cwd }), 'invalid-input');
  }
  assert.equal(spawn.execs().length, before, '非法 cwd 不产生进程');
});

test('B03 沙箱: bwrap 缺失/自检失败 → unavailable，白名单命令也拒绝且不执行', async (t) => {
  for (const spawnOptions of [
    { selfCheckError: Object.assign(new Error('spawn bwrap ENOENT'), { code: 'ENOENT' }) },
    { selfCheckCode: 1 },
  ]) {
    const { spawn, security } = await openSecurity(t, spawnOptions);
    assert.equal(security.getSandboxStatus(), 'unavailable');
    assert.equal(spawn.selfChecks().length, 1);

    await rejectsWithSecurityError(security.runShell({ command: 'df' }), 'sandbox-unavailable');
    assert.equal(spawn.execs().length, 0, '绝不无沙箱降级执行');
  }
});

test('B03 沙箱: 沙箱不可用时未命中白名单仍先报 not-whitelisted（白名单先于沙箱）', async (t) => {
  const { security } = await openSecurity(t, {
    selfCheckError: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
  });
  await rejectsWithSecurityError(security.runShell({ command: 'rm -rf /' }), 'not-whitelisted');
});

test('B03 shell 结果: 非零退出 ok:false；spawn error → SecurityError(spawn)', async (t) => {
  const { spawn, security } = await openSecurity(t);
  const { pending, exec } = await startRun(security, spawn, { command: 'df' });
  exec.child.stdout.emit('data', 'partial');
  exec.child.emit('close', 2, null);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.exitCode, 2);
  assert.equal(result.signal, null);
  assert.equal(result.stdout, 'partial');

  const failing = await openSecurity(t, { execError: new Error('boom') });
  await rejectsWithSecurityError(failing.security.runShell({ command: 'df' }), 'spawn');
});

test('B03 shell 超时: clamp 后杀进程组，结果 timedOut 且 ok:false', async (t) => {
  const { clock, spawn, security } = await openSecurity(t);
  const { pending, exec } = await startRun(security, spawn, {
    command: 'sleep 30',
    timeoutMs: 5_000,
  });
  assert.deepEqual(clock.delays(), [5_000], '未到时的超时定时器为请求值');

  const originalKill = process.kill;
  const killCalls = [];
  process.kill = (pid, signal) => {
    killCalls.push([pid, signal]);
    // 模拟真实 SIGKILL 后的 close；同时抛 ESRCH 覆盖实现可能的分支。
    queueMicrotask(() => exec.child.emit('close', null, signal));
    throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
  };
  t.after(() => {
    process.kill = originalKill;
  });

  clock.advance(5_000);
  clock.fireAll();
  const result = await pending;

  assert.equal(result.timedOut, true);
  assert.equal(result.ok, false);
  assert.equal(result.exitCode, null);
  assert.equal(result.signal, 'SIGKILL');
  assert.equal(result.durationMs, 5_000);
  assert.deepEqual(killCalls, [[-exec.child.pid, 'SIGKILL']], '杀整个进程组');
});

test('B03 shell 超时: timeoutMs clamp [1s, 60s]', async (t) => {
  const { clock, spawn, security } = await openSecurity(t);

  const low = await startRun(security, spawn, { command: 'sleep', timeoutMs: 10 });
  assert.deepEqual(clock.delays(), [1_000]);
  clock.fireAll();
  low.exec.child.emit('close', null, 'SIGKILL');
  await low.pending;

  const high = await startRun(security, spawn, { command: 'sleep', timeoutMs: 120_000 });
  assert.deepEqual(clock.delays(), [60_000]);
  clock.fireAll();
  high.exec.child.emit('close', null, 'SIGKILL');
  await high.pending;
});

test('B03 shell 输出截断: stdout/stderr 各截断且继续读到进程结束，truncated:true', async (t) => {
  const { spawn, security } = await openSecurity(t);
  const { pending, exec } = await startRun(security, spawn, {
    command: 'cat',
    maxOutputBytes: 1_024,
  });

  exec.child.stdout.emit('data', Buffer.alloc(600, 'a'));
  exec.child.stdout.emit('data', Buffer.alloc(600, 'b'));
  exec.child.stderr.emit('data', Buffer.alloc(1_500, 'c'));
  // 截断后仍应继续消费，不提前 resolve。
  exec.child.stdout.emit('data', Buffer.alloc(10, 'z'));
  exec.child.emit('close', 0, null);

  const result = await pending;
  assert.equal(result.truncated, true);
  assert.equal(Buffer.byteLength(result.stdout), 1_024);
  assert.equal(result.stdout, `${'a'.repeat(600)}${'b'.repeat(424)}`);
  assert.equal(Buffer.byteLength(result.stderr), 1_024);
  assert.equal(result.ok, true, '截断不算失败');
});

test('B03 shell 输出截断: 默认 64KB，maxOutputBytes clamp [1KB, 1MB]', async (t) => {
  const { spawn, security } = await openSecurity(t);

  const defaultRun = await startRun(security, spawn, { command: 'cat' });
  defaultRun.exec.child.stdout.emit('data', Buffer.alloc(70 * 1024, 'x'));
  defaultRun.exec.child.emit('close', 0, null);
  const defaultResult = await defaultRun.pending;
  assert.equal(defaultResult.truncated, true);
  assert.equal(Buffer.byteLength(defaultResult.stdout), 64 * 1024);

  const clampedRun = await startRun(security, spawn, {
    command: 'cat',
    maxOutputBytes: 10,
  });
  clampedRun.exec.child.stdout.emit('data', Buffer.alloc(2_000, 'y'));
  clampedRun.exec.child.emit('close', 0, null);
  const clampedResult = await clampedRun.pending;
  assert.equal(Buffer.byteLength(clampedResult.stdout), 1_024);
});

test('B03 shell 请求校验: 非法参数 invalid-input，且不 spawn', async (t) => {
  const { spawn, security } = await openSecurity(t);
  const before = spawn.execs().length;
  const cases = [
    null,
    {},
    { command: 42 },
    { command: '' },
    { command: 'df', timeoutMs: '5000' },
    { command: 'df', timeoutMs: Number.NaN },
    { command: 'df', maxOutputBytes: '1024' },
    { command: 'df', maxOutputBytes: Number.POSITIVE_INFINITY },
    { command: 'df', cwd: 42 },
  ];

  for (const request of cases) {
    await rejectsWithSecurityError(security.runShell(request), 'invalid-input');
  }
  assert.equal(spawn.execs().length, before, '非法请求不产生进程');
});

test('B03 sandbox 状态: 自检超时 → unavailable', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const { logger } = makeLogger();
  const spawn = createSpawnMock({ selfCheckHang: true });
  const security = createSecurity({ root, clock, logger, spawnImpl: spawn });
  t.after(() => security.close());

  const opening = security.open();
  await waitFor(() => clock.delays().length > 0, '自检超时定时器');
  assert.deepEqual(clock.delays(), [5_000], '自检有超时保护');
  clock.fireAll();
  await opening;

  assert.equal(security.getSandboxStatus(), 'unavailable');
});


test('B03 sandbox 自检: 只发 exit 的子进程也能判定可用', async (t) => {
  const { spawn, security } = await openSecurity(t, { selfCheckEvent: 'exit' });
  assert.equal(security.getSandboxStatus(), 'bwrap');
  assert.equal(spawn.selfChecks().length, 1);
});
