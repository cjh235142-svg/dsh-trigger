/**
 * B19 §12-3/4/8：宿主事件适配、会话列表、tools/pre-execute 注册器降级。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createHostEvents,
  createListHostSessions,
  createPreExecuteRegistrar,
} from '../../src/entry/host-bridge.js'
import { makeLogger } from './helpers.mjs'

/**
 * 可记录 ctx.on 的最小宿主。
 *
 * @param {{ off?: unknown, onImpl?: Function }} [options]
 */
function makeBridgeHost(options = {}) {
  const { logger, warnings, errors } = makeLogger()
  const calls = []
  const host = {
    logger,
    on(event, handler) {
      calls.push({ event, handler })
      if (options.onImpl) {
        return options.onImpl(event, handler)
      }
      return typeof options.off === 'function' ? options.off : () => {}
    },
  }
  return { host, calls, logger, warnings, errors }
}

test('§12-3: session/disposed 的 Session payload → { sessionId }', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  const off = events.subscribe('session/disposed', (payload) => seen.push(payload))

  assert.equal(b.calls[0].event, 'session/disposed')
  b.calls[0].handler({ id: 'sess-1', cwd: '/tmp' })
  assert.deepEqual(seen, [{ sessionId: 'sess-1' }])
  assert.equal(typeof off, 'function')
})

test('§12-3: agent/error payload → { sessionId, error }', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  events.subscribe('agent/error', (payload) => seen.push(payload))

  const error = new Error('model failed')
  b.calls[0].handler({ agent: { session: { id: 'sess-2' } }, turn: 1, step: 2, error })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].sessionId, 'sess-2')
  assert.equal(seen[0].error, error)
})

test('§12-3: 其它宿主事件 payload 原样转发', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  events.subscribe('workspace/changed', (payload) => seen.push(payload))

  const payload = { workspaceId: 'w-1', nested: { value: 1 } }
  b.calls[0].handler(payload)
  assert.equal(seen.length, 1)
  assert.equal(seen[0], payload)
})

test('§12-3: session/event 双参数 → { sessionId, session, event }', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  events.subscribe('session/event', (payload) => seen.push(payload))

  const session = { id: 'sess-3' }
  const event = { type: 'user/message', data: { role: 'user' } }
  b.calls[0].handler(session, event)
  assert.deepEqual(seen, [{ sessionId: 'sess-3', session, event }])
})

test('§12-3: session/event 缺 session.id/event 时 log 并丢弃', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  events.subscribe('session/event', (payload) => seen.push(payload))

  assert.doesNotThrow(() => b.calls[0].handler({}, {}))
  assert.deepEqual(seen, [])
  assert.ok(b.warnings().length >= 1)
})

test('§12-3: disposer 原样转发；重复调用安全', () => {
  let disposed = 0
  const b = makeBridgeHost({ off: () => { disposed += 1 } })
  const events = createHostEvents(b.host)
  const off = events.subscribe('session/disposed', () => {})
  off()
  off()
  // 宿主 disposer 自己负责幂等，适配器只转发一次（第二次仍调用宿主 disposer 也无害）。
  assert.ok(disposed >= 1)
})

test('§12-3: payload 缺字段时 log 并丢弃，不抛给宿主', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  const seen = []
  events.subscribe('session/disposed', (payload) => seen.push(payload))
  events.subscribe('agent/error', (payload) => seen.push(payload))

  assert.doesNotThrow(() => b.calls[0].handler({}))
  assert.doesNotThrow(() => b.calls[1].handler({ agent: null }))
  assert.deepEqual(seen, [])
  assert.ok(b.warnings().length >= 2)
})

test('§12-8: ctx.on 抛错 → no-op disposer + log，不向上抛', () => {
  const b = makeBridgeHost({
    onImpl: () => {
      throw new Error('host on failed')
    },
  })
  const events = createHostEvents(b.host)
  let off
  assert.doesNotThrow(() => {
    off = events.subscribe('session/disposed', () => {})
  })
  assert.equal(typeof off, 'function')
  assert.doesNotThrow(() => off())
  assert.ok(b.errors().length >= 1)
})

test('§12-8: ctx.on 返回非函数 → no-op disposer + log', () => {
  const b = makeBridgeHost({ off: undefined, onImpl: () => undefined })
  const events = createHostEvents(b.host)
  const off = events.subscribe('session/disposed', () => {})
  assert.equal(typeof off, 'function')
  assert.doesNotThrow(() => off())
  assert.ok(b.warnings().length >= 1)
})

test('§12-3: handler 自身抛错被隔离并记录', () => {
  const b = makeBridgeHost()
  const events = createHostEvents(b.host)
  events.subscribe('session/disposed', () => {
    throw new Error('consumer failed')
  })
  assert.doesNotThrow(() => b.calls[0].handler({ id: 'sess-1' }))
  assert.ok(b.errors().length >= 1)
})

test('§12-4: listHostSessions 映射 ctx.sessions.list() 的 id', async () => {
  const b = makeBridgeHost()
  b.host.sessions = { list: () => [{ id: 'sess-1' }, { id: 'sess-2' }] }
  const list = createListHostSessions(b.host)
  assert.deepEqual(await list(), ['sess-1', 'sess-2'])
})

test('§12-8: tools/pre-execute 注册器转发 handler/disposer', () => {
  let off = 0
  const b = makeBridgeHost({ off: () => { off += 1 } })
  const register = createPreExecuteRegistrar(b.host)
  const handler = async () => ({ kind: 'allow' })
  const dispose = register(handler)

  assert.equal(b.calls[0].event, 'tools/pre-execute')
  assert.equal(b.calls[0].handler, handler)
  assert.equal(typeof dispose, 'function')
  dispose()
  assert.equal(off, 1)
})

test('§12-8: tools/pre-execute 注册器在 ctx.on 抛错/返回非函数时降级', () => {
  const throwing = makeBridgeHost({
    onImpl: () => {
      throw new Error('no such event')
    },
  })
  const registerA = createPreExecuteRegistrar(throwing.host)
  let disposeA
  assert.doesNotThrow(() => {
    disposeA = registerA(() => {})
  })
  assert.doesNotThrow(() => disposeA())
  assert.ok(throwing.errors().length >= 1)

  const empty = makeBridgeHost({ onImpl: () => undefined })
  const registerB = createPreExecuteRegistrar(empty.host)
  const disposeB = registerB(() => {})
  assert.equal(typeof disposeB, 'function')
  assert.doesNotThrow(() => disposeB())
  assert.ok(empty.warnings().length >= 1)
})
