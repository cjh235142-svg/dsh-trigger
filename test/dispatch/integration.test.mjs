import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import { createDispatcher } from '../../src/dispatch/index.js'
import { createTaskStorage } from '../../src/task-model/index.js'
import {
  makeConfig,
  makeConfigStore,
  makeLogger as makeStorageLogger,
  makeStateStore as makeStorageStateStore,
} from '../task-model/helpers.mjs'
import {
  makeClock,
  makeDispatcher,
  makeRealExecutor,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

/**
 * 真实 B09 + 真实 B14 的装配：B04/B05 用内存 fake，prepare 按 B16 的方式编译。
 *
 * @param {{
 *   clock: object,
 *   seeds: Map<string | null, object[]>,
 *   maxRounds?: number,
 *   functions?: object,
 * }} options
 */
async function makeRealStack({ clock, seeds, maxRounds, functions }) {
  const stub = makeDispatcher({ clock })
  const configStore = makeConfigStore({ seeds })
  const stateStore = makeStorageStateStore()
  const storageLog = makeStorageLogger()
  const storage = createTaskStorage({
    configStore,
    stateStore,
    logger: storageLog.logger,
  })
  const real = makeRealExecutor({
    taskStorage: storage,
    clock,
    logger: stub.log.logger,
    functions,
  })

  const prepare = (config) => ({
    filter:
      config.filterConfig === null || config.filterConfig === undefined
        ? null
        : real.engine.compile(config.filterConfig, { mode: 'filter' }),
    action:
      config.actionConfig === null || config.actionConfig === undefined
        ? null
        : real.engine.compile(config.actionConfig, { mode: 'action' }),
  })

  for (const sessionId of seeds.keys()) {
    await storage.openScope(sessionId, prepare)
  }

  const dispatcher = createDispatcher({
    taskStorage: storage,
    actionExecutor: real.executor,
    timer: stub.timer,
    stateStore: stub.stateStore,
    runStore: stub.runStore,
    clock,
    sendTrigger: stub.sendTrigger.sendTrigger,
    deleteTask: stub.deleteTask.deleteTask,
    delivery: stub.delivery,
    logger: stub.log.logger,
    ...(maxRounds === undefined ? {} : { maxRounds }),
  })

  return { stub, storageLog, configStore, stateStore, storage, real, dispatcher }
}

test('B15 集成（真实 B14）：filter/action 求值、事件、变量与提示词走完整管线', async () => {
  const base = makeDispatcher()
  const real = makeRealExecutor({
    taskStorage: base.taskStorage,
    clock: base.clock,
    logger: base.log.logger,
  })
  const dispatcher = createDispatcher({
    taskStorage: base.taskStorage,
    actionExecutor: real.executor,
    timer: base.timer,
    stateStore: base.stateStore,
    runStore: base.runStore,
    clock: base.clock,
    sendTrigger: base.sendTrigger.sendTrigger,
    deleteTask: base.deleteTask.deleteTask,
    delivery: base.delivery,
    logger: base.log.logger,
  })

  base.taskStorage.seedVar('sess-1/x', 2)
  base.taskStorage.add(
    makeTask({
      taskId: 'root',
      name: '根任务',
      triggerType: 'event',
      filter: real.engine.compile('x == 2', { mode: 'filter' }),
      action: real.engine.compile('y = x + 1; sendEvent("e1"); sendPrompt("hi {{y}}")', {
        mode: 'action',
      }),
    }),
  )
  base.taskStorage.add(
    makeTask({
      taskId: 'child',
      triggerEvents: ['sess-1/e1'],
      action: real.engine.compile('z = y + 1', { mode: 'action' }),
    }),
  )

  const result = await dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'root', taskVersion: 1, triggerUtcTime: 1_000_000 }),
  )

  assert.equal(result, RESULT.OK)
  assert.equal(base.taskStorage.vars.get('sess-1/y'), 3)
  assert.equal(base.taskStorage.vars.get('sess-1/z'), 4)
  assert.equal(base.taskStorage.updateVarsCalls.length, 2)
  assert.deepEqual(
    base.delivery.calls.map(({ sessionId, prompt }) => ({ sessionId, prompt })),
    [{ sessionId: 'sess-1', prompt: 'hi 3' }],
  )
  // 完整 meta：真实表达式引擎产出的提示词也带白名单元数据。
  assert.deepEqual(base.delivery.calls[0].meta, {
    taskId: 'root',
    taskName: '根任务',
    triggerType: 'event',
    firedAt: 1_000_000,
    isDelayWake: false,
  })

  const records = base.runStore.recordsFor('sess-1')
  assert.deepEqual(
    records.map((record) => [record.taskId, record.result]),
    [
      ['root', 'executed'],
      ['child', 'executed'],
    ],
  )
  assert.deepEqual(records[0].detail.changes, ['sess-1/y'])
  assert.deepEqual(records[0].detail.events, ['sess-1/e1'])
  assert.equal(records[0].detail.prompts, 1)
  // D-10：child 由 e1 派生，记录 e1 而不是根任务。
  assert.equal(records[1].detail.trigger.kind, 'event')
  assert.equal(records[1].detail.trigger.eventName, 'sess-1/e1')
  assert.equal(records[1].detail.trigger.taskId, null)
})

