import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createTaskStorage,
  isEventFullName,
  validateEventFullName,
} from '../../src/task-model/index.js';
import { StoreError } from '../../src/core/errors.js';
import { makeConfig, makeConfigStore, makeLogger, makeStateStore } from './helpers.mjs';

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

const SEEDS = new Map([
  [
    null,
    [
      makeConfig({ taskId: 'g-weather', triggerEvents: ['global/weather'] }),
      makeConfig({ taskId: 'g-exact', triggerEvents: ['global/weather.rain'] }),
      makeConfig({ taskId: 'g-other', triggerEvents: ['global/weatherX'] }),
      makeConfig({ taskId: 'g-hidden', triggerEvents: ['global/weather'], available: false }),
      makeConfig({ taskId: 'g-sys', triggerEvents: ['sys/heartbeat'] }),
      makeConfig({ taskId: 'g-s1', triggerEvents: ['s1/weather'] }),
    ],
  ],
  [
    's1',
    [
      makeConfig({ taskId: 's1-task', triggerEvents: ['s1/weather', 'sys/heartbeat'] }),
      makeConfig({ taskId: 's1-global', triggerEvents: ['global/weather'] }),
    ],
  ],
  ['s2', [makeConfig({ taskId: 's2-task', triggerEvents: ['sys/heartbeat'] })]],
]);

/**
 * @param {import('node:test').TestContext} t
 * @param {Map<string | null, object[]>} [seeds]
 */
async function makeStorage(t, seeds = SEEDS) {
  const log = makeLogger();
  const storage = createTaskStorage({
    configStore: makeConfigStore({ seeds }),
    stateStore: makeStateStore(),
    logger: log.logger,
  });
  t.after(() => storage.close());
  await storage.openScope(null);
  await storage.openScope('s1');
  await storage.openScope('s2');
  return { storage, log };
}

/**
 * @param {import('../../src/task-model/index.js').TaskStorage} storage
 * @param {string[]} names
 */
function ids(storage, names) {
  return storage.findTaskByEvent(names).map((task) => task.taskId);
}

test('B09 event: getEventFullName 裸名按任务作用域补全', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getEventFullName(null, 'weather.rain'), 'global/weather.rain');
  assert.equal(storage.getEventFullName('s1', 'weather'), 's1/weather');
});

test('B09 event: getEventFullName 已带合法前缀原样返回', async (t) => {
  const { storage } = await makeStorage(t);
  assert.equal(storage.getEventFullName(null, 'global/weather'), 'global/weather');
  assert.equal(storage.getEventFullName('s1', 's1/weather'), 's1/weather');
  assert.equal(storage.getEventFullName('s1', 'sys/heartbeat'), 'sys/heartbeat');
  assert.equal(storage.getEventFullName(null, 's2/weather'), 's2/weather');
});

