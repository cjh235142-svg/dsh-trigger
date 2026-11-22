import test from 'node:test'
import assert from 'node:assert/strict'

import { RESULT } from '../../src/contracts/index.js'
import {
  flushAsync,
  makeDispatcher,
  makeSendTrigger,
  makeTask,
  makeTimer,
  makeTriggerMessage,
} from './helpers.mjs'

test('B15 §14-11: delayConfig → 排 delay 槽 + delayed 记录，不执行动作、不写状态', async () => {
  const deps = makeDispatcher()
  let actions = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 5000 },
      filter: true,
      action: () => {
        actions += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const dispatchResult = await deps.dispatcher.executeTask({
    rootTask: deps.taskStorage.getTaskById('task-1'),
    isSingleTask: true,
    triggerUtcTime: 1234,
  })
  assert.equal(dispatchResult.status, 'delayed')
  assert.deepEqual(dispatchResult.stats, { executed: 0, skipped: 0, delayed: 1, errors: 0 })
  assert.equal(dispatchResult.rounds, 1)
  assert.equal(dispatchResult.truncated, false)

  const result = await deps.dispatcher.handleTrigger(
    makeTriggerMessage({
      taskId: 'task-1',
      taskVersion: 1,
      triggerUtcTime: 1234,
      isSingleTask: true,
    }),
  )

  assert.equal(result, RESULT.DELAYED)
  assert.equal(actions, 0)
  assert.equal(deps.stateStore.getState('sess-1', 'task-1'), undefined)
  assert.equal(deps.deleteTask.calls.length, 0)
  assert.equal(deps.taskStorage.updateVarsCalls.length, 0)

  assert.deepEqual(deps.timer.inserts(), [
    { op: 'insert', taskId: 'task-1', slot: 'delay', at: 1_005_000 },
  ])

  const records = deps.runStore.recordsFor('sess-1')
  assert.equal(records.length, 1)
  assert.equal(records[0].result, 'delayed')
  assert.equal(records[0].detail.delayMs, 5000)
  assert.equal(records[0].detail.round, 1)
  assert.equal(records[0].detail.trigger.taskId, 'task-1')
})

test('B15 §9: timer.insert 抛错 → error 记录并 log（不静默丢）', async () => {
  const deps = makeDispatcher({
    timer: makeTimer({ insertError: new Error('timer exploded') }),
  })
  deps.taskStorage.add(makeTask({ taskId: 'task-1', delayConfig: { delayMs: 1000 } }))

  const result = await deps.dispatcher.executeTask({
    rootTask: deps.taskStorage.getTaskById('task-1'),
    triggerUtcTime: 1_000_000,
  })

  assert.equal(result.status, 'error')
  assert.deepEqual(result.stats, { executed: 0, skipped: 0, delayed: 0, errors: 1 })

  const record = deps.runStore.recordsFor('sess-1')[0]
  assert.equal(record.result, 'error')
  assert.equal(record.detail.error.message, 'timer exploded')
  assert.match(deps.log.text('error'), /task-1/)
})

test('B15 §14-11/§7.2: 延时唤醒消息形状正确，唤醒后复查并执行；不再二次延时', async () => {
  const deps = makeDispatcher()
  const filterCalls = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 5000 },
      filter: () => {
        filterCalls.push(deps.clock.now())
        return true
      },
      action: () => ({ changes: new Map([['sess-1/ran', true]]), events: [], prompts: [] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({
        taskId: 'task-1',
        taskVersion: 1,
        triggerUtcTime: 1234,
        isSingleTask: true,
      }),
    ),
    RESULT.DELAYED,
  )

  deps.clock.advance(5000)
  deps.timer.fire('task-1', 'delay')
  await flushAsync()

  assert.equal(deps.sendTrigger.messages.length, 1)
  const wakeMessage = deps.sendTrigger.messages[0]
  assert.deepEqual(wakeMessage, {
    opt: 'trigger',
    taskId: 'task-1',
    sessionId: 'sess-1',
    taskVersion: 1,
    triggerUtcTime: 1_005_000,
    isSingleTask: true,
    isDelayWake: true,
  })

  assert.equal(
    await deps.dispatcher.handleTrigger(wakeMessage),
    RESULT.OK,
  )

  assert.equal(deps.taskStorage.vars.get('sess-1/ran'), true)
  assert.equal(deps.timer.inserts().length, 1)
  assert.equal(filterCalls.length, 2)
  assert.deepEqual(deps.actionExecutor.snapshotCalls, [1234, 1_005_000])

  const records = deps.runStore.recordsFor('sess-1')
  assert.deepEqual(
    records.map((record) => record.result),
    ['delayed', 'executed'],
  )
  assert.equal(records[1].detail.trigger.isDelayWake, true)
  assert.equal(records[1].detail.trigger.triggerUtcTime, 1_005_000)

  assert.deepEqual(deps.deleteTask.calls, [{ sessionId: 'sess-1', taskId: 'task-1' }])
})

