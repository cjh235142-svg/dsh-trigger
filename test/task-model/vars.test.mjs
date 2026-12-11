import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createTaskStorage,
  expandTriggerEventName,
  isTriggerEventName,
  resolveWriteTarget,
  validateTriggerEventName,
  validateWriteTarget,
} from '../../src/task-model/index.js';
import { StoreError } from '../../src/core/errors.js';
import { makeConfigStore, makeLogger, makeStateStore } from './helpers.mjs';

const RESERVED = ['executedToday', 'executedTotal', 'lastActionTime'];

/**
 * @param {unknown} error
 * @param {string} code
 */
function isStoreError(error, code) {
  assert.ok(error instanceof StoreError, `应为 StoreError，实际 ${error?.constructor?.name}`);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, code);
  return true;
}

/**
 * 打开 global + s1 + s2，并预置跨作用域变量：
 *   global/shared='g', global/globalOnly=1
 *   s1/shared='s', s1/s1Only=true
 *
 * @param {import('node:test').TestContext} t
 */
async function makeStorage(t) {
  const log = makeLogger();
  const storage = createTaskStorage({
    configStore: makeConfigStore(),
    stateStore: makeStateStore(),
    logger: log.logger,
  });
  t.after(() => storage.close());
  await storage.openScope(null);
  await storage.openScope('s1');
  await storage.openScope('s2');

  storage.setVar(null, null, 'shared', 'g');
  storage.setVar(null, null, 'globalOnly', 1);
  storage.setVar('s1', 'task-1', 'shared', 's');
  storage.setVar('s1', 'task-1', 's1Only', true);
  return { storage, log };
}

test('B09 vars: 读解析 —— session 命中遮蔽 global，未命中回落 global', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVar('s1', 'task-1', 'shared'), 's');
  assert.equal(storage.getVar('s2', 'task-2', 'shared'), 'g');
  assert.equal(storage.getVar('s1', 'task-1', 'globalOnly'), 1);
  assert.equal(storage.getVar(null, null, 'shared'), 'g');
  assert.equal(storage.getVar('s1', 'task-1', 'missing'), undefined);
});

test('B09 vars: 带前缀读 —— global/ 与 <sid>/', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVar(null, null, 'global/shared'), 'g');
  assert.equal(storage.getVar('s1', 'task-1', 'global/shared'), 'g');
  assert.equal(storage.getVar(null, null, 's1/shared'), 's');
  assert.equal(storage.getVar('s2', 'task-2', 's1/shared'), 's');
  assert.equal(storage.getVar('s1', 'task-1', 's2/missing'), undefined);
  assert.equal(storage.getVar(null, null, 'sys/whatever'), undefined, 'sys 不由 B09 求值');
});

test('B09 vars: getVarFullNameRd 返回实际命中名，未命中 null', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVarFullNameRd('s1', 'task-1', 'shared'), 's1/shared');
  assert.equal(storage.getVarFullNameRd(null, null, 'shared'), 'global/shared');
  assert.equal(storage.getVarFullNameRd('s2', 'task-2', 'globalOnly'), 'global/globalOnly');
  assert.equal(storage.getVarFullNameRd(null, null, 'global/globalOnly'), 'global/globalOnly');
  assert.equal(storage.getVarFullNameRd(null, null, 's1/s1Only'), 's1/s1Only');
  assert.equal(storage.getVarFullNameRd(null, null, 'missing'), null);
  assert.equal(storage.getVarFullNameRd(null, null, 'sys/x'), null);
  assert.equal(storage.getVarFullNameRd(null, null, 's9/x'), null);
});

