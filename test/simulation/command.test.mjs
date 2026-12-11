/**
 * B21 命令层：task.simulate 走 inbox 串行队列（阻塞消费者）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createInbox } from '../../src/inbox/index.js'
import { createCommandPipeline } from '../../src/lifecycle/commands.js'
import { OPT } from '../../src/contracts/index.js'
import { postCommand } from '../../src/tools/commands.js'

const NOOP_LOGGER = Object.freeze({
  debug() {},
  info() {},
  warn() {},
  error() {},
})

/**
 * @param {{ simulate: Function, ensureScope?: Function }} options
 */
function makePipeline(options) {
  return createCommandPipeline({
    ensureScope: options.ensureScope ?? (async () => ({})),
    simulate: options.simulate,
    logger: NOOP_LOGGER,
  })
}

test('B21 命令层：simulateTask 先 ensureScope，再委托 simulate', async () => {
  const scopes = []
  const calls = []
  const pipeline = makePipeline({
    ensureScope: async (sessionId) => {
      scopes.push(sessionId)
      return {}
    },
    simulate: async (request) => {
      calls.push(request)
      return { ok: true, simulationId: 'sim-1' }
    },
  })

  const result = await pipeline.simulateTask({
    sessionId: 's1',
    taskId: 't1',
    params: { probe: { ok: true } },
  })

  assert.deepEqual(scopes, ['s1'])
  assert.deepEqual(calls, [
    { sessionId: 's1', taskId: 't1', params: { probe: { ok: true } } },
  ])
  assert.equal(result.simulationId, 'sim-1')
})

test('B21 命令层：参数非法/未装配/模拟抛错 → 对应错误码', async () => {
  const pipeline = makePipeline({ simulate: async () => ({ ok: true }) })

  await assert.rejects(
    () => pipeline.simulateTask({ sessionId: 's1', taskId: '', params: {} }),
    (error) => error.code === 'invalid-input',
  )
  await assert.rejects(
    () => pipeline.simulateTask({ sessionId: 's1', taskId: 't1', params: [] }),
    (error) => error.code === 'invalid-input',
  )

  const unassembled = makePipeline({})
  await assert.rejects(
    () => unassembled.simulateTask({ sessionId: 's1', taskId: 't1', params: {} }),
    (error) => error.code === 'invalid-input',
  )

  const failing = makePipeline({
    simulate: async () => {
      const error = new Error('boom')
      Object.assign(error, { code: 'storage-error', name: 'StoreError' })
      throw error
    },
  })
  await assert.rejects(
    () => failing.simulateTask({ sessionId: 's1', taskId: 't1', params: {} }),
    (error) => error.code === 'storage-error',
  )
})

test('B21 阻塞消费者：模拟执行期间真实触发消息排队，模拟结束后才处理', async () => {
  const inbox = createInbox({ logger: NOOP_LOGGER })
  /** @type {string[]} */
  const order = []
  /** @type {() => void} */
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })

  const pipeline = makePipeline({
    simulate: async () => {
      order.push('simulate-start')
      await gate
      order.push('simulate-end')
      return { ok: true }
    },
  })

  inbox.register(OPT.COMMAND, async (message) => {
    try {
      const result = await pipeline.simulateTask(message.command)
      message.cb(null, result)
    } catch (error) {
      message.cb(error)
    }
  })
  inbox.register(OPT.TRIGGER, async () => {
    order.push('trigger')
  })

  const simulated = postCommand(inbox, {
    kind: 'task.simulate',
    sessionId: 's1',
    taskId: 't1',
    params: {},
  })
  // 让 inbox 先开始处理模拟命令，再投递真实触发消息。
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(order, ['simulate-start'])

  inbox.post({ opt: OPT.TRIGGER, taskId: 't2', taskVersion: 1 })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(order, ['simulate-start'], '真实触发必须等在模拟之后')

  release()
  await simulated
  await inbox.flush()

  assert.deepEqual(order, ['simulate-start', 'simulate-end', 'trigger'])
})
