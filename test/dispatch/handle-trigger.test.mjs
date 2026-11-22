import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import { createDispatcher } from '../../src/dispatch/index.js'
import {
  assertInvalidInput,
  flushAsync,
  invalidInput,
  makeDispatcher,
  makeTask,
  makeTaskStorage,
  makeTimer,
  makeTriggerMessage,
} from './helpers.mjs'

test('B15 §2/§13: createDispatcher 校验必传依赖', () => {
  assertInvalidInput(() => createDispatcher({}), '空 options')
  assertInvalidInput(() => createDispatcher(), '无参数')

  const deps = makeDispatcher()
  const valid = {
    taskStorage: deps.taskStorage,
    actionExecutor: deps.actionExecutor,
    timer: deps.timer,
    stateStore: deps.stateStore,
    runStore: deps.runStore,
    clock: deps.clock,
    sendTrigger: () => {},
    deleteTask: async () => {},
    delivery: deps.delivery,
  }

  assertInvalidInput(() => createDispatcher({ ...valid, taskStorage: {} }), 'taskStorage')
  assertInvalidInput(() => createDispatcher({ ...valid, actionExecutor: {} }), 'actionExecutor')
  assertInvalidInput(() => createDispatcher({ ...valid, timer: {} }), 'timer')
  assertInvalidInput(() => createDispatcher({ ...valid, stateStore: {} }), 'stateStore')
  assertInvalidInput(() => createDispatcher({ ...valid, runStore: {} }), 'runStore')
  assertInvalidInput(() => createDispatcher({ ...valid, clock: {} }), 'clock')
  assertInvalidInput(() => createDispatcher({ ...valid, sendTrigger: 1 }), 'sendTrigger')
  assertInvalidInput(() => createDispatcher({ ...valid, deleteTask: 1 }), 'deleteTask')
  assertInvalidInput(() => createDispatcher({ ...valid, delivery: {} }), 'delivery')
  assertInvalidInput(() => createDispatcher({ ...valid, maxRounds: 0 }), 'maxRounds')
  assertInvalidInput(() => createDispatcher({ ...valid, maxRounds: 1.5 }), 'maxRounds')
})

test('B15 §14-23: 消息形状/二选一字段非法 → INVALID', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))
  const invalidMessages = [
    null,
    undefined,
    'trigger',
    [],
    {},
    { opt: 'insert', taskId: 'task-1' },
    { opt: 'trigger' },
    { opt: 'trigger', taskId: '', eventName: '' },
    { opt: 'trigger', taskId: 'task-1', eventName: 'sess-1/e1' },
    { opt: 'trigger', taskId: 42, eventName: null },
    { opt: 'trigger', taskId: null, eventName: 42 },
    { opt: 'trigger', taskId: null, eventName: '' },
  ]

  for (const message of invalidMessages) {
    assert.equal(
      await deps.dispatcher.handleTrigger(message),
      RESULT.INVALID,
      JSON.stringify(message),
    )
  }
  assert.equal(deps.runStore.allRecords().length, 0)
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
})

test('B15 §8: taskId 为空但 eventName 非空 → 走事件分发', async () => {
  const deps = makeDispatcher()
  let ran = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'listener',
      triggerEvents: ['sess-1/e1'],
      action: () => {
        ran += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const result = await deps.dispatcher.handleTrigger({
    opt: 'trigger',
    taskId: '',
    eventName: 'sess-1/e1',
    taskVersion: null,
    triggerUtcTime: 999,
  })

  assert.equal(result, RESULT.OK)
  assert.equal(ran, 1)
  assert.equal(deps.runStore.recordsFor('sess-1')[0].detail.trigger.kind, 'event')
})

test('B15 §14-15: not-found / version-mismatch 返回对应 RESULT，无记录无副作用', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1', version: 2 }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'missing', taskVersion: 1 }),
    ),
    RESULT.NOT_FOUND,
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.VERSION_MISMATCH,
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1' })),
    RESULT.VERSION_MISMATCH,
  )

  assert.equal(deps.runStore.allRecords().length, 0)
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
  assert.equal(deps.actionExecutor.snapshotCalls.length, 0)
  assert.equal(deps.stateStore.getState('sess-1', 'task-1'), undefined)
})

test('B15 §14-16/§8: available=false → skipped(unavailable) + 一次性收尾', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1', available: false }))

  const result = await deps.dispatcher.handleTrigger(
    makeTriggerMessage({
      taskId: 'task-1',
      taskVersion: 1,
      triggerUtcTime: 555,
      isSingleTask: true,
      isDelayWake: true,
    }),
  )

  assert.equal(result, RESULT.SKIPPED)
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
  assert.equal(deps.actionExecutor.snapshotCalls.length, 0)
  assert.equal(deps.stateStore.getState('sess-1', 'task-1'), undefined)

  const records = deps.runStore.recordsFor('sess-1')
  assert.equal(records.length, 1)
  assert.equal(records[0].taskId, 'task-1')
  assert.equal(records[0].result, 'skipped')
  assert.equal(records[0].detail.reason, 'unavailable')
  assert.equal(records[0].detail.round, 0)
  assert.equal(records[0].detail.trigger.isDelayWake, true)
  assert.equal(records[0].detail.trigger.triggerUtcTime, 555)

  assert.deepEqual(deps.deleteTask.calls, [{ sessionId: 'sess-1', taskId: 'task-1' }])
})

test('B15 §14-16: available=false 非一次性 → 不调 deleteTask', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1', available: false }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, isSingleTask: false }),
    ),
    RESULT.SKIPPED,
  )
  assert.equal(deps.deleteTask.calls.length, 0)
})