test('F22 集成（真实 B09+B14）：变量变更事件链 —— 监听 <sid>/var:x 的任务下一轮执行并读到新值', async (t) => {
  const clock = makeClock(1_000_000)
  const seeds = new Map([
    [
      'sess-1',
      [
        makeConfig({
          taskId: 'root',
          actionConfig: 'x = x + 1',
        }),
        makeConfig({
          taskId: 'watch',
          triggerType: 'event',
          triggerConfig: { event: 'sess-1/var:x' },
          triggerEvents: ['sess-1/var:x'],
          actionConfig: 'seen = x',
        }),
      ],
    ],
  ])
  const { stub, configStore, storage, dispatcher } = await makeRealStack({ clock, seeds })
  t.after(async () => {
    await storage.close()
    await configStore.close()
  })

  storage.setVar('sess-1', null, 'x', 1)

  assert.equal(
    await dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'root', taskVersion: 0, triggerUtcTime: 1_000_000 }),
    ),
    RESULT.OK,
  )

  assert.equal(storage.getVar('sess-1', null, 'x'), 2)
  assert.equal(storage.getVar('sess-1', null, 'seen'), 2, '监听任务在下一轮读到新值')

  const records = stub.runStore.recordsFor('sess-1')
  assert.deepEqual(
    records.map((record) => [record.taskId, record.detail.round, record.result]),
    [
      ['root', 1, 'executed'],
      ['watch', 2, 'executed'],
    ],
  )
  // D-10：watch 由变量变更事件派生，记录该事件而不是根任务。
  assert.equal(records[1].detail.trigger.kind, 'event')
  assert.equal(records[1].detail.trigger.eventName, 'sess-1/var:x')
  assert.equal(records[1].detail.trigger.taskId, null)
})

