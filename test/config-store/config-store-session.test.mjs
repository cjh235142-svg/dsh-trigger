import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createConfigStore } from '../../src/config-store/index.js';
import { StoreError } from '../../src/core/errors.js';
import {
  configFile,
  decodeSessionId,
  encodeSessionId,
  runsDir,
  scopeDir,
  stateDir,
} from '../../src/core/paths.js';
import {
  exists,
  makeClock,
  makeLogger,
  makeRoot,
  readConfig,
  readConfigText,
} from './helpers.mjs';
import { posixOnly } from '../helpers/platform.mjs';

function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

test('B04 session: 特殊 sessionId 不逃出 sessions/，listSessionIds 可解码还原', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  t.after(() => store.close());

  const ids = [
    '../x',
    '../../etc/passwd',
    '中文 会话',
    'a b/c',
    '..',
    '.',
    '🙂',
    'A-1_b',
    'x'.repeat(150),
    '长'.repeat(60),
  ];
  const sessionsRoot = path.resolve(root, 'sessions');

  for (const sessionId of ids) {
    const scope = await store.openScope(sessionId);
    assert.equal(scope.sessionId, sessionId);
    await scope.insertTask({ taskId: `task-${encodeSessionId(sessionId)}` });

    const dir = path.resolve(scopeDir(root, sessionId));
    assert.equal(path.dirname(dir), sessionsRoot, `${sessionId} 应落在 sessions 下一层`);
    assert.equal(decodeSessionId(path.basename(dir)), sessionId);
  }

  const listed = await store.listSessionIds();
  assert.deepEqual([...listed].sort(), [...ids].sort());
  assert.equal(new Set(listed).size, ids.length, '不应有重复');
  for (const sessionId of ids) {
    const file = await readConfig(root, sessionId);
    assert.deepEqual(
      file.tasks.map((task) => task.taskId),
      [`task-${encodeSessionId(sessionId)}`],
    );
  }
});

test('B04 session: listSessionIds 跳过坏目录名和普通文件并 warn', async (t) => {
  const root = await makeRoot(t);
  const sessionsRoot = path.join(root, 'sessions');
  await mkdir(sessionsRoot, { recursive: true, mode: 0o700 });
  await mkdir(path.join(sessionsRoot, '!!!'), { recursive: true });
  await mkdir(path.join(sessionsRoot, 'a'), { recursive: true });
  await mkdir(path.join(sessionsRoot, '不是base64'), { recursive: true });
  await writeFile(path.join(sessionsRoot, encodeSessionId('file-not-dir')), 'x');

  const { logger, warnings } = makeLogger();
  const store = createConfigStore({ root, clock: makeClock(), logger });
  t.after(() => store.close());

  assert.deepEqual(await store.listSessionIds(), []);
  assert.equal(warnings().length >= 2, true, '每个坏目录名都应 warn');
  assert.equal(
    warnings().some((entry) => String(entry.args.join(' ')).includes('!!!')),
    true,
  );
});

test('B04 session: 没有 sessions/ 目录时 listSessionIds 返回空数组', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());

  assert.equal(await exists(path.join(root, 'sessions')), false);
  assert.deepEqual(await store.listSessionIds(), []);
});

test('B04 session: deleteSession 删除整个目录（config/state/runs）、忽略不存在', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const store = createConfigStore({ root, clock });
  t.after(() => store.close());

  const target = 'session-delete-me';
  const keep = 'session-keep-me';
  await (await store.openScope(target)).insertTask({ taskId: 't1' });
  await (await store.openScope(keep)).insertTask({ taskId: 't2' });
  await (await store.openScope(null)).insertTask({ taskId: 'tg' });

  // 预置 state/ 与 runs/ 按天文件，验证会话删除 = 删目录。
  const stateFile = path.join(stateDir(root, target), '2026-11-21.jsonl');
  const runsFile = path.join(runsDir(root, target), '2026-11-21.jsonl');
  await mkdir(path.dirname(stateFile), { recursive: true });
  await mkdir(path.dirname(runsFile), { recursive: true });
  await writeFile(stateFile, '{"v":1}\n');
  await writeFile(runsFile, '{"v":1}\n');

  await store.deleteSession(target);
  assert.equal(await exists(scopeDir(root, target)), false, '整个会话目录消失');
  assert.equal(await exists(stateDir(root, target)), false);
  assert.equal(await exists(runsDir(root, target)), false);
  assert.equal(await exists(configFile(root, keep)), true, '其他会话不受影响');
  assert.equal(await exists(configFile(root, null)), true, 'global 不受影响');
  assert.deepEqual(await store.listSessionIds(), [keep]);
  assert.deepEqual(
    (await readConfig(root, keep)).tasks.map((task) => task.taskId),
    ['t2'],
  );

  await store.deleteSession('does-not-exist');
  await store.deleteSession('another-missing');
  assert.deepEqual(await store.listSessionIds(), [keep]);

  await assert.rejects(store.deleteSession(null), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  await assert.rejects(store.deleteSession(''), (error) => isStoreError(error, 'invalid-input'));
  await assert.rejects(store.deleteSession(42), (error) => isStoreError(error, 'invalid-input'));

  // 删除后重新打开是空作用域（旧实例不参与缓存复用）。
  const reopened = await store.openScope(target);
  assert.equal(reopened.size, 0);
  assert.equal(await exists(configFile(root, target)), false);
});

test('B04 session: 特殊 sessionId 的删除只动自己的目录', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());

  const target = '../evil';
  const sibling = '../evil2';
  await (await store.openScope(target)).insertTask({ taskId: 'x' });
  await (await store.openScope(sibling)).insertTask({ taskId: 'y' });

  await store.deleteSession(target);
  assert.equal(await exists(scopeDir(root, target)), false);
  assert.equal(await exists(scopeDir(root, sibling)), true);
  assert.equal(await readConfigText(root, sibling).then((text) => text.length > 0), true);
});

test('B04 session: deleteSession 删除失败 → storage-error（保留 cause），恢复后可删', async (t) => {
  if (posixOnly(t, 'chmod 在 Windows 上不产生不可读/不可写目录')) return;
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root 下目录只读不生效');
    return;
  }
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());

  const sessionId = 'session-locked';
  await (await store.openScope(sessionId)).insertTask({ taskId: 't1' });
  const sessionsRoot = path.dirname(scopeDir(root, sessionId));

  await chmod(sessionsRoot, 0o500);
  try {
    await assert.rejects(store.deleteSession(sessionId), (error) => {
      isStoreError(error, 'storage-error');
      assert.ok(error.cause);
      return true;
    });
  } finally {
    await chmod(sessionsRoot, 0o700);
  }

  await store.deleteSession(sessionId);
  assert.equal(await exists(scopeDir(root, sessionId)), false);
});

test('B04 session: deleteSession 等在途写完成后删除目录', async (t) => {
  const root = await makeRoot(t);
  const store = createConfigStore({ root, clock: makeClock() });
  t.after(() => store.close());
  const sessionId = 'inflight-delete';
  const scope = await store.openScope(sessionId);
  await scope.insertTask({ taskId: 't1' });

  const pending = scope.insertTask({ taskId: 't2' });
  await store.deleteSession(sessionId);
  await pending; // 在途写不能因删除而 reject

  assert.equal(await exists(scopeDir(root, sessionId)), false);
  assert.deepEqual(await store.listSessionIds(), []);
});