test('B09 vars: 读接口非法名字 → invalid-input', async (t) => {
  const { storage } = await makeStorage(t);
  for (const name of ['', 'a:b', 'bad!/x', '/x', 'x/', 42, null]) {
    assert.throws(() => storage.getVar(null, null, name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => storage.getVarFullNameRd(null, null, name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  for (const sessionId of ['', 42]) {
    assert.throws(() => storage.getVar(sessionId, null, 'x'), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 vars: 写目标权限矩阵 —— 全局任务裸名/global/<sid> 通过', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVarFullNameWr(null, null, 'x'), 'global/x');
  assert.equal(storage.getVarFullNameWr(null, null, 'global/x'), 'global/x');
  assert.equal(storage.getVarFullNameWr(null, null, 's1/x'), 's1/x');
});

test('B09 vars: 写目标权限矩阵 —— 会话任务只能写自己会话', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVarFullNameWr('s1', 'task-1', 'x'), 's1/x');
  assert.equal(storage.getVarFullNameWr('s1', 'task-1', 's1/x'), 's1/x');

  for (const name of ['global/x', 's2/x', 'sys/x']) {
    assert.throws(() => storage.getVarFullNameWr('s1', 'task-1', name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  assert.throws(() => storage.getVarFullNameWr(null, null, 'sys/x'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
});

test('B09 vars: getVarFullNameWr 是纯解析，不写变量', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVarFullNameWr('s1', 'task-1', 'probe'), 's1/probe');
  assert.equal(storage.getVar('s1', 'task-1', 'probe'), undefined);
  assert.equal(storage.getVarFullNameWr(null, null, 'not-opened/x'), 'not-opened/x');
});

test('B09 vars: setVar 写入/读取；写 null 删除', async (t) => {
  const { storage } = await makeStorage(t);
  storage.setVar(null, null, 'x', 5);
  assert.equal(storage.getVar(null, null, 'x'), 5);
  assert.equal(storage.getVar('s1', 'task-1', 'x'), 5);
  storage.setVar(null, null, 'x', null);
  assert.equal(storage.getVar(null, null, 'x'), undefined);
  assert.equal(storage.getVarFullNameRd(null, null, 'x'), null);

  storage.setVar('s1', 'task-1', 'y', 'session-value');
  assert.equal(storage.getVar('s1', null, 'y'), 'session-value');
  assert.equal(storage.getVar(null, null, 'y'), undefined);
  storage.setVar('s1', 'task-1', 'y', null);
  assert.equal(storage.getVar('s1', null, 'y'), undefined);
});

test('B09 vars: 全局任务可通过 <sid>/ 写会话变量', async (t) => {
  const { storage } = await makeStorage(t);
  storage.setVar(null, null, 's1/remote', 7);
  assert.equal(storage.getVar('s1', null, 'remote'), 7);
  assert.equal(storage.getVar(null, null, 's1/remote'), 7);
});

test('B09 vars: 值只允许标量（null 表示删除）', async (t) => {
  const { storage } = await makeStorage(t);
  for (const value of [{}, [], undefined, NaN, Infinity, -Infinity, () => {}]) {
    assert.throws(
      () => storage.setVar(null, null, 'bad_value', value),
      (error) => isStoreError(error, 'invalid-input'),
    );
  }
  assert.equal(storage.getVar(null, null, 'bad_value'), undefined);
  for (const value of [true, false, 0, -1, 1.5, '', 'text']) {
    storage.setVar(null, null, 'scalar', value);
    assert.equal(storage.getVar(null, null, 'scalar'), value);
  }
  storage.setVar(null, null, 'scalar', null);
  assert.equal(storage.getVar(null, null, 'scalar'), undefined, 'null 表示删除');
});

test('B09 vars: 写入未加载的会话作用域 → invalid-input', async (t) => {
  const { storage } = await makeStorage(t);
  assert.throws(
    () => storage.setVar(null, null, 'not-opened/x', 1),
    (error) => isStoreError(error, 'invalid-input'),
  );
});

test('B09 vars: 保留名静态拒绝（裸名命中 TASK_STATE_VAR_NAMES）', async (t) => {
  const { storage } = await makeStorage(t);
  for (const name of RESERVED) {
    assert.throws(() => storage.getVarFullNameWr('s1', 'task-1', name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => storage.setVar('s1', 'task-1', name, 1), (error) =>
      isStoreError(error, 'invalid-input'),
    );
    assert.throws(() => storage.setVar(null, null, name, 1), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 vars: 带前缀的保留名是普通变量，允许写', async (t) => {
  const { storage } = await makeStorage(t);
  storage.setVar(null, null, 's1/executedToday', 3);
  assert.equal(storage.getVar('s1', null, 'executedToday'), 3);
  storage.setVar(null, null, 'global/executedToday', 4);
  assert.equal(storage.getVar(null, null, 'global/executedToday'), 4);
  assert.equal(storage.getVarFullNameWr(null, null, 'global/executedToday'), 'global/executedToday');
});

test('B09 vars: getVarIterator 读视图（global 在前、session 遮蔽、完整名、排序、冻结）', async (t) => {
  const { storage } = await makeStorage(t);

  const merged = storage.getVarIterator('s1');
  assert.deepEqual(merged, [
    { name: 'global/globalOnly', value: 1 },
    { name: 's1/s1Only', value: true },
    { name: 's1/shared', value: 's' },
  ]);
  assert.equal(Object.isFrozen(merged), true);
  for (const entry of merged) {
    assert.equal(Object.isFrozen(entry), true);
  }

  assert.deepEqual(storage.getVarIterator(null), [
    { name: 'global/globalOnly', value: 1 },
    { name: 'global/shared', value: 'g' },
  ]);
  assert.deepEqual(storage.getVarIterator('s2'), [
    { name: 'global/globalOnly', value: 1 },
    { name: 'global/shared', value: 'g' },
  ]);
});

test('B09 vars: getVarIterator 名字按字典序排序', async (t) => {
  const { storage } = await makeStorage(t);
  storage.setVar(null, null, 'zeta', 1);
  storage.setVar(null, null, 'alpha', 2);
  storage.setVar('s1', 'task-1', 'beta', 3);
  const names = storage.getVarIterator('s1').map((entry) => entry.name);
  assert.deepEqual(names, ['global/alpha', 'global/globalOnly', 'global/zeta', 's1/beta', 's1/s1Only', 's1/shared']);
});

test('B09 vars: updateVars 批量写不同 scope、null 删除', async (t) => {
  const { storage, log } = await makeStorage(t);
  const applied = storage.updateVars(
    new Map([
      ['global/u1', 1],
      ['s1/u2', 'two'],
      ['global/globalOnly', null],
      ['s1/shared', null],
    ]),
  );

  assert.deepEqual(applied, ['global/u1', 's1/u2', 'global/globalOnly', 's1/shared']);
  assert.equal(storage.getVar(null, null, 'u1'), 1);
  assert.equal(storage.getVar('s1', null, 'u2'), 'two');
  assert.equal(storage.getVar(null, null, 'globalOnly'), undefined);
  assert.equal(storage.getVar('s1', null, 'shared'), 'g', 'session 变量删除后回落到 global');
  assert.equal(log.errors().length, 0);
});

test('B09 vars: updateVars 非法项只 logger.error 跳过，不抛、不影响其他项', async (t) => {
  const { storage, log } = await makeStorage(t);
  const changes = new Map([
    ['global/u1', 1],
    ['s1/u2', 'two'],
    ['sys/x', 1],
    ['bareName', 'x'],
    ['not-opened/x', 1],
    ['global/bad', {}],
    ['bad!/x', 1],
    ['s1/u3', undefined],
  ]);

  let applied = [];
  assert.doesNotThrow(() => {
    applied = storage.updateVars(changes);
  });
  assert.deepEqual(applied, ['global/u1', 's1/u2'], '只返回实际应用的名字（顺序同输入）');
  assert.equal(storage.getVar(null, null, 'u1'), 1);
  assert.equal(storage.getVar('s1', null, 'u2'), 'two');
  assert.equal(storage.getVar(null, null, 'u3'), undefined);
  assert.equal(storage.getVar(null, null, 'bareName'), undefined);
  assert.equal(log.errors().length, 6, 'sys/裸名/未加载/坏值/坏名/undefined 各记一条');
});

test('B09 vars: updateVars 参数不是 Map → invalid-input', async (t) => {
  const { storage } = await makeStorage(t);
  for (const input of [[], null, undefined, {}, 'x']) {
    assert.throws(() => storage.updateVars(input), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 vars: getVarEventFullName —— global/x → global/var:x', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getVarEventFullName('global/x'), 'global/var:x');
  assert.equal(storage.getVarEventFullName('s1/x.y'), 's1/var:x.y');
  for (const name of ['x', 'sys/x', '', 42, 'bad!/x']) {
    assert.throws(() => storage.getVarEventFullName(name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 vars: validateTriggerEventName 接受裸名/裸 var:/完整名，拒绝非法形式', () => {
  const valid = [
    'x',
    'weather.rain',
    '_a.b',
    'var:mood',
    'var:a.b',
    'global/x',
    'sys/heartbeat',
    's1/x',
    'global/var:mood',
    's1/var:count',
    // 事件名允许 `-`（变量名仍不允许）
    'deploy-done',
    'global/deploy-done',
    's1/deploy-done',
    'deploy-done.v2',
  ];
  for (const name of valid) {
    assert.equal(isTriggerEventName(name), true, `${name} 应合法`);
    assert.equal(validateTriggerEventName(name), undefined);
  }

  const invalid = [
    '',
    '1abc',
    'bad!',
    'a:b',
    'var:',
    'var:1bad',
    'var:a..b',
    'sys/var:x',
    'global/var:',
    'global/a:b',
    '/x',
    'x/',
    'global/a..b',
    'global/-a',
    'a--b..c',
    42,
    null,
  ];
  for (const name of invalid) {
    assert.equal(isTriggerEventName(name), false, `${String(name)} 应非法`);
    assert.throws(
      () => validateTriggerEventName(name),
      (error) => isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 vars: expandTriggerEventName —— 裸名按 scope 展开，已带前缀原样', () => {
  assert.equal(expandTriggerEventName(null, 'x'), 'global/x');
  assert.equal(expandTriggerEventName(null, 'weather.rain'), 'global/weather.rain');
  assert.equal(expandTriggerEventName('sess-1', 'x'), 'sess-1/x');
  assert.equal(expandTriggerEventName('sess-1', 'weather.rain'), 'sess-1/weather.rain');
  assert.equal(expandTriggerEventName(null, 'var:mood'), 'global/var:mood');
  assert.equal(expandTriggerEventName('sess-1', 'var:mood'), 'sess-1/var:mood');

  // 已带 `/`：调用方传完整名，原样返回（不按任务 scope 重写）。
  assert.equal(expandTriggerEventName('sess-1', 'global/x'), 'global/x');
  assert.equal(expandTriggerEventName(null, 'sys/heartbeat'), 'sys/heartbeat');
  assert.equal(expandTriggerEventName('sess-1', 'sess-2/x'), 'sess-2/x');
  assert.equal(expandTriggerEventName('sess-1', 'global/var:x'), 'global/var:x');

  for (const name of ['', '1abc', 'bad!', 'a:b', 'var:', 'var:1bad', 42, null]) {
    assert.throws(
      () => expandTriggerEventName('sess-1', name),
      (error) => isStoreError(error, 'invalid-input'),
    );
  }
  assert.throws(
    () => expandTriggerEventName('', 'x'),
    (error) => isStoreError(error, 'invalid-input'),
  );
});

test('B09 vars: resolveWriteTarget / validateWriteTarget 是纯函数（B16 创建期复用）', () => {
  assert.equal(resolveWriteTarget(null, 'x'), 'global/x');
  assert.equal(resolveWriteTarget('s1', 'x'), 's1/x');
  assert.equal(resolveWriteTarget(null, 's2/x'), 's2/x');
  assert.equal(validateWriteTarget('s1', 'x'), undefined);
  assert.throws(() => validateWriteTarget('s1', 'global/x'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
  assert.throws(() => validateWriteTarget(null, 'sys/x'), (error) =>
    isStoreError(error, 'invalid-input'),
  );
});

test('B09 vars: updateVars 非字符串 key / 未加载作用域只 log 跳过', async (t) => {
  const { storage, log } = await makeStorage(t);

  const applied = storage.updateVars(
    new Map([
      [42, 'x'],
      ['s9/x', 1],
      ['sys/x', 2],
      ['global/shared', 'changed'],
      ['s1/shared', 'changed-s'],
    ]),
  );

  assert.deepEqual(applied, ['global/shared', 's1/shared']);
  assert.equal(storage.getVar(null, null, 'shared'), 'changed');
  assert.equal(storage.getVar('s1', 'task-1', 'shared'), 'changed-s');
  assert.equal(storage.getVar(null, null, 'x'), undefined, '非法 key 不落任何作用域');
  assert.ok(log.errors().length >= 3, '非法项都应有 log');
});
