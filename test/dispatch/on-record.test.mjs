/**
 * P1 §5.1：B15 `onRecord` —— 执行记录入队后同步通知，异常只 log。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import {
  flushAsync,
  makeClock,
  makeDispatcher,
  makeRunStore,
  makeStateStore,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

/** 断言错误是 StoreError('invalid-input')。 */
function assertInvalidInput(fn) {
  assert.throws(
    fn,
    (error) =>
      error instanceof StoreError
      && error.name === 'StoreError'
      && error.code === 'invalid-input',
  )
}

/** 创建带 onRecord 记录的 dispatcher 与一个任务。 */
function makeHarness(taskOptions = {}, dispatcherOptions = {}) {
  const records = []
  const h = makeDispatcher({
    ...dispatcherOptions,
    onRecord: (info) => records.push(info),
  })
  const task = makeTask({ taskId: 'task-1', ...taskOptions })
  h.taskStorage.add(task)
  return { ...h, task, records }
}

/** 触发一次根任务。 */
function fire(h, overrides = {}) {
  return h.dispatcher.handleTrigger(
    makeTriggerMessage({
      taskId: h.task.taskId,
      taskVersion: h.task.version,
      triggerUtcTime: 1_000_000,
      ...overrides,
    }),
  )
}

test('onRecord: 成功执行 → 一次 executed，time 取假时钟 now', async () => {
  const h = makeHarness()
  const result = await fire(h)

  assert.equal(result, 'ok')
  assert.deepEqual(h.records, [
    { sessionId: 'sess-1', taskId: 'task-1', result: 'executed', time: 1_000_000 },
  ])
})

test('onRecord: skipped / delayed / error 各通知一次且 result 对应', async () => {
  const skipped = makeHarness({ filter: { value: false } })
  assert.equal(await fire(skipped), 'skipped')
  assert.deepEqual(skipped.records.map((item) => item.result), ['skipped'])

  const delayed = makeHarness({ delayConfig: { delayMs: 60_000 } })
  assert.equal(await fire(delayed), 'delayed')
  assert.deepEqual(delayed.records.map((item) => item.result), ['delayed'])

  const failed = makeHarness({
    action: () => {
      throw new Error('动作爆炸')
    },
  })
  assert.equal(await fire(failed), 'ok')
  assert.deepEqual(failed.records.map((item) => item.result), ['error'])
})

test('onRecord: 状态写入失败不影响记录通知', async () => {
  const h = makeHarness({}, { stateStore: makeStateStore({ failOpen: true }) })
  assert.equal(await fire(h), 'ok')
  assert.deepEqual(h.records.map((item) => item.result), ['executed'])
  assert.ok(h.log.errors().length >= 1)
})

test('onRecord: append reject 已入队一次，仍只通知一次（不重试）', async () => {
  const h = makeHarness({}, { runStore: makeRunStore({ failAppend: true }) })
  assert.equal(await fire(h), 'ok')
  await flushAsync()

  assert.equal(h.records.length, 1)
  assert.equal(h.records[0].result, 'executed')
  assert.ok(h.log.errors().some((entry) => String(entry.args[0]).includes('执行记录写入失败')))
})

test('onRecord: 回调抛错 → 分发结果不变、后续任务继续、只 log', async () => {
  let calls = 0
  const h = makeDispatcher({
    onRecord: () => {
      calls += 1
      throw new Error('监听器爆炸')
    },
  })
  const first = makeTask({ taskId: 'task-1' })
  const second = makeTask({ taskId: 'task-2' })
  h.taskStorage.add(first)
  h.taskStorage.add(second)

  assert.equal(
    await h.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: first.version }),
    ),
    'ok',
  )
  assert.equal(
    await h.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-2', taskVersion: second.version }),
    ),
    'ok',
  )

  assert.equal(calls, 2)
  assert.equal(h.runStore.allRecords().length, 2, '记录仍写盘')
  assert.ok(
    h.log.warnings().filter((entry) => String(entry.args[0]).includes('onRecord')).length >= 2,
  )
})

test('onRecord: 非函数 → createDispatcher 抛 invalid-input；省略/null 允许', async () => {
  assertInvalidInput(() => makeDispatcher({ onRecord: 'nope' }))
  assertInvalidInput(() => makeDispatcher({ onRecord: 42 }))

  const h = makeDispatcher({ onRecord: null })
  const task = makeTask({ taskId: 'task-1' })
  h.taskStorage.add(task)
  assert.equal(
    await h.dispatcher.handleTrigger(
      makeTriggerMessage({ taskId: 'task-1', taskVersion: task.version }),
    ),
    'ok',
  )
})

test('onRecord: time 取注入时钟（可推进）', async () => {
  const clock = makeClock(5_000)
  const h = makeHarness({}, { clock })
  clock.set(9_999)
  await fire(h)
  assert.equal(h.records[0].time, 9_999)
})
