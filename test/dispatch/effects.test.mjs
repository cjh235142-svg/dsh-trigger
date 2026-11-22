import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import {
  flushAsync,
  makeDelivery,
  makeDispatcher,
  makeRunStore,
  makeStateStore,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

test('B15 §3.2/§14-1: limit 内部条件先于用户 filter，reason 分别为 limit-daily/limit-total', async () => {
  const dailyDeps = makeDispatcher()
  const dailyTask = makeTask({
    taskId: 'daily',
    limitConfig: { maxPerDay: 1 },
    filter: true,
    state: () => dailyDeps.stateStore.getState('sess-1', 'daily'),
    action: () => ({ changes: new Map(), events: [], prompts: [] }),
  })
  dailyDeps.stateStore.seed('sess-1', 'daily', {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1,
  })
  dailyDeps.taskStorage.add(dailyTask)

  assert.equal(
    await dailyDeps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'daily', taskVersion: 1 }),
    ),
    RESULT.SKIPPED,
  )
  assert.equal(dailyDeps.actionExecutor.filterCalls.length, 0)
  assert.equal(dailyDeps.actionExecutor.actionCalls.length, 0)
  assert.equal(dailyDeps.stateStore.setCalls.length, 0)
  assert.equal(dailyDeps.runStore.recordsFor('sess-1')[0].detail.reason, 'limit-daily')

  const totalDeps = makeDispatcher()
  const totalTask = makeTask({
    taskId: 'total',
    limitConfig: { maxTotal: 2 },
    filter: true,
    state: () => totalDeps.stateStore.getState('sess-1', 'total'),
  })
  totalDeps.stateStore.seed('sess-1', 'total', {
    executedToday: 0,
    executedTotal: 2,
    lastActionTime: null,
  })
  totalDeps.taskStorage.add(totalTask)

  assert.equal(
    await totalDeps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'total', taskVersion: 1 }),
    ),
    RESULT.SKIPPED,
  )
  assert.equal(totalDeps.runStore.recordsFor('sess-1')[0].detail.reason, 'limit-total')
})

