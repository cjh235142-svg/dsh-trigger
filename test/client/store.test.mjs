/**
 * P3 shared/store.js — snapshot shape, scope switching, stale-response races,
 * loading/error/ready transitions, changes polling and subscription.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { addDays, startOfDay } from '../../src/client/shared/calendar.js'
import { createTriggerStore } from '../../src/client/shared/store.js'
import {
  createDeferred,
  createFakeTimers,
  createFakeVisibility,
  flush,
  makeDashboard,
} from './helpers.mjs'

const NOW = new Date(2026, 10, 22, 9, 30, 0, 0).getTime()

function baseRemote(overrides = {}) {
  const calls = { dashboard: [], changes: [] }
  return {
    calls,
    dashboard: async (request) => {
      calls.dashboard.push(request)
      return makeDashboard()
    },
    changes: async (request) => {
      calls.changes.push(request)
      return { revision: 0, changed: false }
    },
    ...overrides,
  }
}

function createStore(remote, options = {}) {
  return createTriggerStore({
    remote,
    now: () => NOW,
    intervalMs: 2000,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
    ...options,
  })
}

test('initial snapshot is idle with a today..+7d range', () => {
  const store = createStore(baseRemote())
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.status, 'idle')
  assert.equal(snapshot.scope, 'global')
  assert.equal(snapshot.sessionId, null)
  assert.equal(snapshot.dashboard, null)
  assert.equal(snapshot.error, null)
  assert.equal(snapshot.revision, 0)
  assert.equal(snapshot.refreshEpoch, 0)
  assert.equal(snapshot.from, startOfDay(NOW).getTime())
  assert.equal(snapshot.to, addDays(startOfDay(NOW), 7).getTime())
  assert.equal(snapshot.limit, 20)
  assert.equal(store.hooks.catalog.getSnapshot(), snapshot)
  store.dispose()
})

test('start refreshes, notifies subscribers and reaches ready', async () => {
  const remote = baseRemote()
  const store = createStore(remote)
  const seen = []
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot().status))
  store.start()
  const loading = store.getSnapshot()
  assert.equal(loading.status, 'loading')
  await flush()
  const ready = store.getSnapshot()
  assert.equal(ready.status, 'ready')
  assert.equal(ready.dashboard.stats.total, 0)
  assert.equal(ready.lastUpdated, NOW)
  assert.deepEqual(remote.calls.dashboard[0], {
    scope: 'global',
    from: ready.from,
    to: ready.to,
    limit: 20,
  })
  assert.ok(seen.includes('loading') && seen.includes('ready'))
  unsubscribe()
  store.dispose()
})

test('refreshNow bumps refreshEpoch synchronously, before the re-read resolves', async () => {
  const pending = []
  const remote = baseRemote({
    dashboard: (request) => {
      const deferred = createDeferred()
      pending.push({ request, deferred })
      return deferred.promise
    },
    changes: async () => ({ revision: 0, changed: false }),
  })
  const store = createStore(remote)
  const seen = []
  store.subscribe(() => seen.push(store.getSnapshot().refreshEpoch))

  assert.equal(store.getSnapshot().refreshEpoch, 0)
  store.refreshNow()
  // The epoch is published synchronously (write-then-refresh contract): list
  // views depending on it re-read before the deferred dashboard settles.
  assert.equal(store.getSnapshot().refreshEpoch, 1)
  assert.equal(seen[0], 1)
  // The dashboard read itself is scheduled in a microtask; the epoch already
  // notified before it was even issued.
  await flush()
  assert.equal(pending.length, 1)

  pending[0].deferred.resolve(makeDashboard())
  await flush()
  assert.equal(store.getSnapshot().refreshEpoch, 1)

  // A second write bumps again; the 2s changes poll does not touch the epoch.
  store.refreshNow()
  assert.equal(store.getSnapshot().refreshEpoch, 2)
  await flush()
  pending[1].deferred.resolve(makeDashboard())
  await flush()
  assert.equal(store.getSnapshot().refreshEpoch, 2)
  store.dispose()
})

test('snapshot identity is stable between publications', async () => {
  const store = createStore(baseRemote())
  const first = store.getSnapshot()
  assert.equal(store.hooks.catalog.getSnapshot(), first)
  store.start()
  await flush()
  const ready = store.getSnapshot()
  assert.equal(store.getSnapshot(), ready)
  store.dispose()
})

test('setScope updates the scope and refreshes with sessionId', async () => {
  const remote = baseRemote()
  const store = createStore(remote)
  store.setScope({ kind: 'session', sessionId: 'sess-1' })
  assert.equal(store.getSnapshot().scope, 'session')
  assert.equal(store.getSnapshot().sessionId, 'sess-1')
  store.start()
  await flush()
  assert.deepEqual(remote.calls.dashboard[0], {
    scope: 'session',
    sessionId: 'sess-1',
    from: store.getSnapshot().from,
    to: store.getSnapshot().to,
    limit: 20,
  })
  store.dispose()
})

test('setScope rejects a session scope without a sessionId', () => {
  const store = createStore(baseRemote())
  assert.throws(() => store.setScope({ kind: 'session' }), /sessionId/)
  assert.throws(() => store.setScope('session'), /scope/)
  store.dispose()
})

test('stale dashboard responses never overwrite a newer scope', async () => {
  const pending = []
  const remote = baseRemote({
    dashboard: (request) => {
      const deferred = createDeferred()
      pending.push({ request, deferred })
      return deferred.promise
    },
  })
  const store = createStore(remote)
  store.setScope({ kind: 'session', sessionId: 'sess-1' })
  store.start()
  await flush()
  assert.equal(pending.length, 1)

  store.setScope({ kind: 'global' })
  await flush()
  assert.equal(pending.length, 2)

  // New scope resolves first…
  pending[1].deferred.resolve(makeDashboard({ stats: { ...makeDashboard().stats, total: 2 } }))
  await flush()
  assert.equal(store.getSnapshot().scope, 'global')
  assert.equal(store.getSnapshot().dashboard.stats.total, 2)
  assert.equal(store.getSnapshot().status, 'ready')

  // …then the stale session response arrives and must be ignored.
  pending[0].deferred.resolve(makeDashboard({ stats: { ...makeDashboard().stats, total: 99 } }))
  await flush()
  assert.equal(store.getSnapshot().dashboard.stats.total, 2)
  assert.equal(store.getSnapshot().status, 'ready')
  store.dispose()
})

test('a stale failure cannot turn a newer successful scope into error', async () => {
  const pending = []
  const remote = baseRemote({
    dashboard: (request) => {
      const deferred = createDeferred()
      pending.push({ request, deferred })
      return deferred.promise
    },
  })
  const store = createStore(remote)
  store.setScope({ kind: 'session', sessionId: 'sess-1' })
  store.start()
  await flush()
  store.setScope({ kind: 'global' })
  await flush()
  pending[1].deferred.resolve(makeDashboard())
  await flush()
  pending[0].deferred.reject({ code: 'trigger/storage-error', message: 'disk' })
  await flush()
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().error, null)
  store.dispose()
})

test('dashboard failure becomes a normalized error and retry recovers', async () => {
  let fail = true
  const remote = baseRemote({
    dashboard: async (request) => {
      if (fail) throw { code: 'trigger/storage-error', message: 'disk full' }
      return makeDashboard()
    },
  })
  const store = createStore(remote)
  store.start()
  await flush()
  const errored = store.getSnapshot()
  assert.equal(errored.status, 'error')
  assert.deepEqual(errored.error, { code: 'trigger/storage-error', message: 'disk full' })
  assert.equal(errored.dashboard, null)

  fail = false
  store.refreshNow()
  await flush()
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().error, null)
  store.dispose()
})

test('setRange validates and refreshes only when it changes', async () => {
  const remote = baseRemote()
  const store = createStore(remote)
  store.start()
  await flush()
  const callsBefore = remote.calls.dashboard.length

  store.setRange({ from: NOW, to: NOW + 1000 })
  await flush()
  assert.equal(remote.calls.dashboard.length, callsBefore + 1)
  assert.equal(remote.calls.dashboard.at(-1).from, NOW)

  store.setRange({ from: NOW, to: NOW + 1000 })
  await flush()
  assert.equal(remote.calls.dashboard.length, callsBefore + 1)

  assert.throws(() => store.setRange({ from: NOW, to: NOW - 1 }), /from/)
  assert.throws(() => store.setRange({ from: 0, to: 63 * 86400000 }), /62/)
  store.dispose()
})

test('changes polling updates revision and refreshes only when changed', async () => {
  const timers = createFakeTimers()
  const responses = [
    { revision: 3, changed: false },
    { revision: 4, changed: true },
  ]
  const remote = baseRemote({
    changes: async (request) => {
      remote.calls.changes.push(request)
      return responses.shift() ?? { revision: 4, changed: false }
    },
  })
  const store = createStore(remote, { timers })
  store.start()
  await timers.tick(0)
  assert.equal(store.getSnapshot().revision, 3)
  assert.deepEqual(remote.calls.changes[0], { since: 0 })
  const dashboardsAfterFirstPoll = remote.calls.dashboard.length
  assert.equal(dashboardsAfterFirstPoll, 1)

  await timers.tick(2000)
  assert.equal(store.getSnapshot().revision, 4)
  assert.deepEqual(remote.calls.changes[1], { since: 3 })
  assert.equal(remote.calls.dashboard.length, dashboardsAfterFirstPoll + 1)
  store.dispose()
})

test('a failed changes poll keeps since and increments consecutiveErrors', async () => {
  const timers = createFakeTimers()
  let calls = 0
  const remote = baseRemote({
    changes: async (request) => {
      remote.calls.changes.push(request)
      calls += 1
      if (calls === 1) throw { code: 'gateway/definition-unavailable', message: 'reloading' }
      return { revision: 7, changed: false }
    },
  })
  const store = createStore(remote, { timers })
  store.start()
  await timers.tick(0)
  const failed = store.getSnapshot()
  assert.equal(failed.revision, 0)
  assert.equal(failed.consecutiveErrors, 1)
  assert.equal(failed.status, 'ready')
  assert.equal(failed.pollError.code, 'gateway/definition-unavailable')

  await timers.tick(2000)
  assert.deepEqual(remote.calls.changes[1], { since: 0 })
  assert.equal(store.getSnapshot().revision, 7)
  assert.equal(store.getSnapshot().consecutiveErrors, 0)
  assert.equal(store.getSnapshot().pollError, null)
  store.dispose()
})

test('refreshNow resets the polling backoff and is inert data-wise when stopped', async () => {
  const timers = createFakeTimers()
  let changesCalls = 0
  const remote = baseRemote({
    changes: async (request) => {
      remote.calls.changes.push(request)
      changesCalls += 1
      if (changesCalls === 1) throw new Error('down')
      return { revision: 1, changed: false }
    },
  })
  const store = createStore(remote, { timers })
  store.start()
  await timers.tick(0)
  assert.equal(store.getSnapshot().consecutiveErrors, 1)
  assert.deepEqual(timers.pending(), [2000])
  store.refreshNow()
  await flush()
  assert.equal(store.getSnapshot().consecutiveErrors, 0)
  assert.equal(store.isActive(), true)
  store.stop()
  assert.equal(store.isActive(), false)
  store.dispose()
})

test('stop pauses polling; start resumes it', async () => {
  const timers = createFakeTimers()
  const remote = baseRemote()
  const store = createStore(remote, { timers })
  store.start()
  await timers.tick(0)
  const changesAfterStart = remote.calls.changes.length
  store.stop()
  await timers.tick(10000)
  assert.equal(remote.calls.changes.length, changesAfterStart)
  store.start()
  await timers.tick(0)
  assert.equal(remote.calls.changes.length, changesAfterStart + 1)
  store.dispose()
})

test('dispose detaches subscribers and ignores later refreshes', async () => {
  const store = createStore(baseRemote())
  let notified = 0
  store.subscribe(() => {
    notified += 1
  })
  store.start()
  await flush()
  assert.ok(notified > 0)
  store.dispose()
  const before = notified
  store.refreshNow()
  await flush()
  assert.equal(notified, before)
  assert.equal(store.isActive(), false)
})

test('hidden visibility pauses changes polling and publishing; visible resumes', async () => {
  const timers = createFakeTimers()
  const visibility = createFakeVisibility()
  let revision = 1
  const remote = baseRemote({
    changes: async (request) => {
      remote.calls.changes.push(request)
      return { revision, changed: false }
    },
  })
  const store = createStore(remote, { timers, visibility })
  const published = []
  store.subscribe(() => published.push(store.getSnapshot().revision))
  store.start()
  await timers.tick(0)
  assert.equal(remote.calls.changes.length, 1)
  assert.equal(store.getSnapshot().revision, 1)
  assert.ok(published.includes(1))

  visibility.setHidden(true)
  const publishedWhileHidden = published.length
  const changesWhileHidden = remote.calls.changes.length
  await timers.tick(10000)
  assert.deepEqual(timers.pending(), [])
  assert.equal(remote.calls.changes.length, changesWhileHidden)
  assert.equal(published.length, publishedWhileHidden)

  revision = 2
  visibility.setHidden(false)
  await flush()
  assert.equal(remote.calls.changes.length, changesWhileHidden + 1)
  assert.equal(store.getSnapshot().revision, 2)
  assert.equal(store.getSnapshot().pollError, null)
  assert.ok(published.length > publishedWhileHidden)

  store.dispose()
  assert.equal(visibility.listenerCount(), 0)
})

test('starting while hidden fetches the dashboard but waits to poll until visible', async () => {
  const timers = createFakeTimers()
  const visibility = createFakeVisibility({ hidden: true })
  const remote = baseRemote()
  const store = createStore(remote, { timers, visibility })
  store.start()
  await flush()
  // The dashboard load is user-visible data; polling stays paused.
  assert.equal(remote.calls.dashboard.length, 1)
  assert.equal(remote.calls.changes.length, 0)
  assert.deepEqual(timers.pending(), [])

  await timers.tick(10000)
  assert.equal(remote.calls.changes.length, 0)

  visibility.setHidden(false)
  await flush()
  assert.equal(remote.calls.changes.length, 1)
  store.dispose()
})

