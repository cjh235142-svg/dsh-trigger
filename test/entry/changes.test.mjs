/**
 * P1 §8.1：B19 `createChangeNotifier` —— 100ms 合并、payload 只有 {sessions,kinds}。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { StoreError } from '../../src/core/errors.js'
import { createChangeNotifier } from '../../src/entry/changes.js'
import { makeLogger } from './helpers.mjs'

/** 手动触发的定时器注入。 */
function makeTimers() {
  let nextId = 1
  /** @type {Map<number, { callback: Function, delayMs: number, cleared: boolean }>} */
  const records = new Map()
  /** @type {{ id: number, delayMs: number }[]} */
  const scheduled = []
  /** @type {unknown[]} */
  const cleared = []

  return {
    scheduled,
    cleared,
    setTimeoutFn(callback, delayMs) {
      const id = nextId
      nextId += 1
      records.set(id, { callback, delayMs, cleared: false })
      scheduled.push({ id, delayMs })
      return id
    },
    clearTimeoutFn(handle) {
      cleared.push(handle)
      const record = records.get(handle)
      if (record) {
        record.cleared = true
      }
    },
    /** 触发指定句柄（模拟到点）；已 clear 的句柄由调用方决定是否仍触发。 */
    fire(handle) {
      const record = records.get(handle)
      if (!record) {
        throw new Error(`未知定时器句柄: ${String(handle)}`)
      }
      record.callback()
      return record
    },
    pendingIds() {
      return [...records.entries()]
        .filter(([, record]) => !record.cleared)
        .map(([id]) => id)
    },
  }
}

/** 装配通知器与记录型 emit。 */
function makeHarness(options = {}) {
  const logger = makeLogger()
  const timers = options.timers ?? makeTimers()
  const emitted = []
  const notifier = createChangeNotifier({
    emit: (eventName, payload) => {
      emitted.push([eventName, payload])
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    logger: logger.logger,
    ...(options.intervalMs === undefined ? {} : { intervalMs: options.intervalMs }),
  })
  return { notifier, timers, emitted, logger }
}

test('changes: 单次 notify 到点 emit 正确 payload，空 pending 不再 emit', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  assert.equal(h.timers.scheduled.length, 1)
  assert.equal(h.timers.scheduled[0].delayMs, 100)

  h.timers.fire(h.timers.scheduled[0].id)
  assert.deepEqual(h.emitted, [
    ['trigger/changed', { sessions: ['sess-1'], kinds: ['tasks'] }],
  ])
  assert.deepEqual(Object.keys(h.emitted[0][1]).sort(), ['kinds', 'sessions'])
})

test('changes: 窗口内多次合并去重；只启动一个定时器（不重置）', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  h.notifier.notify({ sessionId: 'sess-1', kind: 'records' })
  assert.equal(h.timers.scheduled.length, 1, '后续 notify 不得重置定时器')

  h.timers.fire(h.timers.scheduled[0].id)
  assert.deepEqual(h.emitted, [
    ['trigger/changed', { sessions: ['sess-1'], kinds: ['records', 'tasks'] }],
  ])
})

test('changes: 不同 session / kind 合并；null session 记为 global，输出排序去重', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-b', kind: 'variables' })
  h.notifier.notify({ sessionId: null, kind: 'session' })
  h.notifier.notify({ sessionId: 'sess-a', kind: 'tasks' })
  h.notifier.notify({ sessionId: 'sess-a', kind: 'tasks' })

  h.notifier.flush()
  assert.deepEqual(h.emitted, [
    [
      'trigger/changed',
      { sessions: ['global', 'sess-a', 'sess-b'], kinds: ['session', 'tasks', 'variables'] },
    ],
  ])
})

test('changes: emit 抛错隔离（只 warn，不向外抛）', () => {
  const timers = makeTimers()
  const logger = makeLogger()
  const emitted = []
  const notifier = createChangeNotifier({
    emit: () => {
      emitted.push('called')
      throw new Error('宿主 emit 爆炸')
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    logger: logger.logger,
  })

  notifier.notify({ sessionId: null, kind: 'tasks' })
  assert.doesNotThrow(() => notifier.flush())
  assert.deepEqual(emitted, ['called'])
  assert.equal(logger.warnings().length, 1)
  assert.match(String(logger.warnings()[0].args[0]), /trigger\/changed/)
})

test('changes: 空 pending 时 flush 不 emit', () => {
  const h = makeHarness()
  h.notifier.flush()
  assert.deepEqual(h.emitted, [])
})

test('changes: close 取消未触发定时器、清空 pending、之后 no-op；幂等', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  const handle = h.timers.scheduled[0].id
  h.notifier.close()
  assert.ok(h.timers.cleared.includes(handle))

  h.timers.fire(handle) // 已 clear 的回调被调度器误触发也不能 emit
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  h.notifier.flush()
  assert.deepEqual(h.emitted, [])

  assert.doesNotThrow(() => h.notifier.close())
})