test('F23 集成（真实 B09+B14）：事件自增殖链触发 maxRounds 安全阀（truncated + error 日志）', async (t) => {
  const GATES = 10
  const MAX_ROUNDS = 5
  const clock = makeClock(1_000_000)
  const configs = Array.from({ length: GATES }, (_, index) =>
    makeConfig({
      taskId: `loop-${String(index).padStart(2, '0')}`,
      triggerType: 'event',
      triggerConfig: { event: `global/loop.${index}` },
      // B09 祖先匹配：监听 global/loop 能命中 global/loop.<n>。
      triggerEvents: ['global/loop'],
      // 每轮只有一个 gate 放行（n 由动作递增），动作再用变量拼出下一层事件。
      filterConfig: `n == ${index}`,
      actionConfig: 'n = n + 1; sendEvent(concat("global/loop.", n))',
    }),
  )
  const seeds = new Map([[null, configs]])
  const { stub, configStore, storage, dispatcher } = await makeRealStack({
    clock,
    seeds,
    maxRounds: MAX_ROUNDS,
    functions: { concat: (left, right) => `${left}${right}` },
  })
  t.after(async () => {
    await storage.close()
    await configStore.close()
  })

  storage.setVar(null, null, 'n', 0)

  const result = await dispatcher.executeTask({
    rootEvent: 'global/loop.0',
    triggerUtcTime: 1_000_000,
  })

  assert.equal(result.truncated, true)
  assert.equal(result.rounds, MAX_ROUNDS)
  assert.ok(result.stats.executed > 0 && result.stats.executed < GATES)
  assert.equal(storage.getVar(null, null, 'n'), result.stats.executed)
  const logText = stub.log.text('error')
  assert.match(logText, /轮次/)
  assert.match(logText, new RegExp(`maxRounds=${MAX_ROUNDS}`))
})

test('F9 集成（真实 B09）：裸名/非法完整名 → INVALID、无快照无记录', async (t) => {
  const clock = makeClock(1_000_000)
  const seeds = new Map([[null, [makeConfig({ taskId: 'listener', triggerEvents: ['global/ok'] })]]])
  const { stub, configStore, storage } = await makeRealStack({ clock, seeds })
  t.after(async () => {
    await storage.close()
    await configStore.close()
  })
  const deps = makeDispatcher({ clock, taskStorage: storage })

  for (const eventName of ['weather', 'global/a:b', 'global/']) {
    assert.equal(
      await deps.dispatcher.handleTrigger({ opt: 'trigger', eventName }),
      RESULT.INVALID,
      eventName,
    )
  }

  assert.equal(stub.actionExecutor.snapshotCalls.length, 0)
  assert.equal(stub.runStore.allRecords().length, 0)
})

test('F10 集成（真实 B09+B14）：全局任务写未加载会话的 <sid>/x → 不应用、不派发该 var 事件', async (t) => {
  const clock = makeClock(1_000_000)
  const seeds = new Map([
    [
      null,
      [
        makeConfig({
          taskId: 'writer',
          // 全局任务：写一个未加载会话的变量（B09 会跳过）+ 一个正常 global 变量。
          actionConfig: '${sess-9/x} = 1; ${global/ok} = 2',
        }),
        makeConfig({
          taskId: 'watch',
          triggerType: 'event',
          triggerConfig: { event: 'global/var:ok' },
          triggerEvents: ['sess-9/var:x', 'global/var:ok'],
          actionConfig: 'hits = hits + 1',
        }),
      ],
    ],
  ])
  const { stub, storageLog, configStore, storage, dispatcher } = await makeRealStack({
    clock,
    seeds,
  })
  t.after(async () => {
    await storage.close()
    await configStore.close()
  })

  storage.setVar(null, null, 'hits', 0)

  assert.equal(
    await dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'writer', taskVersion: 0, triggerUtcTime: 1_000_000 }),
    ),
    RESULT.OK,
  )

  // 正常项已应用；未加载会话的项被跳过。
  assert.equal(storage.getVar(null, null, 'ok'), 2)
  assert.equal(storage.getVar('sess-9', null, 'x'), undefined)
  assert.ok(
    storageLog.errors().some((entry) => String(entry.args[0]).includes('sess-9/x')),
    'B09 应记录跳过未加载作用域',
  )

  // 只有实际应用的 global/var:ok 派生了变量变更事件 → watch 执行一次并读到新值。
  const watchRecords = stub.runStore.recordsFor(null).filter((record) => record.taskId === 'watch')
  assert.equal(watchRecords.length, 1)
  assert.equal(storage.getVar(null, null, 'hits'), 1)
})
