/**
 * B19 §12-2：SessionDelivery —— agent 查找、消息载荷、followup/flush、flush 降级。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createSessionDelivery } from '../../src/entry/delivery.js'
import { StoreError } from '../../src/core/errors.js'
import { makeHost } from './helpers.mjs'

test('§12-2: agent 不存在 → StoreError(not-found)，不构造消息', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await assert.rejects(
    () => delivery.sendPrompt('missing-session', '你好'),
    (error) => error instanceof StoreError && error.code === 'not-found',
  )
  assert.equal(h.messages.length, 0)
  assert.equal(h.followups.length, 0)
  assert.equal(h.flushes.length, 0)
})

test('§12-2: 正常交付 → createUserMessage 载荷 + followup + flush', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '提醒我喝水')

  assert.deepEqual(h.messages, [
    {
      content: [{ type: 'text', text: '提醒我喝水' }],
      source: { kind: 'trigger' },
    },
  ])
  assert.equal(h.followups.length, 1)
  assert.deepEqual(h.followups[0].content, [{ type: 'text', text: '提醒我喝水' }])
  assert.deepEqual(h.flushes, [h.agent.session])
  assert.equal(h.warnings.length, 0)
})

test('§12-2: flush 抛错只 log warn，交付仍成功', async () => {
  const boom = new Error('disk full')
  const h = makeHost()
  h.host.sessions.flush = async () => {
    throw boom
  }
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '继续')
  assert.equal(h.followups.length, 1)
  assert.equal(h.warnings().length, 1)
  assert.match(String(h.warnings()[0].args.join(' ')), /flush|落盘|持久化/)
})

test('§12-2: sessions.flush 缺省时跳过且不报错', async () => {
  const h = makeHost({ sessions: { list: () => [] } })
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '无 flush')
  assert.equal(h.followups.length, 1)
})
