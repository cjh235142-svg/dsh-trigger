import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import {
  flushAsync,
  makeDispatcher,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

test('B15 §14-1: 基本执行 → 副作用、状态与 executed 记录', async () => {
  const deps = makeDispatcher()
  const task = makeTask({
    filter: true,
    action: () => ({
      changes: new Map([['sess-1/x', 2]]),
      events: ['sess-1/e1'],
      prompts: ['hello', 'world'],
    }),
  })
  deps.taskStorage.add(task)

  const result = await deps.dispatcher.handleTrigger(
    makeTriggerMessage({
      taskId: 'task-1',
      sessionId: 'sess-1',
      taskVersion: 1,
      triggerUtcTime: 12345,
    }),
  )

  assert.equal(result, RESULT.OK)

  // 快照整次分发只生成一次，并使用消息里的 triggerUtcTime。
  assert.deepEqual(deps.actionExecutor.snapshotCalls, [12345])

  // 动作副作用：变量由主循环统一应用，事件已入队（无监听者 → 仅空转一轮）。
  assert.equal(deps.taskStorage.vars.get('sess-1/x'), 2)
  assert.equal(deps.taskStorage.updateVarsCalls.length, 1)
  assert.deepEqual([...deps.taskStorage.updateVarsCalls[0].keys()], ['sess-1/x'])

  // 状态：内存立即生效。
  assert.deepEqual(deps.stateStore.getState('sess-1', 'task-1'), {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_000_000,
  })

  // 执行记录。
  const records = deps.runStore.recordsFor('sess-1')
  assert.equal(records.length, 1)
  assert.equal(records[0].taskId, 'task-1')
  assert.equal(records[0].result, 'executed')
  assert.deepEqual(records[0].detail, {
    round: 1,
    trigger: {
      kind: 'task',
      taskId: 'task-1',
      eventName: null,
      triggerUtcTime: 12345,
      isDelayWake: false,
    },
    events: ['sess-1/e1'],
    changes: ['sess-1/x'],
    prompts: 2,
  })

  // 提示词按序交付。
  assert.deepEqual(deps.delivery.calls, [
    { sessionId: 'sess-1', prompt: 'hello' },
    { sessionId: 'sess-1', prompt: 'world' },
  ])
})

test('B15 §14-2/§14-3: filter 不通过 → skipped 记录、无副作用；未配置 filter/action 仍算执行', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'skip-1', filter: false }))
  deps.taskStorage.add(makeTask({ taskId: 'plain-1' }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'skip-1', taskVersion: 1, triggerUtcTime: 111 }),
    ),
    RESULT.SKIPPED,
  )

  const skippedRecords = deps.runStore.recordsFor('sess-1')
  assert.equal(skippedRecords.length, 1)
  assert.equal(skippedRecords[0].taskId, 'skip-1')
  assert.equal(skippedRecords[0].result, 'skipped')
  assert.equal(skippedRecords[0].detail.reason, 'filter')
  assert.deepEqual(skippedRecords[0].detail.events, [])
  assert.deepEqual(skippedRecords[0].detail.changes, [])
  assert.equal(skippedRecords[0].detail.prompts, 0)
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
  assert.equal(deps.stateStore.getState('sess-1', 'skip-1'), undefined)
  assert.equal(deps.taskStorage.updateVarsCalls.length, 0)

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'plain-1', taskVersion: 1, triggerUtcTime: 222 }),
    ),
    RESULT.OK,
  )

  const plainRecords = deps.runStore.recordsFor('sess-1').filter((r) => r.taskId === 'plain-1')
  assert.equal(plainRecords.length, 1)
  assert.equal(plainRecords[0].result, 'executed')
  assert.deepEqual(plainRecords[0].detail.events, [])
  assert.deepEqual(plainRecords[0].detail.changes, [])
  assert.equal(plainRecords[0].detail.prompts, 0)
  assert.deepEqual(deps.stateStore.getState('sess-1', 'plain-1'), {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1_000_000,
  })
  assert.equal(deps.delivery.calls.length, 0)
})