test('B09 event: getEventFullName 非法名字/前缀 → invalid-input', async (t) => {
  const { storage } = await makeStorage(t);
  for (const name of ['', 'a:b', 'bad!/x', '/x', 'x/', 'global/a:b', '1abc']) {
    assert.throws(() => storage.getEventFullName(null, name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
  for (const sessionId of ['', 42]) {
    assert.throws(() => storage.getEventFullName(sessionId, 'x'), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 event: validateEventFullName / isEventFullName 导出', () => {
  for (const name of ['sys/a', 'global/weather.rain', 'session-abc/x']) {
    assert.equal(isEventFullName(name), true);
    assert.equal(validateEventFullName(name), undefined);
  }
  for (const name of ['a', 'global/', '/x', 'global/a:b', '', 42, null, 'global/a..b']) {
    assert.equal(isEventFullName(name), false);
    assert.throws(() => validateEventFullName(name), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 event: 跨 scope 显式监听也会命中（监听不受限）', async (t) => {
  const { storage } = await makeStorage(t);
  // s1 是会话任务，显式配置了 global/weather 监听；它应收到 global 事件。
  assert.deepEqual(ids(storage, ['global/weather']), ['g-weather', 's1-global']);
  assert.deepEqual(ids(storage, ['global/weather.rain']), [
    'g-exact',
    'g-weather',
    's1-global',
  ]);
  // 反向：全局任务显式监听 s1/weather。
  assert.deepEqual(ids(storage, ['s1/weather']), ['g-s1', 's1-task']);
});

const BARE_SEEDS = new Map([
  [
    null,
    [
      makeConfig({ taskId: 'g-bare', triggerEvents: ['x'] }),
      makeConfig({ taskId: 'g-var', triggerEvents: ['var:mood'] }),
      makeConfig({ taskId: 'g-cross', triggerEvents: ['s1/cross'] }),
    ],
  ],
  [
    's1',
    [
      makeConfig({ taskId: 's1-bare', triggerEvents: ['x'] }),
      makeConfig({ taskId: 's1-var', triggerEvents: ['var:mood'] }),
      makeConfig({ taskId: 's1-cross', triggerEvents: ['global/cross'] }),
    ],
  ],
]);

test('B09 event: 裸监听名按任务作用域展开后建索引（会话/全局/裸 var:）', async (t) => {
  const { storage } = await makeStorage(t, BARE_SEEDS);

  // 会话任务裸名 x → s1/x；不命中 global/x。
  assert.deepEqual(ids(storage, ['s1/x']), ['s1-bare']);
  assert.equal(ids(storage, ['s1/x']).includes('g-bare'), false);
  // 全局任务裸名 x → global/x；不命中会话事件。
  assert.deepEqual(ids(storage, ['global/x']), ['g-bare']);
  assert.equal(ids(storage, ['global/x']).includes('s1-bare'), false);

  // 裸 var:<name> → 任务作用域的变量变更事件。
  assert.deepEqual(ids(storage, ['s1/var:mood']), ['s1-var']);
  assert.deepEqual(ids(storage, ['global/var:mood']), ['g-var']);

  // 显式跨作用域前缀仍原样生效（global 任务监听 s1 事件、s1 任务监听 global 事件）。
  assert.deepEqual(ids(storage, ['s1/cross']), ['g-cross']);
  assert.deepEqual(ids(storage, ['global/cross']), ['s1-cross']);

  // 配置原样保存裸名（读取不回译、不补前缀）。
  assert.deepEqual(storage.getTask('s1', 's1-bare').config.triggerEvents, ['x']);
  assert.deepEqual(storage.getTask(null, 'g-bare').config.triggerEvents, ['x']);
  assert.deepEqual(storage.getTask('s1', 's1-var').config.triggerEvents, ['var:mood']);
});

test('B09 event: findTaskByEvent 路由 sys/ → global + 所有 session', async (t) => {
  const { storage } = await makeStorage(t);
  assert.deepEqual(ids(storage, ['sys/heartbeat']), ['g-sys', 's1-task', 's2-task']);
});

test('B09 event: findTaskByEvent <sid>/ 只命中该前缀的监听', async (t) => {
  const { storage } = await makeStorage(t);
  assert.deepEqual(ids(storage, ['s1/weather']), ['g-s1', 's1-task']);
  assert.deepEqual(ids(storage, ['s2/weather']), []);
  assert.deepEqual(ids(storage, ['s9/weather']), [], '未加载会话没有监听者');
});

test('B09 event: 事件前缀按点分层次匹配，不误配 weatherX/weathe', async (t) => {
  const { storage } = await makeStorage(t);
  // weather 只命中 weather 自身与 weather.*，不命中 weatherX。
  assert.deepEqual(ids(storage, ['global/weather.rain']), [
    'g-exact',
    'g-weather',
    's1-global',
  ]);
  assert.deepEqual(ids(storage, ['global/weatherX']), ['g-other']);
  assert.deepEqual(ids(storage, ['global/weathe']), []);
  assert.deepEqual(ids(storage, ['global/weather.rainbow']), ['g-weather', 's1-global']);
  // 监听更长的名字不命中更短的事件。
  assert.deepEqual(ids(storage, ['global/weather']), ['g-weather', 's1-global']);
});

test('B09 event: 结果去重、按 taskId 排序、过滤 available=false', async (t) => {
  const { storage } = await makeStorage(t);
  // g-weather 同时命中两个事件，只返回一次；g-hidden 被过滤。
  assert.deepEqual(ids(storage, ['global/weather.rain', 'global/weather']), [
    'g-exact',
    'g-weather',
    's1-global',
  ]);
  assert.equal(ids(storage, ['global/weather']).includes('g-hidden'), false);

  const again = ids(storage, ['global/weather', 'global/weather.rain', 'sys/heartbeat']);
  assert.deepEqual(again, [
    'g-exact',
    'g-sys',
    'g-weather',
    's1-global',
    's1-task',
    's2-task',
  ]);
  assert.equal(new Set(again).size, again.length);
});

test('B09 event: 空数组返回空；非法事件名 → invalid-input', async (t) => {
  const { storage } = await makeStorage(t);
  assert.deepEqual(storage.findTaskByEvent([]), []);
  for (const input of [['weather'], ['global/a:b'], [42], 'global/a', null, [null]]) {
    assert.throws(() => storage.findTaskByEvent(input), (error) =>
      isStoreError(error, 'invalid-input'),
    );
  }
});

test('B09 event: 变量变更事件名可查询（无监听者 → 空，不抛）', async (t) => {
  const { storage } = await makeStorage(t);
  assert.deepEqual(storage.findTaskByEvent(['global/var:x']), []);
  assert.deepEqual(storage.findTaskByEvent(['s1/var:y']), []);
  assert.deepEqual(storage.findTaskByEvent(['sys/var:z']), []);
});

test('B09 event: TaskList.findTaskByEvent 只在自身索引里查监听名', async (t) => {
  const { storage } = await makeStorage(t);
  const globalList = storage.getList(null);
  assert.deepEqual(
    globalList.findTaskByEvent(['global/weather.rain']).map((task) => task.taskId),
    ['g-exact', 'g-weather'],
  );
  assert.deepEqual(
    globalList.findTaskByEvent(['sys/heartbeat']).map((task) => task.taskId),
    ['g-sys'],
  );
  assert.deepEqual(
    globalList.findTaskByEvent(['s1/weather']).map((task) => task.taskId),
    ['g-s1'],
    '全局任务可以显式监听会话事件',
  );
});

test('B09 event: 事件索引随 insert/update/delete 一起 COW 重建', async (t) => {
  const { storage } = await makeStorage(t);
  storage.insertTask(null, makeConfig({ taskId: 'new-task', triggerEvents: ['global/live'] }));
  assert.deepEqual(ids(storage, ['global/live']), ['new-task']);

  storage.updateTask(
    null,
    'new-task',
    makeConfig({ taskId: 'new-task', triggerEvents: ['global/renamed'] }),
  );
  assert.deepEqual(ids(storage, ['global/live']), [], '旧监听名不再命中');
  assert.deepEqual(ids(storage, ['global/renamed']), ['new-task']);

  storage.deleteTask(null, 'new-task');
  assert.deepEqual(ids(storage, ['global/renamed']), [], '删除后索引移除');
});

test('B09 event: 变量变更事件只做精确匹配（不做点分祖先）', async (t) => {
  const { storage } = await makeStorage(t);
  storage.insertTask(null, makeConfig({ taskId: 'var-a', triggerEvents: ['global/var:a'] }));
  storage.insertTask(
    null,
    makeConfig({ taskId: 'var-ab', triggerEvents: ['global/var:a.b'] }),
  );

  assert.deepEqual(ids(storage, ['global/var:a']), ['var-a']);
  assert.deepEqual(ids(storage, ['global/var:a.b']), ['var-ab'], 'a 不应命中 a.b 的变更');
  assert.deepEqual(ids(storage, ['global/var:a.bc']), []);
});
