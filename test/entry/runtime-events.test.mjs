/**
 * P1 §8.2：B19 wire 接线 —— lifecycle/dispatcher 变更经合并后 emit `trigger/changed`。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { createChangeBus } from '../../src/lifecycle/events.js'
import { createRuntime } from '../../src/entry/wire.js'
import { makeFakeModules, makeHost } from './helpers.mjs'

/** 装配带 emit 记录的运行时。 */
async function makeRuntime() {
  const f = makeFakeModules()
  const h = makeHost()
  const emitted = []
  h.host.emit = (eventName, payload) => emitted.push([eventName, payload])
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })
  return { f, h, runtime, emitted }
}

test('runtime-events: lifecycle.onChanged 已订阅；变更合并后 emit trigger/changed', async () => {
  const { f, runtime, emitted } = await makeRuntime()
  assert.equal(f.changeListeners.length, 1, 'wire 只应订阅一次')

  f.changeListeners[0]({ sessionId: 'sess-1', taskId: 'task-1', reason: 'created', version: 1 })
  f.changeListeners[0]({ sessionId: null, taskId: null, reason: 'restored' })
  f.changeListeners[0]({ sessionId: 'sess-1', taskId: 'task-1', reason: 'updated', version: 2 })
  assert.deepEqual(emitted, [], '窗口内不立即 emit')

  runtime.changes.flush()
  assert.deepEqual(emitted, [
    ['trigger/changed', { sessions: ['global', 'sess-1'], kinds: ['tasks'] }],
  ])

  // reason → kind 映射：var → variables；session → session。
  emitted.length = 0
  f.changeListeners[0]({ sessionId: 'sess-1', taskId: null, reason: 'var' })
  f.changeListeners[0]({ sessionId: 'sess-2', taskId: null, reason: 'session' })
  runtime.changes.flush()
  assert.deepEqual(emitted, [
    ['trigger/changed', { sessions: ['sess-1', 'sess-2'], kinds: ['session', 'variables'] }],
  ])
  await runtime.close()
})

test('runtime-events: dispatcher onRecord → kind records', async () => {
  const { f, runtime, emitted } = await makeRuntime()
  const onRecord = f.factoryOptions.createDispatcher.onRecord
  assert.equal(typeof onRecord, 'function')

  onRecord({ sessionId: 'sess-1', taskId: 'task-1', result: 'executed', time: 123 })
  runtime.changes.flush()
  assert.deepEqual(emitted, [
    ['trigger/changed', { sessions: ['sess-1'], kinds: ['records'] }],
  ])
  await runtime.close()
})

test('runtime-events: 真实 B16 change bus → wire 订阅 → trigger/changed（装配顺序）', async () => {
  // 更接近装配的链路：fake lifecycle 用真实 createChangeBus emit ChangeEvent，
  // wire 的 lifecycle.onChanged → changes.notify → flush 产生 trigger/changed。
  // 真实 B16（inbox/命令管线/startup 恢复）→ wire 的全链路留待 P2 Remote 合约测试。
  const f = makeFakeModules()
  const h = makeHost()
  const emitted = []
  h.host.emit = (eventName, payload) => emitted.push([eventName, payload])

  const bus = createChangeBus()
  const order = []
  let subscribedBeforeStart = false
  const lifecycle = {
    async handleCommand(command) {
      bus.emit({
        sessionId: command.sessionId ?? null,
        taskId: 'task-1',
        reason: command.reason,
        version: 1,
      })
      return {}
    },
    onChanged(listener) {
      order.push('onChanged')
      return bus.on(listener)
    },
    async start() {
      order.push('start')
      subscribedBeforeStart = bus.listenerCount > 0
    },
    async close() {
      order.push('close')
      bus.close()
    },
    async deleteTask() {},
    async ensureScope() {
      return {}
    },
  }

  const runtime = await createRuntime({
    host: h.host,
    rawConfig: {},
    modules: { ...f.modules, createLifecycle: () => lifecycle },
  })

  // 顺序：先订阅 onChanged，再 start（否则启动恢复期间的变更会丢）。
  assert.deepEqual(order.slice(0, 2), ['onChanged', 'start'])
  assert.equal(subscribedBeforeStart, true, 'wire 必须在 lifecycle.start() 之前订阅 onChanged')
  assert.equal(bus.listenerCount, 1, 'wire 只应订阅一次')
  assert.equal(runtime.lifecycle, lifecycle)

  await lifecycle.handleCommand({ kind: 'task.create', sessionId: 'sess-1', reason: 'created' })
  assert.deepEqual(emitted, [], '合并窗口内不立即 emit')
  runtime.changes.flush()
  assert.deepEqual(emitted, [
    ['trigger/changed', { sessions: ['sess-1'], kinds: ['tasks'] }],
  ])

  // 全局 + 变量变更走同一合并窗口。
  emitted.length = 0
  await lifecycle.handleCommand({ kind: 'var.set', sessionId: null, reason: 'var' })
  runtime.changes.flush()
  assert.deepEqual(emitted, [
    ['trigger/changed', { sessions: ['global'], kinds: ['variables'] }],
  ])

  await runtime.close()
  assert.deepEqual(order, ['onChanged', 'start', 'close'])
  assert.equal(bus.listenerCount, 0, '关闭后订阅已释放')
})

test('runtime-events: 未知 reason 不发通知', async () => {
  const { f, runtime, emitted } = await makeRuntime()
  f.changeListeners[0]({ sessionId: 'sess-1', taskId: null, reason: 'unknown' })
  runtime.changes.flush()
  assert.deepEqual(emitted, [])
  await runtime.close()
})

test('runtime-events: 关闭后不再 emit；runtime.changes 是调试句柄', async () => {
  const { f, runtime, emitted } = await makeRuntime()
  assert.equal(typeof runtime.changes.notify, 'function')
  assert.equal(typeof runtime.changes.flush, 'function')
  assert.equal(typeof runtime.changes.close, 'function')

  await runtime.close()
  f.changeListeners[0]({ sessionId: 'sess-1', taskId: 'task-1', reason: 'created', version: 1 })
  runtime.changes.flush()
  assert.deepEqual(emitted, [])
})

test('runtime-events: host.emit 缺失时不崩溃（debug 记录并 no-op）', async () => {
  const f = makeFakeModules()
  const h = makeHost()
  assert.equal(h.host.emit, undefined)
  const runtime = await createRuntime({ host: h.host, rawConfig: {}, modules: f.modules })

  assert.doesNotThrow(() => {
    f.changeListeners[0]({ sessionId: null, taskId: null, reason: 'created' })
    runtime.changes.flush()
  })
  await runtime.close()
})

test('runtime-events: 非法 host.emit → invalid-input（不创建任何模块）', async () => {
  for (const emit of ['not-a-function', null, 42, {}]) {
    const f = makeFakeModules()
    const h = makeHost()
    h.host.emit = emit

    await assert.rejects(
      () => createRuntime({ host: h.host, rawConfig: {}, modules: f.modules }),
      (error) =>
        error instanceof StoreError
        && error.name === 'StoreError'
        && error.code === 'invalid-input',
      `emit=${String(emit)} 应被拒绝`,
    )
    assert.deepEqual(f.log, [])
  }
})