test('B15 §3.3: 运行期非法 limit 字段忽略（不二次报错）', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      limitConfig: { maxPerDay: 0, maxTotal: '3' },
      action: () => ({ changes: new Map(), events: [], prompts: [] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  assert.equal(deps.runStore.recordsFor('sess-1')[0].result, 'executed')
})

test('B15 §14-19/§9: setState reject → 任务仍 ok、内存已变、记录与交付继续、log 有记录', async () => {
  const stateStore = makeStateStore({ failSetState: true })
  const deps = makeDispatcher({ stateStore })
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      action: () => ({
        changes: new Map([['sess-1/x', 1]]),
        events: [],
        prompts: ['hi'],
      }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  await flushAsync()

  assert.equal(deps.taskStorage.vars.get('sess-1/x'), 1)
  assert.deepEqual(stateStore.getState('sess-1', 'task-1'), {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_000_000,
  })
  assert.equal(deps.runStore.recordsFor('sess-1')[0].result, 'executed')
  assert.deepEqual(
    deps.delivery.calls.map(({ sessionId, prompt }) => ({ sessionId, prompt })),
    [{ sessionId: 'sess-1', prompt: 'hi' }],
  )
  const logText = deps.log.text('error')
  assert.match(logText, /状态写入失败/)
  assert.match(logText, /state-store 追加失败/)
})

test('B15 §14-19/§9: append reject → 任务仍 ok、状态已写、log 有记录', async () => {
  const runStore = makeRunStore({ failAppend: true })
  const deps = makeDispatcher({ runStore })
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      action: () => ({ changes: new Map([['sess-1/x', 1]]), events: [], prompts: [] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  await flushAsync()

  assert.equal(deps.taskStorage.vars.get('sess-1/x'), 1)
  assert.deepEqual(deps.stateStore.getState('sess-1', 'task-1'), {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_000_000,
  })
  const logText = deps.log.text('error')
  assert.match(logText, /执行记录写入失败/)
  assert.match(logText, /run-store 追加失败/)
})

test('B15 §11.6/§9: openScope 失败 → 跳过状态/记录写入并 log，任务本身继续', async () => {
  const stateStore = makeStateStore({ failOpen: true })
  const runStore = makeRunStore({ failOpen: true })
  const deps = makeDispatcher({ stateStore, runStore })
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      action: () => ({
        changes: new Map([['sess-1/x', 1]]),
        events: [],
        prompts: ['still delivered'],
      }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  await flushAsync()

  assert.equal(deps.taskStorage.vars.get('sess-1/x'), 1)
  assert.deepEqual(
    deps.delivery.calls.map(({ sessionId, prompt }) => ({ sessionId, prompt })),
    [{ sessionId: 'sess-1', prompt: 'still delivered' }],
  )
  const logText = deps.log.text('error')
  assert.match(logText, /state-store openScope 失败/)
  assert.match(logText, /run-store openScope 失败/)
})

test('B15 §14-20/§9: 提示词按序交付；单条失败继续、不回滚状态', async () => {
  const delivery = makeDelivery({ failOn: (_sessionId, prompt) => prompt === 'b' })
  const deps = makeDispatcher({ delivery })
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      name: '三条提示词',
      triggerType: 'cron',
      action: () => ({
        changes: new Map(),
        events: [],
        prompts: ['a', 'b', 'c'],
      }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  await flushAsync()

  assert.deepEqual(
    delivery.calls.map((call) => call.prompt),
    ['a', 'b', 'c'],
  )
  // 完整 meta：即使中间一条投递失败，每条都是同一份白名单元数据。
  const expectedMeta = {
    taskId: 'task-1',
    taskName: '三条提示词',
    triggerType: 'cron',
    firedAt: 1_000_000,
    isDelayWake: false,
  }
  assert.deepEqual(delivery.calls[0].meta, expectedMeta)
  assert.deepEqual(
    delivery.calls.map((call) => call.meta),
    [expectedMeta, expectedMeta, expectedMeta],
  )
  assert.deepEqual(deps.stateStore.getState('sess-1', 'task-1'), {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_000_000,
  })
  assert.equal(deps.runStore.recordsFor('sess-1')[0].detail.prompts, 3)
  const logText = deps.log.text('error')
  assert.match(logText, /提示词交付失败/)
  assert.match(logText, /delivery failed/)
})

test('B15 §14-1: 状态累加保留额外字段，记录写入任务 scope（global 任务用 null scope）', async () => {
  const deps = makeDispatcher()
  const task = makeTask({
    taskId: 'global-task',
    sessionId: null,
    action: () => ({ changes: new Map([['global/x', 1]]), events: [], prompts: [] }),
    state: () => deps.stateStore.getState(null, 'global-task'),
  })
  deps.stateStore.seed(null, 'global-task', {
    executedToday: 2,
    executedTotal: 5,
    lastActionTime: 99,
    note: 'keep-me',
  })
  deps.taskStorage.add(task)

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'global-task', taskVersion: 1 }),
    ),
    RESULT.OK,
  )

  assert.deepEqual(deps.stateStore.getState(null, 'global-task'), {
    executedToday: 3,
    executedTotal: 6,
    lastActionTime: 1_000_000,
    note: 'keep-me',
  })
  assert.equal(deps.taskStorage.vars.get('global/x'), 1)

  assert.equal(deps.runStore.recordsFor('sess-1').length, 0)
  const globalRecords = deps.runStore.recordsFor(null)
  assert.equal(globalRecords.length, 1)
  assert.equal(globalRecords[0].taskId, 'global-task')
  assert.equal(globalRecords[0].detail.trigger.kind, 'task')
})

test('B15 §10: changes detail 包含删除（null）的完整变量名', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.seedVar('sess-1/x', 1)
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      action: () => ({
        changes: new Map([
          ['sess-1/x', null],
          ['sess-1/y', 2],
        ]),
        events: [],
        prompts: [],
      }),
    }),
  )

  await deps.dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
  )

  const detail = deps.runStore.recordsFor('sess-1')[0].detail
  assert.deepEqual(detail.changes.sort(), ['sess-1/x', 'sess-1/y'])
  assert.equal(deps.taskStorage.vars.has('sess-1/x'), false)
  assert.equal(deps.taskStorage.vars.get('sess-1/y'), 2)
})

test('F19/§9: 副作用顺序 writeState → record → deliverPrompts', async () => {
  const order = []
  const stateStore = makeStateStore()
  const openState = stateStore.openScope.bind(stateStore)
  stateStore.openScope = async (sessionId) => {
    const scope = await openState(sessionId)
    const setState = scope.setState.bind(scope)
    scope.setState = (...args) => {
      order.push('state')
      return setState(...args)
    }
    return scope
  }

  const runStore = makeRunStore()
  const openRuns = runStore.openScope.bind(runStore)
  runStore.openScope = async (sessionId) => {
    const scope = await openRuns(sessionId)
    const append = scope.append.bind(scope)
    scope.append = (...args) => {
      order.push('record')
      return append(...args)
    }
    return scope
  }

  const delivery = makeDelivery()
  const sendPrompt = delivery.sendPrompt.bind(delivery)
  delivery.sendPrompt = async (...args) => {
    order.push('deliver')
    return sendPrompt(...args)
  }

  const deps = makeDispatcher({ stateStore, runStore, delivery })
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      action: () => ({ changes: new Map(), events: [], prompts: ['p'] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )

  assert.deepEqual(order, ['state', 'record', 'deliver'])
})
