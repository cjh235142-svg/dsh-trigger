/**
 * P1 §5.2：B15 投递 meta —— deliverPrompts 给 sendPrompt 传白名单元数据。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  makeActionExecutor,
  makeClock,
  makeDelivery,
  makeDispatcher,
  makeTask,
  makeTriggerMessage,
} from './helpers.mjs'

/** 装配一个会产出 prompts 的任务并触发一次。 */
async function runWithPrompts({
  prompts = ['甲', '乙'],
  taskOptions = {},
  delivery = makeDelivery(),
  messageOptions = {},
  clock = makeClock(1_000_000),
} = {}) {
  const actionExecutor = makeActionExecutor()
  actionExecutor.runAction = () => ({ value: undefined, changes: new Map(), events: [], prompts })

  const h = makeDispatcher({ actionExecutor, delivery, clock })
  const task = makeTask({
    taskId: 'task-1',
    name: '喝水提醒',
    triggerType: 'after',
    action: () => ({}),
    ...taskOptions,
  })
  h.taskStorage.add(task)

  const result = await h.dispatcher.handleTrigger(
    makeTriggerMessage({
      taskId: 'task-1',
      taskVersion: task.version,
      triggerUtcTime: 1_700_000_123_456,
      ...messageOptions,
    }),
  )
  return { ...h, task, result }
}

test('deliverPrompts: 每条 prompt 都收到第三参 meta（firedAt 取 triggerUtcTime）', async () => {
  const delivery = makeDelivery()
  const h = await runWithPrompts({ delivery })

  assert.equal(h.result, 'ok')
  assert.deepEqual(
    h.delivery.calls.map((call) => call.prompt),
    ['甲', '乙'],
  )

  const expectedMeta = {
    taskId: 'task-1',
    taskName: '喝水提醒',
    triggerType: 'after',
    firedAt: 1_700_000_123_456,
    isDelayWake: false,
  }
  assert.deepEqual(h.delivery.calls[0].meta, expectedMeta)
  assert.deepEqual(h.delivery.calls[1].meta, expectedMeta)
  assert.equal(h.delivery.calls[0].meta, h.delivery.calls[1].meta, '同一份 meta');
})

test('deliverPrompts: 无 name 时 meta 不含 taskName；只传白名单字段', async () => {
  const delivery = makeDelivery()
  const h = await runWithPrompts({
    delivery,
    taskOptions: { name: undefined },
  })

  const [call] = h.delivery.calls
  assert.equal(Object.hasOwn(call.meta, 'taskName'), false)
  assert.deepEqual(Object.keys(call.meta).sort(), [
    'firedAt',
    'isDelayWake',
    'taskId',
    'triggerType',
  ])
})

test('deliverPrompts: delay 唤醒 meta.isDelayWake=true', async () => {
  const delivery = makeDelivery()
  const h = await runWithPrompts({
    delivery,
    taskOptions: { delayConfig: { delayMs: 60_000 } },
    messageOptions: { isDelayWake: true, triggerUtcTime: 1_700_000_999_000 },
  })

  assert.equal(h.result, 'ok')
  assert.equal(h.delivery.calls.length, 2)
  assert.equal(h.delivery.calls[0].meta.isDelayWake, true)
  assert.equal(h.delivery.calls[0].meta.firedAt, 1_700_000_999_000)
})

test('deliverPrompts: 没有 triggerUtcTime 时 firedAt 回退到 clock.now()', async () => {
  const clock = makeClock(7_777)
  const delivery = makeDelivery()
  const actionExecutor = makeActionExecutor()
  actionExecutor.runAction = () => ({
    value: undefined,
    changes: new Map(),
    events: [],
    prompts: ['x'],
  })
  const h = makeDispatcher({ delivery, clock, actionExecutor })
  const task = makeTask({ taskId: 'task-1', name: '任务', action: () => ({}) })
  h.taskStorage.add(task)

  await h.dispatcher.handleTrigger({ opt: 'trigger', taskId: 'task-1', taskVersion: task.version })

  assert.equal(h.delivery.calls[0].meta.firedAt, 7_777)
})

test('deliverPrompts: 单条失败只 log，后续 prompt 继续交付', async () => {
  const delivery = makeDelivery({
    failOn: (sessionId, prompt) => prompt === '甲' && new Error('第一条失败'),
  })
  const h = await runWithPrompts({ delivery, prompts: ['甲', '乙'] })

  assert.equal(h.result, 'ok')
  assert.equal(h.delivery.calls.length, 2)
  assert.deepEqual(
    h.delivery.calls.map((call) => call.prompt),
    ['甲', '乙'],
  )
  assert.ok(
    h.log.errors().some((entry) => String(entry.args[0]).includes('提示词交付失败')),
  )
})
