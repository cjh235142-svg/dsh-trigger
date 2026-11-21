import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  configFile,
  dayFileName,
  decodeSessionId,
  encodeSessionId,
  epochDay,
  eventPoolsFile,
  isValidDateString,
  localDateString,
  parseDayFileName,
  poolsDir,
  promptPoolsFile,
  runsDir,
  scopeDir,
  securityFile,
  stateDir,
} from '../../src/core/paths.js';

const ROOT = '/tmp/dsh-trigger-test';

test('paths: scopeDir 区分 global 与 sessions', () => {
  assert.equal(scopeDir(ROOT, null), path.join(ROOT, 'global'));

  const sessionDir = scopeDir(ROOT, 'session-1');
  assert.equal(sessionDir, path.join(ROOT, 'sessions', encodeSessionId('session-1')));
  assert.notEqual(scopeDir(ROOT, 'A'), scopeDir(ROOT, 'a'), 'sessionId 区分大小写');
});

test('paths: 特殊 sessionId 不会逃出 sessions 目录', () => {
  const sessionsRoot = path.resolve(ROOT, 'sessions');
  for (const sessionId of ['../x', '../../etc/passwd', '中文 会话', 'a/b', '..', '.']) {
    const dir = path.resolve(scopeDir(ROOT, sessionId));
    assert.equal(path.dirname(dir), sessionsRoot, `${sessionId} 应落在 sessions 下一层`);
    assert.equal(decodeSessionId(path.basename(dir)), sessionId);
  }
});

test('paths: configFile/stateDir/runsDir 挂在 scope 目录下', () => {
  const scope = scopeDir(ROOT, 's1');
  assert.equal(configFile(ROOT, 's1'), path.join(scope, 'tasks.json'));
  assert.equal(stateDir(ROOT, 's1'), path.join(scope, 'state'));
  assert.equal(runsDir(ROOT, 's1'), path.join(scope, 'runs'));

  assert.equal(configFile(ROOT, null), path.join(ROOT, 'global', 'tasks.json'));
  assert.equal(stateDir(ROOT, null), path.join(ROOT, 'global', 'state'));
  assert.equal(runsDir(ROOT, null), path.join(ROOT, 'global', 'runs'));
});

test('paths: 非法 root/sessionId 抛 TypeError', () => {
  assert.throws(() => scopeDir('', null), TypeError);
  assert.throws(() => scopeDir(null, null), TypeError);
  assert.throws(() => scopeDir(ROOT, ''), TypeError);
  assert.throws(() => scopeDir(ROOT, 42), TypeError);
  assert.throws(() => scopeDir(ROOT, undefined), TypeError);
});

test('paths: dayFileName / parseDayFileName 往返与严格校验', () => {
  assert.equal(dayFileName('2026-11-21'), '2026-11-21.jsonl');
  assert.equal(parseDayFileName('2026-11-21.jsonl'), '2026-11-21');
  assert.equal(parseDayFileName('2024-02-29.jsonl'), '2024-02-29', '闰年合法');

  for (const bad of [
    '2024-02-30.jsonl',
    '2026-13-01.jsonl',
    '2026-00-01.jsonl',
    '2026-11-32.jsonl',
    '2026-1-1.jsonl',
    '2026-11-21.log',
    'abc.jsonl',
    '2026-11-21.jsonl.bak',
    '',
  ]) {
    assert.equal(parseDayFileName(bad), null, `${bad} 应非法`);
  }
  assert.equal(parseDayFileName(null), null);
  assert.equal(parseDayFileName(123), null);

  assert.throws(() => dayFileName('2026-02-30'), TypeError);
  assert.throws(() => dayFileName('x'), TypeError);
});

test('paths: isValidDateString 只接受真实日历日期', () => {
  assert.equal(isValidDateString('2026-11-21'), true);
  assert.equal(isValidDateString('2024-02-29'), true);
  assert.equal(isValidDateString('2023-02-29'), false);
  assert.equal(isValidDateString('0999-01-01'), false);
  assert.equal(isValidDateString('2026-11-21T00:00:00Z'), false);
  assert.equal(isValidDateString(20261121), false);
});

test('paths: localDateString 使用本地时区且补零', () => {
  const ms = Date.UTC(2026, 10, 21, 15, 30, 0); // 本地日期可能跨日，按本地 getter 算期望
  const date = new Date(ms);
  const expected = [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');

  assert.equal(localDateString(ms), expected);
  assert.match(localDateString(ms), /^\d{4}-\d{2}-\d{2}$/);

  const start = new Date(2026, 0, 1, 0, 0, 0).getTime();
  assert.equal(localDateString(start), '2026-01-01');

  assert.throws(() => localDateString(Number.NaN), TypeError);
  assert.throws(() => localDateString('2026-01-01'), TypeError);
});

test('paths: epochDay 按天递增且与保留窗口比较一致', () => {
  const d1 = epochDay('2026-11-20');
  const d2 = epochDay('2026-11-21');
  const d3 = epochDay('2026-11-22');
  assert.equal(d2 - d1, 1);
  assert.equal(d3 - d2, 1);
  assert.equal(epochDay('2024-02-29') + 1, epochDay('2024-03-01'));
  assert.equal(epochDay('2025-12-31') + 1, epochDay('2026-01-01'));
  assert.throws(() => epochDay('2026-02-30'), TypeError);
});

test('paths: sessionId 编解码往返（含 unicode 与特殊字符）', () => {
  for (const sessionId of ['s1', 'A-1_b', '中文会话', '../x', 'a b/c', '🙂']) {
    const encoded = encodeSessionId(sessionId);
    assert.match(encoded, /^[A-Za-z0-9_-]+$/, '编码结果只含 URL-safe 字符');
    assert.equal(decodeSessionId(encoded), sessionId);
  }

  assert.throws(() => encodeSessionId(''), TypeError);
  assert.throws(() => encodeSessionId(null), TypeError);
});

test('paths: decodeSessionId 拒绝非规范编码', () => {
  assert.equal(decodeSessionId(''), null);
  assert.equal(decodeSessionId('='), null, '填充不是规范编码');
  assert.equal(decodeSessionId('a'), null, '长度不足');
  assert.equal(decodeSessionId('s1=='), null, '带填充');
  // 非法 UTF-8 字节序列重新编码后不一致
  assert.equal(decodeSessionId(Buffer.from([0xff]).toString('base64url')), null);
  assert.equal(decodeSessionId(123), null);
  assert.equal(decodeSessionId(null), null);
});

test('paths: 全局池文件路径', () => {
  assert.equal(poolsDir(ROOT), path.join(ROOT, 'pools'));
  assert.equal(promptPoolsFile(ROOT), path.join(ROOT, 'pools', 'prompts.json'));
  assert.equal(eventPoolsFile(ROOT), path.join(ROOT, 'pools', 'events.json'));
  assert.throws(() => poolsDir(''), TypeError);
});

test('paths: 安全策略文件路径', () => {
  assert.equal(securityFile(ROOT), path.join(ROOT, 'security.json'));
  assert.throws(() => securityFile(''), TypeError);
});