test('changes: flush 立即发送并取消未触发的定时器', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  const handle = h.timers.scheduled[0].id

  h.notifier.flush()
  assert.ok(h.timers.cleared.includes(handle))
  assert.equal(h.emitted.length, 1)

  h.timers.fire(handle)
  assert.equal(h.emitted.length, 1, 'flush 后旧定时器不再重复 emit')
})

test('changes: 非法 kind / sessionId / 非对象 notify 被忽略并 warn', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'unknown' })
  h.notifier.notify({ sessionId: 'sess-1' })
  h.notifier.notify({ sessionId: 42, kind: 'tasks' })
  h.notifier.notify({ sessionId: '', kind: 'tasks' })
  h.notifier.notify(null)
  h.notifier.notify('x')

  h.notifier.flush()
  assert.deepEqual(h.emitted, [])
  assert.equal(h.logger.warnings().length, 6)
})

test('changes: 非法 emit / intervalMs / 定时器注入 → invalid-input', () => {
  const assertInvalidInput = (fn) =>
    assert.throws(
      fn,
      (error) =>
        error instanceof StoreError
        && error.name === 'StoreError'
        && error.code === 'invalid-input',
    )

  assertInvalidInput(() => createChangeNotifier({ emit: undefined }))
  assertInvalidInput(() => createChangeNotifier({ emit: 'x' }))
  assertInvalidInput(() => createChangeNotifier({ emit: () => {}, intervalMs: 0 }))
  assertInvalidInput(() => createChangeNotifier({ emit: () => {}, intervalMs: -1 }))
  assertInvalidInput(() => createChangeNotifier({ emit: () => {}, intervalMs: Number.NaN }))
  assertInvalidInput(() =>
    createChangeNotifier({ emit: () => {}, setTimeoutFn: 'x' }),
  )
  assertInvalidInput(() =>
    createChangeNotifier({ emit: () => {}, clearTimeoutFn: 'x' }),
  )
  assertInvalidInput(() => createChangeNotifier(null))
})

test('changes: 自定义 intervalMs 透传给定时器', () => {
  const h = makeHarness({ intervalMs: 250 })
  h.notifier.notify({ sessionId: null, kind: 'tasks' })
  assert.equal(h.timers.scheduled[0].delayMs, 250)
})

test('P2 §3.2: revision 初始 0，每次真正 emit +1，空 pending 不变', () => {
  const h = makeHarness()
  assert.equal(h.notifier.revision, 0)

  h.notifier.flush()
  assert.equal(h.notifier.revision, 0, '空 pending 不 emit 也不递增')

  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  h.notifier.flush()
  assert.equal(h.notifier.revision, 1)

  h.notifier.notify({ sessionId: 'sess-2', kind: 'records' })
  h.notifier.notify({ sessionId: 'sess-2', kind: 'variables' })
  h.timers.fire(h.timers.scheduled.at(-1).id)
  assert.equal(h.notifier.revision, 2, '同一合并批次只 +1')

  h.notifier.flush()
  assert.equal(h.notifier.revision, 2)
  assert.equal(h.emitted.length, 2)
})

test('P2 §3.2: emit 抛错时 revision 不递增（只在真正 emit 成功后 +1）', () => {
  const timers = makeTimers()
  const logger = makeLogger()
  const notifier = createChangeNotifier({
    emit: () => {
      throw new Error('宿主 emit 爆炸')
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    logger: logger.logger,
  })
  notifier.notify({ sessionId: null, kind: 'tasks' })
  notifier.flush()
  assert.equal(notifier.revision, 0)
})

test('P2 §3.2: close 后 revision 不再变化', () => {
  const h = makeHarness()
  h.notifier.notify({ sessionId: null, kind: 'tasks' })
  h.notifier.flush()
  assert.equal(h.notifier.revision, 1)

  h.notifier.close()
  h.notifier.notify({ sessionId: 'sess-1', kind: 'tasks' })
  h.notifier.flush()
  assert.equal(h.notifier.revision, 1)
  assert.equal(h.emitted.length, 1)
})
