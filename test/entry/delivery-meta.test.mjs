/**
 * P1 §9：B19 `sendPrompt` 来源元数据 —— 只按白名单写入 source。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createSessionDelivery } from '../../src/entry/delivery.js'
import { StoreError } from '../../src/core/errors.js'
import { makeHost } from './helpers.mjs'

/** 装配 delivery。 */
function makeDelivery() {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })
  return { h, delivery }
}

test('delivery-meta: 无 meta → source={kind:"trigger"}（旧行为不变）', async () => {
  const { h, delivery } = makeDelivery()
  await delivery.sendPrompt('sess-1', '你好', null, { framing: false })

  assert.deepEqual(h.messages[0], {
    content: [{ type: 'text', text: '你好' }],
    source: { kind: 'trigger' },
  })
  assert.equal(h.followups.length, 1)
  assert.deepEqual(h.flushes, [h.agent.session])
})

test('delivery-meta: 完整 meta → source 含全部白名单字段，firedAt 取整', async () => {
  const { h, delivery } = makeDelivery()
  await delivery.sendPrompt('sess-1', '喝水', {
    taskId: 'task-1',
    taskName: '喝水提醒',
    triggerType: 'after',
    firedAt: 1_700_000_123_456.9,
    isDelayWake: true,
  }, { framing: false })

  assert.deepEqual(h.messages[0].source, {
    kind: 'trigger',
    taskId: 'task-1',
    taskName: '喝水提醒',
    triggerType: 'after',
    firedAt: 1_700_000_123_456,
    isDelayWake: true,
  }, { framing: false })
})

test('delivery-meta: 非法字段被丢弃，未知键不进入 source', async () => {
  const { h, delivery } = makeDelivery()
  await delivery.sendPrompt('sess-1', 'x', {
    kind: 'hacked',
    taskId: '',
    taskName: 42,
    triggerType: '',
    firedAt: Number.NaN,
    isDelayWake: 'true',
    config: { secret: 1 },
    vars: { token: 'abc' },
  })

  assert.deepEqual(h.messages[0].source, { kind: 'trigger' })
})

test('delivery-meta: 部分合法字段只保留合法的', async () => {
  const { h, delivery } = makeDelivery()
  await delivery.sendPrompt('sess-1', 'x', {
    taskId: 'task-1',
    taskName: '',
    triggerType: 'cron',
    firedAt: 123,
    unknown: true,
  })

  assert.deepEqual(h.messages[0].source, {
    kind: 'trigger',
    taskId: 'task-1',
    triggerType: 'cron',
    firedAt: 123,
  })
})

test('delivery-meta: meta=null 允许；meta 非对象 → invalid-input 且不投递', async () => {
  const { h, delivery } = makeDelivery()
  await delivery.sendPrompt('sess-1', 'x', null)
  assert.deepEqual(h.messages[0].source, { kind: 'trigger' })

  class MetaClass {}
  for (const meta of ['x', 42, true, ['a'], new Date(), new MetaClass()]) {
    await assert.rejects(
      () => delivery.sendPrompt('sess-1', 'y', meta),
      (error) =>
        error instanceof StoreError
        && error.name === 'StoreError'
        && error.code === 'invalid-input',
    )
  }
  assert.equal(h.messages.length, 1, '非法 meta 不调用 createUserMessage')
  assert.equal(h.followups.length, 1, '非法 meta 不调用 followup')
})