test('B15 §14-4: 事件分发命中多个任务；同一事件二次入队只分发一次', async () => {
  const deps = makeDispatcher()
  const calls = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'a',
      triggerEvents: ['sess-1/e0'],
      action: () => {
        calls.push('a')
        return { changes: new Map(), events: ['sess-1/e1'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'b',
      triggerEvents: ['sess-1/e0'],
      action: () => {
        calls.push('b')
        return { changes: new Map(), events: ['sess-1/e1'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'c',
      triggerEvents: ['sess-1/e1'],
      action: () => {
        calls.push('c')
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const result = await deps.dispatcher.executeTask({
    rootEvent: 'sess-1/e0',
    triggerUtcTime: 333,
  })

  assert.equal(result.status, 'ok')
  assert.deepEqual(result.stats, { executed: 3, skipped: 0, delayed: 0, errors: 0 })
  assert.equal(result.rounds, 3)
  assert.equal(result.truncated, false)
  assert.deepEqual(calls, ['a', 'b', 'c'])

  const records = deps.runStore.recordsFor('sess-1')
  assert.equal(records.length, 3)
  for (const record of records) {
    assert.equal(record.detail.trigger.kind, 'event')
    assert.equal(record.detail.trigger.eventName, 'sess-1/e0')
    assert.equal(record.detail.trigger.taskId, null)
  }
})

test('B15 §14-5: 一个任务同时被两个事件命中只执行一次，triggerEvent 取首次命中', async () => {
  const deps = makeDispatcher()
  const seen = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'a',
      triggerEvents: ['sess-1/e0'],
      action: () => ({
        changes: new Map(),
        events: ['sess-1/e1', 'sess-1/e2'],
        prompts: [],
      }),
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 't',
      triggerEvents: ['sess-1/e1', 'sess-1/e2'],
      action: (options) => {
        seen.push(options.triggerEvent)
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const result = await deps.dispatcher.executeTask({ rootEvent: 'sess-1/e0' })

  assert.deepEqual(seen, ['sess-1/e1'])
  assert.deepEqual(result.stats, { executed: 2, skipped: 0, delayed: 0, errors: 0 })
  assert.equal(result.rounds, 3)
})

test('B15 §14-6: 链式事件 A→e1→B→e2→C，round 递增、记录 detail 正确', async () => {
  const deps = makeDispatcher()
  const order = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'a',
      triggerEvents: ['sess-1/e0'],
      action: () => {
        order.push('a')
        return { changes: new Map(), events: ['sess-1/e1'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'b',
      triggerEvents: ['sess-1/e1'],
      action: () => {
        order.push('b')
        return { changes: new Map(), events: ['sess-1/e2'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'c',
      triggerEvents: ['sess-1/e2'],
      action: () => {
        order.push('c')
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const result = await deps.dispatcher.executeTask({
    rootEvent: 'sess-1/e0',
    triggerUtcTime: 444,
  })

  assert.deepEqual(order, ['a', 'b', 'c'])
  assert.equal(result.rounds, 4)
  assert.equal(result.truncated, false)
  assert.deepEqual(deps.actionExecutor.snapshotCalls, [444])

  const records = deps.runStore.recordsFor('sess-1')
  assert.deepEqual(
    records.map((record) => [record.taskId, record.detail.round]),
    [
      ['a', 2],
      ['b', 3],
      ['c', 4],
    ],
  )
  for (const record of records) {
    assert.equal(record.detail.trigger.kind, 'event')
    assert.equal(record.detail.trigger.triggerUtcTime, 444)
  }
})

test('B15 §14-7: 变量变更事件（含删除）触发监听任务并读到新值', async () => {
  const deps = makeDispatcher()
  const seen = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'root',
      action: () => ({
        changes: new Map([['sess-1/x', 2]]),
        events: [],
        prompts: [],
      }),
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'watch',
      triggerEvents: ['sess-1/var:x'],
      action: (options) => {
        seen.push({ value: deps.taskStorage.vars.get('sess-1/x'), triggerEvent: options.triggerEvent })
        return {
          changes: new Map([['sess-1/seen', deps.taskStorage.vars.get('sess-1/x')]]),
          events: [],
          prompts: [],
        }
      },
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'root', taskVersion: 1 }),
    ),
    RESULT.OK,
  )

  assert.deepEqual(seen, [{ value: 2, triggerEvent: 'sess-1/var:x' }])
  assert.equal(deps.taskStorage.vars.get('sess-1/seen'), 2)
  assert.equal(deps.taskStorage.updateVarsCalls.length, 2)

  const deleted = makeDispatcher()
  const deletedSeen = []
  deleted.taskStorage.seedVar('sess-1/x', 9)
  deleted.taskStorage.add(
    makeTask({
      taskId: 'root',
      action: () => ({
        changes: new Map([['sess-1/x', null]]),
        events: [],
        prompts: [],
      }),
    }),
  )
  deleted.taskStorage.add(
    makeTask({
      taskId: 'watch',
      triggerEvents: ['sess-1/var:x'],
      action: (options) => {
        deletedSeen.push({
          has: deleted.taskStorage.vars.has('sess-1/x'),
          triggerEvent: options.triggerEvent,
        })
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  await deleted.dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'root', taskVersion: 1 }),
  )
  assert.deepEqual(deletedSeen, [{ has: false, triggerEvent: 'sess-1/var:x' }])
})

test('B15 §14-8: 同一轮写同一变量后者覆盖、本轮读不到、每轮只 updateVars 一次', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.seedVar('sess-1/x', 1)
  deps.taskStorage.add(
    makeTask({
      taskId: 'a',
      triggerEvents: ['sess-1/e0'],
      action: () => ({
        changes: new Map([['sess-1/x', 2]]),
        events: ['sess-1/e1'],
        prompts: [],
      }),
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'b',
      triggerEvents: ['sess-1/e0'],
      action: () => ({
        changes: new Map([
          ['sess-1/x', 3],
          ['sess-1/y', deps.taskStorage.vars.get('sess-1/x')],
        ]),
        events: [],
        prompts: [],
      }),
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'd',
      triggerEvents: ['sess-1/e1'],
      action: () => ({
        changes: new Map([['sess-1/z', deps.taskStorage.vars.get('sess-1/x')]]),
        events: [],
        prompts: [],
      }),
    }),
  )

  await deps.dispatcher.executeTask({ rootEvent: 'sess-1/e0' })

  // 本轮任务看到的是旧快照：b 读到 x=1；下一轮 d 读到已应用的 x=3。
  assert.equal(deps.taskStorage.vars.get('sess-1/x'), 3)
  assert.equal(deps.taskStorage.vars.get('sess-1/y'), 1)
  assert.equal(deps.taskStorage.vars.get('sess-1/z'), 3)
  assert.equal(deps.taskStorage.updateVarsCalls.length, 2)
  assert.equal(deps.taskStorage.updateVarsCalls[0].get('sess-1/x'), 3)
  assert.equal(deps.taskStorage.updateVarsCalls[0].get('sess-1/y'), 1)
  assert.equal(deps.taskStorage.updateVarsCalls[1].get('sess-1/z'), 3)
})

test('B15 §14-9: waitFilter 候选在后续变量变更后于下一轮执行', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.seedVar('sess-1/x', 1)
  let waitedRuns = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 't',
      triggerEvents: ['sess-1/e0'],
      filter: () => deps.taskStorage.vars.get('sess-1/x') === 2,
      action: () => {
        waitedRuns += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'e',
      triggerEvents: ['sess-1/e0'],
      filter: true,
      action: () => ({
        changes: new Map([['sess-1/x', 2]]),
        events: [],
        prompts: [],
      }),
    }),
  )

  const result = await deps.dispatcher.executeTask({ rootEvent: 'sess-1/e0' })

  assert.equal(waitedRuns, 1)
  assert.equal(result.rounds, 3)
  assert.deepEqual(result.stats, { executed: 2, skipped: 0, delayed: 0, errors: 0 })
  assert.equal(deps.taskStorage.updateVarsCalls.length, 1)

  const tRecord = deps.runStore
    .recordsFor('sess-1')
    .find((record) => record.taskId === 't')
  assert.equal(tRecord.detail.round, 3)
  assert.equal(tRecord.result, 'executed')
})

test('B15 §14-10: maxRounds 超限提前结束、truncated=true、log error、不抛', async () => {
  const deps = makeDispatcher({ maxRounds: 3 })
  const order = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'a',
      triggerEvents: ['sess-1/e0'],
      action: () => {
        order.push('a')
        return { changes: new Map(), events: ['sess-1/e1'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'b',
      triggerEvents: ['sess-1/e1'],
      action: () => {
        order.push('b')
        return { changes: new Map(), events: ['sess-1/e2'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'c',
      triggerEvents: ['sess-1/e2'],
      action: () => {
        order.push('c')
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const result = await deps.dispatcher.executeTask({ rootEvent: 'sess-1/e0' })

  assert.deepEqual(order, ['a', 'b'])
  assert.equal(result.rounds, 3)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.stats, { executed: 2, skipped: 0, delayed: 0, errors: 0 })
  assert.match(deps.log.text('error'), /轮次/)
})

test('B15 §14-18: probe 只给根任务；事件派生任务 triggerEvent 正确且 probe 为 None', async () => {
  const deps = makeDispatcher()
  const probe = { kind: 'shell', ok: true, stdout: 'x', truncated: false, timedOut: false, durationMs: 1 }
  const seen = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'root',
      action: (options) => {
        seen.push({ who: 'root', probe: options.probe, triggerEvent: options.triggerEvent })
        return { changes: new Map(), events: ['sess-1/e1'], prompts: [] }
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'child',
      triggerEvents: ['sess-1/e1'],
      action: (options) => {
        seen.push({ who: 'child', probe: options.probe, triggerEvent: options.triggerEvent })
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  await deps.dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'root', taskVersion: 1, probe }),
  )

  assert.deepEqual(seen, [
    { who: 'root', probe, triggerEvent: null },
    { who: 'child', probe: null, triggerEvent: 'sess-1/e1' },
  ])
})

test('B15 §5.2: 事件分发无监听者 → 正常 no-op（rounds=1、stats 全 0）', async () => {
  const deps = makeDispatcher()
  const result = await deps.dispatcher.executeTask({ rootEvent: 'sess-1/nobody' })

  assert.equal(result.status, 'ok')
  assert.deepEqual(result.stats, { executed: 0, skipped: 0, delayed: 0, errors: 0 })
  assert.equal(result.rounds, 1)
  assert.equal(result.truncated, false)
  assert.equal(deps.actionExecutor.snapshotCalls.length, 1)
})

test('B15 §14-17: 动作抛错 → error 记录，其它任务继续，stats.errors 计数', async () => {
  const deps = makeDispatcher()
  const boom = new Error('boom')
  boom.code = 'expression-error'
  deps.taskStorage.add(
    makeTask({
      taskId: 'bad',
      triggerEvents: ['sess-1/e0'],
      action: () => {
        throw boom
      },
    }),
  )
  deps.taskStorage.add(
    makeTask({
      taskId: 'good',
      triggerEvents: ['sess-1/e0'],
      action: () => ({ changes: new Map([['sess-1/ok', true]]), events: [], prompts: [] }),
    }),
  )

  const result = await deps.dispatcher.executeTask({ rootEvent: 'sess-1/e0' })

  assert.equal(result.status, 'ok')
  assert.deepEqual(result.stats, { executed: 1, skipped: 0, delayed: 0, errors: 1 })

  const records = deps.runStore.recordsFor('sess-1')
  const badRecord = records.find((record) => record.taskId === 'bad')
  assert.equal(badRecord.result, 'error')
  assert.equal(badRecord.detail.error.code, 'expression-error')
  assert.equal(badRecord.detail.error.message, 'boom')
  assert.deepEqual(badRecord.detail.events, [])
  assert.equal(deps.taskStorage.vars.get('sess-1/ok'), true)
  assert.equal(deps.stateStore.getState('sess-1', 'bad'), undefined)
  assert.match(deps.log.text('error'), /bad/)
})

test('B15 §11.1: runTask 失败/记录写入是异步副作用，测试用 flushAsync 保证确定性', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1' }))

  await deps.dispatcher.handleTrigger(
    makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
  )
  await flushAsync()

  assert.equal(deps.runStore.allRecords().length, 1)
})