test('B15 §14-14/§7.4: 一次性任务执行/跳过/错误后收尾；delayed 不收尾', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'ok-1', action: () => ({ changes: new Map(), events: [], prompts: [] }) }))
  deps.taskStorage.add(makeTask({ taskId: 'skip-1', filter: false }))
  deps.taskStorage.add(
    makeTask({
      taskId: 'err-1',
      action: () => {
        throw new Error('boom')
      },
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'ok-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.OK,
  )
  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'skip-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.SKIPPED,
  )
  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'err-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.OK,
  )

  assert.deepEqual(deps.deleteTask.calls, [
    { sessionId: 'sess-1', taskId: 'ok-1' },
    { sessionId: 'sess-1', taskId: 'skip-1' },
    { sessionId: 'sess-1', taskId: 'err-1' },
  ])
})

test('B15 §7.4/§9: deleteTask 失败只 log，不影响结果', async () => {
  const deps = makeDispatcher({
    deleteTask: async () => {
      throw new Error('delete failed')
    },
  })
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.OK,
  )
  await flushAsync()
  assert.match(deps.log.text('error'), /deleteTask|收尾/)
})

test('B15 §8/§12: 未预期异常收敛为 ERROR，绝不向 inbox 抛', async () => {
  const deps = makeDispatcher()
  const storage = {
    ...deps.taskStorage,
    getTaskById() {
      throw new Error('storage exploded')
    },
  }
  const dispatcher = createDispatcher({
    taskStorage: storage,
    actionExecutor: deps.actionExecutor,
    timer: deps.timer,
    stateStore: deps.stateStore,
    runStore: deps.runStore,
    clock: deps.clock,
    sendTrigger: () => {},
    deleteTask: async () => {},
    delivery: deps.delivery,
    logger: deps.log.logger,
  })

  assert.equal(
    await dispatcher.handleTrigger(makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 })),
    RESULT.ERROR,
  )
  assert.match(deps.log.text('error'), /storage exploded/)
})

test('B15 §14-21: close() 后 handleTrigger → ERROR；close 幂等', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))

  deps.dispatcher.close()
  deps.dispatcher.close()

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.ERROR,
  )
  assert.equal(
    await deps.dispatcher.handleTrigger({ opt: 'trigger', eventName: 'sess-1/e1' }),
    RESULT.ERROR,
  )
  assert.equal(deps.runStore.allRecords().length, 0)
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
})

test('B15 §7.5/§14-21: cancelDelay 有槽删除、无槽静默、timer 抛错只 log', () => {
  const deps = makeDispatcher()
  const timer = makeTimer()
  const dispatcher = createDispatcher({
    taskStorage: deps.taskStorage,
    actionExecutor: deps.actionExecutor,
    timer,
    stateStore: deps.stateStore,
    runStore: deps.runStore,
    clock: deps.clock,
    sendTrigger: () => {},
    deleteTask: async () => {},
    delivery: deps.delivery,
    logger: deps.log.logger,
  })

  timer.insert('task-1', 'delay', deps.clock.now() + 1000, () => {})
  dispatcher.cancelDelay('task-1')
  assert.equal(timer.has('task-1', 'delay'), false)
  assert.deepEqual(timer.deletes(), [{ op: 'delete', taskId: 'task-1', slot: 'delay' }])

  const before = timer.deletes().length
  dispatcher.cancelDelay('missing')
  assert.equal(timer.deletes().length, before)

  const throwing = makeDispatcher({
    timer: {
      insert() {},
      hasTask() {
        return true
      },
      delete() {
        throw new Error('timer exploded')
      },
    },
  })
  assert.doesNotThrow(() => throwing.dispatcher.cancelDelay('task-1'))
  assert.match(throwing.log.text('error'), /timer exploded/)
})

test('F9/§8: 入口根事件名先交给 B09 校验 —— 裸名 → INVALID、无分发', async () => {
  const base = makeTaskStorage()
  const lookups = []
  const taskStorage = {
    ...base,
    findTaskByEvent(fullEventNames) {
      lookups.push([...fullEventNames])
      if (!fullEventNames[0].includes('/')) {
        throw invalidInput(`事件名必须带作用域前缀: ${fullEventNames[0]}`)
      }
      return base.findTaskByEvent(fullEventNames)
    },
  }
  const deps = makeDispatcher({ taskStorage })
  let runs = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'listener',
      triggerEvents: ['sess-1/e1'],
      action: () => {
        runs += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  for (const eventName of ['e1', 'bad name']) {
    assert.equal(
      await deps.dispatcher.handleTrigger({ opt: 'trigger', eventName }),
      RESULT.INVALID,
      eventName,
    )
  }

  assert.equal(lookups.length, 2)
  assert.equal(deps.actionExecutor.snapshotCalls.length, 0)
  assert.equal(deps.runStore.allRecords().length, 0)
  assert.equal(runs, 0)

  // 合法完整名照常分发。
  assert.equal(
    await deps.dispatcher.handleTrigger({ opt: 'trigger', eventName: 'sess-1/e1' }),
    RESULT.OK,
  )
  assert.equal(runs, 1)
})

test('F11/§11.7: close() 后 executeTask 也拒绝并返回 error 终态', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))
  deps.dispatcher.close()

  const result = await deps.dispatcher.executeTask({
    rootTask: deps.taskStorage.getTaskById('task-1'),
  })

  assert.deepEqual(result, {
    status: 'error',
    stats: { executed: 0, skipped: 0, delayed: 0, errors: 0 },
    rounds: 0,
    truncated: false,
  })
  assert.match(deps.log.text('error'), /已关闭/)
  assert.equal(deps.actionExecutor.snapshotCalls.length, 0)
  assert.equal(deps.runStore.allRecords().length, 0)
})
