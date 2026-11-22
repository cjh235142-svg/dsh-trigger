/**
 * P3 shared/poll.js — 2s changes polling, visibility pause, backoff,
 * focus / connection-reset refresh signals.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  attachRefreshSignals,
  backoffDelay,
  createPoller,
} from '../../src/client/shared/poll.js'
import {
  createDeferred,
  createFakeEventTarget,
  createFakeTimers,
  createFakeVisibility,
  flush,
} from './helpers.mjs'

function setup(overrides = {}) {
  const timers = createFakeTimers()
  const visibility = overrides.visibility ?? createFakeVisibility()
  const changes = []
  const responses = overrides.responses ?? []
  const poller = createPoller({
    intervalMs: 2000,
    timers,
    visibility,
    poll: async () => {
      if (overrides.poll !== undefined) return overrides.poll(changes.length)
      const next = responses.shift()
      if (next instanceof Error) throw next
      return next ?? { revision: changes.length, changed: false }
    },
    onChanged: async (result) => {
      changes.push(result)
      await overrides.onChanged?.(result)
    },
    onError: (error, failures) => overrides.onError?.(error, failures),
    ...overrides.options,
  })
  return { poller, timers, visibility, changes }
}

test('start polls immediately, then every interval', async () => {
  const { poller, timers, changes } = setup()
  poller.start()
  assert.deepEqual(timers.pending(), [0])
  await timers.tick(0)
  assert.equal(changes.length, 1)
  assert.deepEqual(timers.pending(), [2000])
  await timers.tick(1999)
  assert.equal(changes.length, 1)
  await timers.tick(1)
  assert.equal(changes.length, 2)
  poller.stop()
})

test('start is idempotent', async () => {
  const { poller, timers, changes } = setup()
  poller.start()
  poller.start()
  assert.equal(timers.size(), 1)
  await timers.tick(0)
  assert.equal(changes.length, 1)
  poller.stop()
})

test('backoffDelay follows 2s → 4s → 8s → 30s', () => {
  assert.equal(backoffDelay(1, 2000, 30000), 2000)
  assert.equal(backoffDelay(2, 2000, 30000), 4000)
  assert.equal(backoffDelay(3, 2000, 30000), 8000)
  assert.equal(backoffDelay(4, 2000, 30000), 30000)
  assert.equal(backoffDelay(9, 2000, 30000), 30000)
})

test('failures back off and success restores the base interval', async () => {
  let failures = 0
  let attempts = 0
  const { poller, timers } = setup({
    poll: async () => {
      attempts += 1
      if (attempts < 4) throw new Error(`fail-${attempts}`)
      return { revision: attempts, changed: false }
    },
    onError: () => {
      failures += 1
    },
  })
  poller.start()
  await timers.tick(0)
  assert.equal(failures, 1)
  assert.deepEqual(timers.pending(), [2000])
  await timers.tick(2000)
  assert.equal(failures, 2)
  assert.deepEqual(timers.pending(), [4000])
  await timers.tick(4000)
  assert.equal(failures, 3)
  assert.deepEqual(timers.pending(), [8000])
  await timers.tick(8000)
  assert.equal(failures, 3)
  // Fourth poll succeeded; back to the 2s interval.
  assert.deepEqual(timers.pending(), [2000])
  poller.stop()
})

test('four consecutive failures cap the delay at 30s', async () => {
  const { poller, timers } = setup({
    poll: async () => {
      throw new Error('down')
    },
  })
  poller.start()
  await timers.tick(0)
  assert.deepEqual(timers.pending(), [2000])
  await timers.tick(2000)
  assert.deepEqual(timers.pending(), [4000])
  await timers.tick(4000)
  assert.deepEqual(timers.pending(), [8000])
  await timers.tick(8000)
  assert.deepEqual(timers.pending(), [30000])
  await timers.tick(30000)
  assert.deepEqual(timers.pending(), [30000])
  poller.stop()
})

test('pollNow resets backoff and polls immediately', async () => {
  let calls = 0
  const { poller, timers } = setup({
    poll: async () => {
      calls += 1
      if (calls === 1) throw new Error('once')
      return { revision: calls, changed: false }
    },
  })
  poller.start()
  await timers.tick(0)
  assert.deepEqual(timers.pending(), [2000])
  poller.pollNow()
  await flush()
  assert.equal(calls, 2)
  assert.deepEqual(timers.pending(), [2000])
  poller.stop()
})

test('a pollNow during an in-flight poll runs once more after it settles', async () => {
  const deferred = createDeferred()
  let calls = 0
  const poller = createPoller({
    intervalMs: 2000,
    poll: async () => {
      calls += 1
      if (calls === 1) return deferred.promise
      return { revision: calls, changed: false }
    },
  })
  poller.start()
  await flush()
  assert.equal(calls, 1)
  poller.pollNow()
  deferred.resolve({ revision: 1, changed: false })
  await flush()
  await flush()
  assert.equal(calls, 2)
  poller.stop()
})

test('hidden pages pause polling and becoming visible polls immediately', async () => {
  const visibility = createFakeVisibility({ hidden: true })
  const { poller, timers, changes } = setup({ visibility })
  poller.start()
  assert.deepEqual(timers.pending(), [])
  await timers.tick(10000)
  assert.equal(changes.length, 0)

  visibility.setHidden(false)
  await flush()
  assert.equal(changes.length, 1)

  visibility.setHidden(true)
  assert.deepEqual(timers.pending(), [])
  await timers.tick(10000)
  assert.equal(changes.length, 1)
  poller.stop()
})

test('stop clears the timer, detaches visibility and allows restart', async () => {
  const visibility = createFakeVisibility()
  const { poller, timers, changes } = setup({ visibility })
  poller.start()
  await timers.tick(0)
  assert.equal(changes.length, 1)
  poller.stop()
  assert.deepEqual(timers.pending(), [])
  assert.equal(visibility.listenerCount(), 0)
  await timers.tick(100000)
  assert.equal(changes.length, 1)

  poller.start()
  assert.equal(visibility.listenerCount(), 1)
  await timers.tick(0)
  assert.equal(changes.length, 2)
  poller.stop()
})

test('dispose is final', async () => {
  const { poller, timers, changes } = setup()
  poller.start()
  poller.dispose()
  await timers.tick(0)
  assert.equal(changes.length, 0)
  poller.start()
  await timers.tick(0)
  assert.equal(changes.length, 0)
})

test('attachRefreshSignals refreshes on focus and connection/reset when active', () => {
  const windowObject = createFakeEventTarget()
  const resetListeners = new Set()
  let resets = 0
  const context = {
    on(event, listener) {
      assert.equal(event, 'connection/reset')
      resetListeners.add(listener)
      return () => resetListeners.delete(listener)
    },
  }
  let refreshCalls = 0
  let active = true
  const store = {
    isActive: () => active,
    refreshNow: () => {
      refreshCalls += 1
    },
  }
  const dispose = attachRefreshSignals({ store, windowObject, context })
  assert.equal(windowObject.count('focus'), 1)

  windowObject.dispatch('focus')
  assert.equal(refreshCalls, 1)
  for (const listener of resetListeners) listener()
  assert.equal(refreshCalls, 2)

  active = false
  windowObject.dispatch('focus')
  assert.equal(refreshCalls, 2)

  dispose()
  assert.equal(windowObject.count('focus'), 0)
  assert.equal(resetListeners.size, 0)
})

test('attachRefreshSignals tolerates a missing window and context', () => {
  const store = { isActive: () => true, refreshNow: () => {} }
  const dispose = attachRefreshSignals({ store })
  dispose()
})
