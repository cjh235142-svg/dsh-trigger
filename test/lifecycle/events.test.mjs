/**
 * P1 §7.1：B16 变更微事件中心 `createChangeBus`。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { createChangeBus } from '../../src/lifecycle/events.js'
import { makeLogger } from './helpers.mjs'

test('events: 订阅 / 取消 / 多订阅都能收到同一份变更', () => {
  const bus = createChangeBus()
  const a = []
  const b = []
  const offA = bus.on((change) => a.push(change))
  bus.on((change) => b.push(change))

  assert.equal(bus.listenerCount, 2)
  bus.emit({ sessionId: 's1', taskId: 't1', reason: 'created', version: 1 })
  assert.equal(a.length, 1)
  assert.equal(b.length, 1)

  offA()
  offA() // 幂等
  assert.equal(bus.listenerCount, 1)
  bus.emit({ sessionId: 's1', taskId: 't1', reason: 'updated', version: 2 })
  assert.equal(a.length, 1)
  assert.equal(b.length, 2)
})

test('events: emit 传冻结浅拷贝，监听器改动不影响其它订阅者', () => {
  const bus = createChangeBus()
  const seen = []
  bus.on((change) => {
    assert.equal(Object.isFrozen(change), true)
    try {
      change.reason = 'deleted'
    } catch {
      // 严格模式写入冻结对象会抛 TypeError；这里只关心隔离。
    }
  })
  bus.on((change) => seen.push(change))

  const source = { sessionId: 's1', taskId: 't1', reason: 'created', version: 1 }
  bus.emit(source)
  assert.deepEqual(seen, [{ sessionId: 's1', taskId: 't1', reason: 'created', version: 1 }])
  assert.equal(source.reason, 'created', '不得改动调用方对象')
})

test('events: 监听器抛错被隔离（只 log warn，继续后续监听器）', () => {
  const { logger, warnings } = makeLogger()
  const bus = createChangeBus({ logger })
  const seen = []
  bus.on(() => {
    throw new Error('监听器爆炸')
  })
  bus.on((change) => seen.push(change.reason))

  assert.doesNotThrow(() => bus.emit({ sessionId: null, taskId: null, reason: 'session' }))
  assert.deepEqual(seen, ['session'])
  assert.equal(warnings().length, 1)
  assert.match(String(warnings()[0].args[0]), /onChanged/)
})

test('events: emit 忽略非对象，且永不向外抛错', () => {
  const bus = createChangeBus()
  const seen = []
  bus.on((change) => seen.push(change))
  for (const value of [null, undefined, 42, 'x', [], true]) {
    assert.doesNotThrow(() => bus.emit(value))
  }
  assert.deepEqual(seen, [])
})

test('events: close 后不再回调，on 返回 no-op；close 幂等', () => {
  const bus = createChangeBus()
  const seen = []
  const off = bus.on((change) => seen.push(change))
  bus.emit({ sessionId: null, taskId: null, reason: 'restored' })
  assert.equal(seen.length, 1)

  bus.close()
  bus.close()
  assert.equal(bus.listenerCount, 0)
  bus.emit({ sessionId: null, taskId: null, reason: 'restored' })
  assert.equal(seen.length, 1)

  const noop = bus.on(() => seen.push('late'))
  assert.equal(typeof noop, 'function')
  assert.doesNotThrow(() => noop())
  assert.equal(bus.listenerCount, 0)
  off()
  assert.equal(seen.length, 1)
})

test('events: 非法 listener → invalid-input', () => {
  const bus = createChangeBus()
  for (const value of [null, undefined, 42, 'x', {}]) {
    assert.throws(
      () => bus.on(value),
      (error) =>
        error instanceof StoreError
        && error.name === 'StoreError'
        && error.code === 'invalid-input',
    )
  }
})