test('B15 §14-12: 延时唤醒复查失败 → skipped 记录、不执行、一次性收尾', async () => {
  const deps = makeDispatcher()
  let filterPass = true
  let actions = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 1000 },
      filter: () => filterPass,
      action: () => {
        actions += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )

  const message = makeTriggerMessage({
    taskId: 'task-1',
    taskVersion: 1,
    isSingleTask: true,
  })
  assert.equal(await deps.dispatcher.handleTrigger(message), RESULT.DELAYED)

  filterPass = false
  deps.timer.fire('task-1', 'delay')
  await flushAsync()

  assert.equal(
    await deps.dispatcher.handleTrigger(deps.sendTrigger.messages[0]),
    RESULT.SKIPPED,
  )
  assert.equal(actions, 0)
  assert.equal(deps.stateStore.getState('sess-1', 'task-1'), undefined)
  assert.deepEqual(deps.deleteTask.calls, [{ sessionId: 'sess-1', taskId: 'task-1' }])

  const records = deps.runStore.recordsFor('sess-1')
  assert.equal(records[records.length - 1].result, 'skipped')
  assert.equal(records[records.length - 1].detail.reason, 'filter')
})

test('B15 §14-13/§7.3: delay 在途二次触发 → DELAYED，不重复插槽、不重复记录', async () => {
  const deps = makeDispatcher()
  let actions = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 5000 },
      action: () => {
        actions += 1
        return { changes: new Map(), events: [], prompts: [] }
      },
    }),
  )
  const message = makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, isSingleTask: true })

  assert.equal(await deps.dispatcher.handleTrigger(message), RESULT.DELAYED)
  assert.equal(await deps.dispatcher.handleTrigger(message), RESULT.DELAYED)

  assert.equal(actions, 0)
  assert.equal(deps.timer.inserts().length, 1)
  assert.equal(deps.runStore.recordsFor('sess-1').length, 1)
})

test('B15 §6/§7.2: isDelayWake 时兜底 cancelDelay 且不再二次延时', async () => {
  const deps = makeDispatcher()
  let actions = 0
  const task = makeTask({
    taskId: 'task-1',
    delayConfig: { delayMs: 5000 },
    action: () => {
      actions += 1
      return { changes: new Map(), events: [], prompts: [] }
    },
  })
  deps.taskStorage.add(task)

  deps.timer.insert('task-1', 'delay', deps.clock.now() + 5000, () => {})

  const result = await deps.dispatcher.executeTask({
    rootTask: task,
    isDelayWake: true,
    triggerUtcTime: 1_000_000,
  })

  assert.equal(result.status, 'ok')
  assert.equal(actions, 1)
  assert.equal(deps.timer.has('task-1', 'delay'), false)
  assert.equal(deps.timer.inserts().length, 1); // 仅测试手动插入的那次
  assert.equal(deps.runStore.recordsFor('sess-1')[0].detail.trigger.isDelayWake, true)
})

test('B15 §3.2/§7.1: limit 在延时前与唤醒时各判一次（唤醒时额度已用完 → skipped）', async () => {
  const deps = makeDispatcher()
  const task = makeTask({
    taskId: 'task-1',
    delayConfig: { delayMs: 1000 },
    limitConfig: { maxPerDay: 1 },
    state: () => deps.stateStore.getState('sess-1', 'task-1'),
    action: () => ({ changes: new Map(), events: [], prompts: [] }),
  })
  deps.taskStorage.add(task)

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.DELAYED,
  )

  // 延时期间额度被其他触发用掉。
  deps.stateStore.seed('sess-1', 'task-1', {
    executedToday: 1,
    executedTotal: 1,
    lastActionTime: 1,
  })

  deps.timer.fire('task-1', 'delay')
  await flushAsync()

  assert.equal(
    await deps.dispatcher.handleTrigger(deps.sendTrigger.messages[0]),
    RESULT.SKIPPED,
  )
  const last = deps.runStore.recordsFor('sess-1').at(-1)
  assert.equal(last.result, 'skipped')
  assert.equal(last.detail.reason, 'limit-daily')
  assert.equal(deps.actionExecutor.actionCalls.length, 0)
})

