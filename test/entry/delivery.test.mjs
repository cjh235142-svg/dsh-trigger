/**
 * B19 §12-2：SessionDelivery —— agent 查找、消息载荷、followup/flush、flush 降级。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DELIVERY_FRAMING_HEADER,
  DELIVERY_FRAMING_ORIGIN,
  createSessionDelivery,
  framePrompt,
} from '../../src/entry/delivery.js'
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

test('交付围栏（默认开启）：标题 + 来源说明 + prompt_json 正文', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '提醒我喝水')

  const framed = [DELIVERY_FRAMING_HEADER, DELIVERY_FRAMING_ORIGIN, 'prompt_json: "提醒我喝水"'].join('\n')
  assert.deepEqual(h.messages, [
    {
      content: [{ type: 'text', text: framed }],
      source: { kind: 'trigger' },
    },
  ])
  assert.equal(h.followups.length, 1)
  assert.deepEqual(h.followups[0].content, [{ type: 'text', text: framed }])
  assert.deepEqual(h.flushes, [h.agent.session])
  assert.equal(h.warnings.length, 0)
})

test('交付围栏：写入任务名/ID/触发类型/触发时间/延迟唤醒（JSON 转义）', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '第一行\n第二行 "引号"', {
    taskId: 'task-1',
    taskName: '喝水提醒',
    triggerType: 'after',
    firedAt: 1_700_000_000_000,
    isDelayWake: true,
  })

  const text = h.followups[0].content[0].text
  const lines = text.split('\n')
  assert.equal(lines[0], DELIVERY_FRAMING_HEADER)
  assert.equal(lines[1], DELIVERY_FRAMING_ORIGIN)
  assert.equal(lines[2], 'task_id_json: "task-1"')
  assert.equal(lines[3], 'task_name_json: "喝水提醒"')
  assert.equal(lines[4], 'trigger_type: "after"')
  assert.equal(lines[5], 'fired_at: "2023-11-14T22:13:20.000Z"')
  assert.equal(lines[6], 'delay_wake: true')
  assert.equal(lines[7], 'prompt_json: "第一行\\n第二行 \\"引号\\""')
})

test('交付围栏可关闭（framing:false）→ 原文投递', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await delivery.sendPrompt('sess-1', '原文', { taskId: 'task-1' }, { framing: false })
  assert.deepEqual(h.followups[0].content, [{ type: 'text', text: '原文' }])

  // 显式 framing:true 与缺省一致。
  await delivery.sendPrompt('sess-1', '包住', null, { framing: true })
  assert.equal(h.followups[1].content[0].text.startsWith(DELIVERY_FRAMING_HEADER), true)
})

test('交付围栏：options 形状校验（非对象 / framing 非 boolean）', async () => {
  const h = makeHost()
  const delivery = createSessionDelivery({
    agents: h.host.agents,
    sessions: h.host.sessions,
    createUserMessage: h.host.createUserMessage,
    logger: h.logger,
  })

  await assert.rejects(
    () => delivery.sendPrompt('sess-1', 'x', null, 'no'),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  )
  await assert.rejects(
    () => delivery.sendPrompt('sess-1', 'x', null, { framing: 'yes' }),
    (error) => error instanceof StoreError && error.code === 'invalid-input',
  )
  assert.equal(h.messages.length, 0)
})

test('framePrompt 对换行/引号做 JSON 转义（围栏边界不被破坏）', () => {
  const text = framePrompt('a\nb "q"', { taskId: 't-1' })
  assert.equal(text.includes('prompt_json: "a\\nb \\"q\\""'), true)
  assert.equal(text.split('prompt_json: ').length, 2)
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
