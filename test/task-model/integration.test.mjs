import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createConfigStore } from '../../src/config-store/index.js';
import { createStateStore } from '../../src/state-store/index.js';
import { createTaskStorage } from '../../src/task-model/index.js';
import { makeClock, makeLogger, makeState } from './helpers.mjs';

const PLUGIN_VERSION = '0.1.0';

/**
 * @param {import('node:test').TestContext} t
 */
async function makeRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-trigger-b09-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

test('B09 集成: 真实 B04/B05 写入 → taskStorage.openScope 装配 Task/state', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const configStore = createConfigStore({ root, clock });
  const stateStore = createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  const log = makeLogger();
  const storage = createTaskStorage({ configStore, stateStore, logger: log.logger });

  t.after(async () => {
    await storage.close();
    await configStore.close();
    await stateStore.close();
  });

  const globalConfig = {
    taskId: 'global-task',
    name: '全局任务',
    available: true,
    triggerType: 'interval',
    triggerConfig: { seconds: 60 },
    triggerEvents: ['global/tick', 'sys/heartbeat'],
    filterConfig: null,
    actionConfig: 'setVar("global/fired", true)',
    delayConfig: null,
    limitConfig: null,
  };
  const sessionConfig = {
    taskId: 'session-task',
    triggerType: 'event',
    triggerConfig: { event: 's1/ping' },
    triggerEvents: ['s1/ping'],
  };

  const globalConfigScope = await configStore.openScope(null);
  await globalConfigScope.insertTask(globalConfig);
  const sessionConfigScope = await configStore.openScope('s1');
  await sessionConfigScope.insertTask(sessionConfig);

  const globalStateScope = await stateStore.openScope(null);
  await globalStateScope.setState(
    'global-task',
    makeState({ executedToday: 2, executedTotal: 5, lastActionTime: 1_700_000_000_000 }),
  );
  const sessionStateScope = await stateStore.openScope('s1');
  await sessionStateScope.setState(
    'session-task',
    makeState({ executedToday: 1, executedTotal: 1, lastActionTime: 1_700_000_000_001 }),
  );

  const prepared = [];
  const globalList = await storage.openScope(null, (config) => {
    prepared.push(config.taskId);
    return { source: config.taskId };
  });
  const sessionList = await storage.openScope('s1', (config) => {
    prepared.push(config.taskId);
    return { source: config.taskId };
  });

  assert.deepEqual(prepared, ['global-task', 'session-task']);
  assert.equal(globalList.size, 1);
  assert.equal(sessionList.size, 1);
  assert.deepEqual(storage.listSessions(), ['s1']);

  const globalTask = storage.getTask(null, 'global-task');
  assert.equal(globalTask.version, 0, '启动加载 version=0');
  assert.equal(globalTask.sessionId, null);
  assert.equal(globalTask.available, true);
  assert.equal(globalTask.config.name, '全局任务');
  assert.deepEqual(globalTask.config.triggerEvents, ['global/tick', 'sys/heartbeat']);
  assert.equal(globalTask.config.filterConfig, null);
  assert.equal(globalTask.config.delayConfig, null);
  assert.deepEqual(globalTask.compiled, { source: 'global-task' });
  assert.deepEqual(globalTask.state, {
    executedToday: 2,
    executedTotal: 5,
    lastActionTime: 1_700_000_000_000,
  });
  assert.equal(Object.isFrozen(globalTask.state), true);

  const sessionTask = storage.getTask('s1', 'session-task');
  assert.equal(sessionTask.version, 0);
  assert.equal(sessionTask.sessionId, 's1');
  assert.equal(sessionTask.config.available, true, '启动装配补齐 envelope 默认值');
  assert.equal(sessionTask.config.actionConfig, null);
  assert.deepEqual(sessionTask.state, {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_700_000_000_001,
  });
  assert.equal(storage.getTaskById('session-task'), sessionTask);

  assert.deepEqual(
    storage.findTaskByEvent(['global/tick']).map((task) => task.taskId),
    ['global-task'],
  );
  assert.deepEqual(
    storage.findTaskByEvent(['s1/ping']).map((task) => task.taskId),
    ['session-task'],
  );
  assert.deepEqual(
    storage.findTaskByEvent(['sys/heartbeat']).map((task) => task.taskId),
    ['global-task'],
  );
});

test('B09 集成: 重开 B04/B05 后 taskStorage 装配的是磁盘上的配置与状态', async (t) => {
  const root = await makeRoot(t);
  const clock = makeClock();
  const log = makeLogger();
  const config = {
    taskId: 'persisted',
    triggerType: 'manual',
    triggerConfig: {},
    triggerEvents: [],
  };

  const firstConfigStore = createConfigStore({ root, clock });
  const firstStateStore = createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  await (await firstConfigStore.openScope(null)).insertTask(config);
  await (await firstStateStore.openScope(null)).setState(
    'persisted',
    makeState({ executedTotal: 7 }),
  );
  await firstConfigStore.close();
  await firstStateStore.close();

  const configStore = createConfigStore({ root, clock });
  const stateStore = createStateStore({ root, clock, pluginVersion: PLUGIN_VERSION });
  const storage = createTaskStorage({ configStore, stateStore, logger: log.logger });
  t.after(async () => {
    await storage.close();
    await configStore.close();
    await stateStore.close();
  });

  const list = await storage.openScope(null);
  assert.equal(list.size, 1);
  const task = list.getTask('persisted');
  assert.equal(task.version, 0);
  assert.equal(task.config.triggerType, 'manual');
  assert.equal(task.config.available, true);
  assert.equal(task.state.executedTotal, 7);
  assert.deepEqual(list.skipped, []);
});