test('B15 §3.3: 运行期 delayMs 非法 → 无延时 + warn，按正常任务执行', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 0 },
      action: () => ({ changes: new Map([['sess-1/ran', true]]), events: [], prompts: [] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.OK,
  )
  assert.equal(deps.timer.inserts().length, 0)
  assert.equal(deps.taskStorage.vars.get('sess-1/ran'), true)
  assert.equal(deps.runStore.recordsFor('sess-1')[0].result, 'executed')
  assert.match(deps.log.text('warn'), /delayConfig/)
  assert.match(deps.log.text('warn'), /task-1/)
})

test('F1/§7.2: 唤醒消息携带原触发 probe，唤醒复查 filter 可读 probe.ok 并执行', async () => {
  const deps = makeDispatcher()
  const probe = {
    kind: 'shell',
    ok: true,
    stdout: 'up',
    truncated: false,
    timedOut: false,
    durationMs: 3,
  }
  const filterProbes = []
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 1000 },
      filter: (options) => {
        filterProbes.push(options.probe)
        return options.probe?.ok === true
      },
      action: () => ({ changes: new Map([['sess-1/ran', true]]), events: [], prompts: [] }),
    }),
  )

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, probe }),
    ),
    RESULT.DELAYED,
  )

  deps.clock.advance(1000)
  deps.timer.fire('task-1', 'delay')
  await flushAsync()

  const wakeMessage = deps.sendTrigger.messages[0]
  assert.deepEqual(wakeMessage.probe, probe)

  assert.equal(await deps.dispatcher.handleTrigger(wakeMessage), RESULT.OK)

  // 延时前 filter 一次、唤醒复查一次，两次都能读到原触发的 probe。
  assert.deepEqual(filterProbes, [probe, probe])
  assert.equal(deps.taskStorage.vars.get('sess-1/ran'), true)
  assert.deepEqual(
    deps.runStore.recordsFor('sess-1').map((record) => record.result),
    ['delayed', 'executed'],
  )
})

test('F1/§7.2: 无 probe 时唤醒消息不带 probe 字段', async () => {
  const deps = makeDispatcher()
  deps.taskStorage.add(makeTask({ taskId: 'task-1', delayConfig: { delayMs: 1000 } }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1 }),
    ),
    RESULT.DELAYED,
  )

  deps.timer.fire('task-1', 'delay')
  await flushAsync()

  assert.equal('probe' in deps.sendTrigger.messages[0], false)
})

test('F3/§7.3: delay 在途优先于 filter —— 二次触发即使 filter 会失败也仍 delayed、不写记录、不收尾', async () => {
  const deps = makeDispatcher()
  let filterPass = true
  let filterCalls = 0
  deps.taskStorage.add(
    makeTask({
      taskId: 'task-1',
      delayConfig: { delayMs: 5000 },
      filter: () => {
        filterCalls += 1
        return filterPass
      },
      action: () => ({ changes: new Map(), events: [], prompts: [] }),
    }),
  )
  const message = makeTriggerMessage({
    taskId: 'task-1',
    taskVersion: 1,
    isSingleTask: true,
  })

  assert.equal(await deps.dispatcher.handleTrigger(message), RESULT.DELAYED)
  assert.equal(filterCalls, 1)

  // 第二次触发时 filter 求值会失败；在途检查在 filter 之前，所以结果仍是 delayed。
  filterPass = false
  assert.equal(await deps.dispatcher.handleTrigger(message), RESULT.DELAYED)

  assert.equal(filterCalls, 1, '在途丢弃不应求值 filter')
  assert.equal(deps.timer.inserts().length, 1)
  assert.equal(deps.runStore.recordsFor('sess-1').length, 1)
  assert.equal(deps.deleteTask.calls.length, 0, 'delayed 终态不提前收尾')
})

test('F6/§7.2/§9: 延时唤醒 sendTrigger 抛错 → 不抛、log 保留（一次性任务可能滞留）', async () => {
  const sendTrigger = makeSendTrigger({ fail: true, error: new Error('inbox closed') })
  const deps = makeDispatcher({ sendTrigger: sendTrigger.sendTrigger })
  deps.taskStorage.add(makeTask({ taskId: 'task-1', delayConfig: { delayMs: 1000 } }))

  assert.equal(
    await deps.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: 1, isSingleTask: true }),
    ),
    RESULT.DELAYED,
  )

  assert.doesNotThrow(() => deps.timer.fire('task-1', 'delay'))
  const logText = deps.log.text('error')
  assert.match(logText, /延时唤醒消息投递失败/)
  assert.match(logText, /task-1/)
  assert.match(logText, /inbox closed/)
  assert.equal(sendTrigger.messages.length, 1, '投递尝试已记录后才抛错')
})
