/**
 * P7 decorations — session aggregation, hover ordering/caching, trigger-delivery
 * source parsing and the turn-scoped conversation Definition.
 *
 * Pure Node: no DOM, no React, no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  CHAT_TRIGGER_I18N_KEYS,
  DECORATION_I18N_KEYS,
  TRIGGER_DELIVERY_KIND,
  TRIGGER_SOURCE_KIND,
  createTriggerDeliveryDefinition,
  createTriggerSourceDefinition,
  hoverItems,
  isTriggerSource,
  locationTurn,
  mergeTurnSources,
  normalizeSessionCatalog,
  sessionChipText,
  sessionChipView,
  sessionEntry,
  sessionSummary,
  taskTarget,
  triggerSourceLabel,
} from '../../src/client/decorations/model.js'
import {
  DEFAULT_SESSION_TASKS_TTL_MS,
  createSessionTaskCache,
  sessionTasksRequest,
} from '../../src/client/decorations/session-cache.js'
import { bindSlot } from '../../src/client/decorations/register.js'
import { SESSION_A, SESSION_B } from '../../src/client/shared/fixtures.js'
import { createTriggerStore } from '../../src/client/shared/store.js'
import {
  createFakeTimers,
  createFakeVisibility,
  flush,
  makeDashboard,
  makeT,
} from './helpers.mjs'

const NOW = new Date(2026, 10, 22, 9, 30, 0, 0).getTime()
const t = makeT(zh)

/* --------------------------------------------------------- session catalog */

test('normalizeSessionCatalog indexes items and defaults missing globals', () => {
  const catalog = normalizeSessionCatalog({
    items: [
      { sessionId: SESSION_A, total: 2, active: 1, nextAt: NOW + 60000 },
      { sessionId: SESSION_B, total: 1, active: 0, nextAt: null },
      { sessionId: '', total: 9, active: 9, nextAt: null },
      { sessionId: 'broken', total: -1, active: 'x', nextAt: 'later' },
    ],
    global: { total: 3, active: 2, nextAt: NOW + 120000 },
  })
  assert.equal(catalog.bySessionId[SESSION_A].total, 2)
  assert.equal(catalog.bySessionId[SESSION_A].active, 1)
  assert.equal(catalog.bySessionId[SESSION_A].nextAt, NOW + 60000)
  assert.equal(catalog.bySessionId[SESSION_B].active, 0)
  assert.equal(catalog.bySessionId[SESSION_B].nextAt, null)
  assert.equal(catalog.bySessionId[''], undefined)
  assert.equal(catalog.bySessionId.broken.total, 0)
  assert.equal(catalog.bySessionId.broken.active, 0)
  assert.equal(catalog.bySessionId.broken.nextAt, null)
  assert.deepEqual(catalog.global, { total: 3, active: 2, nextAt: NOW + 120000 })
})

test('normalizeSessionCatalog tolerates a malformed payload', () => {
  for (const input of [null, undefined, {}, { items: null }]) {
    const catalog = normalizeSessionCatalog(input)
    assert.deepEqual(catalog.bySessionId, {})
    assert.deepEqual(catalog.global, { total: 0, active: 0, nextAt: null })
  }
})

test('sessionEntry only returns an entry for the exact session id', () => {
  const sessions = normalizeSessionCatalog({
    items: [{ sessionId: SESSION_A, total: 2, active: 1, nextAt: null }],
  })
  assert.equal(sessionEntry(sessions, SESSION_A).total, 2)
  assert.equal(sessionEntry(sessions, SESSION_B), null)
  assert.equal(sessionEntry(sessions, null), null)
  assert.equal(sessionEntry(null, SESSION_A), null)
})

test('store refresh fetches dashboard and catalogSessions in parallel', async () => {
  const calls = []
  let resolveDashboard
  let resolveSessions
  const remote = {
    dashboard: (request) => {
      calls.push(['dashboard', request])
      return new Promise((resolve) => {
        resolveDashboard = resolve
      })
    },
    catalogSessions: () => {
      calls.push(['catalogSessions'])
      return new Promise((resolve) => {
        resolveSessions = resolve
      })
    },
    changes: async () => ({ revision: 0, changed: false }),
  }
  const store = createTriggerStore({
    remote,
    now: () => NOW,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
  })
  store.start()
  await Promise.resolve()
  // Both reads are started before either resolves.
  assert.deepEqual(calls.map(([name]) => name), ['dashboard', 'catalogSessions'])
  assert.equal(store.getSnapshot().sessions.status, 'loading')
  resolveSessions({
    items: [{ sessionId: SESSION_A, total: 4, active: 2, nextAt: NOW + 30000 }],
    global: { total: 1, active: 1, nextAt: null },
  })
  resolveDashboard(makeDashboard())
  await flush()
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.sessions.status, 'ready')
  assert.equal(snapshot.sessions.error, null)
  assert.equal(snapshot.sessions.bySessionId[SESSION_A].total, 4)
  assert.deepEqual(snapshot.sessions.global, { total: 1, active: 1, nextAt: null })
  store.dispose()
})

test('a pending catalogSessions does not delay the dashboard publish', async () => {
  let resolveSessions
  const remote = {
    dashboard: async () => makeDashboard(),
    catalogSessions: () => new Promise((resolve) => {
      resolveSessions = resolve
    }),
    changes: async () => ({ revision: 0, changed: false }),
  }
  const store = createTriggerStore({
    remote,
    now: () => NOW,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
  })
  store.start()
  await flush()

  // The dashboard is published even though the aggregate never settled.
  let snapshot = store.getSnapshot()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.refreshing, false)
  assert.ok(snapshot.dashboard !== null)
  assert.equal(snapshot.sessions.status, 'loading')
  assert.deepEqual(snapshot.sessions.bySessionId, {})

  resolveSessions({
    items: [{ sessionId: SESSION_A, total: 2, active: 1, nextAt: NOW + 1000 }],
    global: { total: 2, active: 1, nextAt: NOW + 1000 },
  })
  await flush()
  snapshot = store.getSnapshot()
  assert.equal(snapshot.sessions.status, 'ready')
  assert.equal(snapshot.sessions.error, null)
  assert.equal(snapshot.sessions.bySessionId[SESSION_A].total, 2)
  // The late merge must not rewind the dashboard publish.
  assert.equal(snapshot.status, 'ready')
  assert.ok(snapshot.dashboard !== null)
  store.dispose()
})

test('a failing catalogSessions does not block the dashboard', async () => {
  const remote = {
    dashboard: async () => makeDashboard(),
    catalogSessions: async () => {
      throw Object.assign(new Error('nope'), { code: 'trigger/storage-error' })
    },
    changes: async () => ({ revision: 0, changed: false }),
  }
  const store = createTriggerStore({
    remote,
    now: () => NOW,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
  })
  store.start()
  await flush()
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.error, null)
  assert.ok(snapshot.dashboard !== null)
  assert.equal(snapshot.sessions.status, 'error')
  assert.equal(snapshot.sessions.error.code, 'trigger/storage-error')
  assert.deepEqual(snapshot.sessions.bySessionId, {})
  store.dispose()
})

test('catalogSessions is scope-independent and runs on every scope change', async () => {
  const requests = []
  const remote = {
    dashboard: async () => makeDashboard(),
    catalogSessions: async (request) => {
      requests.push(request)
      return { items: [], global: { total: 0, active: 0, nextAt: null } }
    },
    changes: async () => ({ revision: 0, changed: false }),
  }
  const store = createTriggerStore({
    remote,
    now: () => NOW,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
    initialScope: { kind: 'session', sessionId: SESSION_A },
  })
  store.start()
  await flush()
  store.setScope({ kind: 'global' })
  await flush()
  assert.equal(requests.length, 2)
  assert.deepEqual(requests, [{}, {}])
  store.dispose()
})

test('a remote without catalogSessions keeps the empty idle snapshot', async () => {
  const remote = {
    dashboard: async () => makeDashboard(),
    changes: async () => ({ revision: 0, changed: false }),
  }
  const store = createTriggerStore({
    remote,
    now: () => NOW,
    timers: createFakeTimers(),
    visibility: createFakeVisibility(),
  })
  store.start()
  await flush()
  assert.equal(store.getSnapshot().status, 'ready')
  assert.equal(store.getSnapshot().sessions.status, 'idle')
  store.dispose()
})

/* ---------------------------------------------------------- chip summary */

test('sessionSummary classifies empty, paused-only and active sessions', () => {
  assert.deepEqual(sessionSummary(null), {
    total: 0,
    active: 0,
    nextAt: null,
    hasTasks: false,
    hasActive: false,
  })
  assert.deepEqual(sessionSummary({ total: 0, active: 0, nextAt: null }), {
    total: 0,
    active: 0,
    nextAt: null,
    hasTasks: false,
    hasActive: false,
  })
  assert.equal(sessionSummary({ total: 2, active: 0, nextAt: null }).hasTasks, true)
  assert.equal(sessionSummary({ total: 2, active: 0, nextAt: null }).hasActive, false)
  assert.equal(sessionSummary({ total: 2, active: 1, nextAt: NOW }).hasActive, true)
})

test('sessionChipText shows idle sessions and formats count plus next run', () => {
  assert.equal(sessionChipText(null, NOW, t), null)
  const idle = sessionChipText({ total: 0, active: 0, nextAt: null }, NOW, t)
  assert.equal(idle.idle, true)
  assert.equal(idle.label, '触发器')

  const paused = sessionChipText({ total: 2, active: 0, nextAt: null }, NOW, t)
  assert.equal(paused.label, '2 个任务')
  assert.equal(paused.title, '共 2 个任务，0 个活动')

  const active = sessionChipText({ total: 3, active: 2, nextAt: NOW + 5 * 60000 }, NOW, t)
  assert.equal(active.label, '2 个任务 · 下次 5 分钟后')
  assert.equal(active.title, '共 3 个任务，2 个活动')
})

test('sessionChipText ignores invalid nextAt values', () => {
  const view = sessionChipText({ total: 1, active: 1, nextAt: Number.NaN }, NOW, t)
  assert.equal(view.label, '1 个任务')
})

test('sessionChipView keeps a new session discoverable before the catalog lists it', () => {
  const sessions = normalizeSessionCatalog({
    items: [{ sessionId: SESSION_A, total: 2, active: 1, nextAt: NOW + 5 * 60000 }],
  })
  const known = sessionChipView(sessions, SESSION_A, NOW, t)
  assert.equal(known.idle, false)
  assert.equal(known.label, '1 个任务 · 下次 5 分钟后')

  // A session created after the last catalog refresh has no row yet.
  const missing = sessionChipView(sessions, SESSION_B, NOW, t)
  assert.equal(missing.idle, true)
  assert.equal(missing.label, '触发器')
  assert.equal(missing.summary.total, 0)

  assert.equal(sessionChipView(null, SESSION_B, NOW, t).idle, true)
  assert.equal(sessionChipView(sessions, '', NOW, t), null)
  assert.equal(sessionChipView(sessions, null, NOW, t), null)
})

/* -------------------------------------------------------------- hover */

test('hoverItems orders real next runs first, drops duplicates and caps at 3', () => {
  const tasks = [
    { taskId: 'd', name: 'D', triggerType: 'cron', nextAt: null },
    { taskId: 'b', name: '', triggerType: 'after', nextAt: NOW + 60000 },
    { taskId: 'a', name: 'A', triggerType: 'periodic', nextAt: NOW + 1000 },
    { taskId: 'c', name: 'C', triggerType: 'event', nextAt: NOW + 30000 },
    { taskId: 'a', name: 'A duplicate', triggerType: 'periodic', nextAt: NOW + 2000 },
    { taskId: 'e', name: 'E', triggerType: 'web', nextAt: NOW + 90000 },
  ]
  const items = hoverItems(tasks, 3)
  assert.deepEqual(items.map((item) => item.taskId), ['a', 'c', 'b'])
  assert.equal(items[2].label, 'b')
  assert.equal(items[0].label, 'A')
  assert.equal(items[0].triggerType, 'periodic')
  assert.equal(items.length, 3)
})

test('hoverItems accepts a missing list and defaults the limit to 3', () => {
  assert.deepEqual(hoverItems(null), [])
  assert.deepEqual(hoverItems(undefined), [])
  const tasks = Array.from({ length: 5 }, (_, index) => ({
    taskId: `task-${index}`,
    name: `T${index}`,
    triggerType: 'at',
    nextAt: NOW + index,
  }))
  assert.equal(hoverItems(tasks).length, 3)
})

test('taskTarget chooses the task session or the row session', () => {
  assert.deepEqual(taskTarget({ taskId: 'x', sessionId: SESSION_A }, SESSION_B), {
    scope: 'session',
    sessionId: SESSION_A,
    taskId: 'x',
  })
  assert.deepEqual(taskTarget({ taskId: 'y', sessionId: null }, SESSION_B), {
    scope: 'session',
    sessionId: SESSION_B,
    taskId: 'y',
  })
  assert.deepEqual(taskTarget({ taskId: 'z', sessionId: null }, null), {
    scope: 'global',
    sessionId: null,
    taskId: 'z',
  })
})

/* -------------------------------------------------------- trigger source */

test('isTriggerSource only accepts the trigger kind', () => {
  assert.equal(isTriggerSource({ kind: 'trigger' }), true)
  assert.equal(isTriggerSource({ kind: 'user' }), false)
  assert.equal(isTriggerSource(null), false)
  assert.equal(isTriggerSource('trigger'), false)
})

test('triggerSourceLabel renders name, relative time and full title', () => {
  const view = triggerSourceLabel(
    {
      kind: 'trigger',
      taskId: 'task-123456789',
      taskName: 'Morning report',
      triggerType: 'cron',
      firedAt: NOW - 5 * 60000,
      isDelayWake: true,
    },
    NOW,
    t,
  )
  assert.ok(view !== null)
  assert.equal(view.name, 'Morning report')
  assert.equal(view.timeLabel, '5 分钟前')
  assert.equal(view.label, '⏱ 触发器 · Morning report · 5 分钟前')
  assert.equal(view.isDelayWake, true)
  assert.ok(view.title.includes('task-123456789'))
  assert.ok(view.title.includes('Cron'))
  assert.ok(view.title.includes('延时唤醒'))
})

test('triggerSourceLabel falls back to the task id prefix and tolerates missing time', () => {
  const view = triggerSourceLabel(
    { kind: 'trigger', taskId: 'task-abcdefgh', triggerType: 'event' },
    NOW,
    t,
  )
  assert.ok(view !== null)
  assert.equal(view.name, 'task-abc')
  assert.equal(view.label, '⏱ 触发器 · task-abc')
  assert.equal(view.firedAt, null)
})

test('triggerSourceLabel ignores non-trigger sources', () => {
  assert.equal(triggerSourceLabel({ kind: 'user', taskId: 'x' }, NOW, t), null)
  assert.equal(triggerSourceLabel(null, NOW, t), null)
})

test('mergeTurnSources keeps the earliest firedAt per turn and splits turns', () => {
  const merged = mergeTurnSources([
    { turn: 2, source: { kind: 'trigger', taskId: 'b', firedAt: NOW + 5000 }, time: NOW },
    { turn: 1, source: { kind: 'trigger', taskId: 'a', firedAt: NOW + 9000 }, time: NOW },
    { turn: 1, source: { kind: 'trigger', taskId: 'a', firedAt: NOW + 3000 }, time: NOW + 100 },
    { turn: 2, source: { kind: 'user' }, time: NOW },
  ])
  assert.equal(merged.length, 2)
  const turn1 = merged.find((item) => item.turn === 1)
  assert.equal(turn1.source.firedAt, NOW + 3000)
  assert.equal(turn1.count, 2)
  const turn2 = merged.find((item) => item.turn === 2)
  assert.equal(turn2.count, 1)
  assert.equal(turn2.source.taskId, 'b')
})

/* ---------------------------------------- conversation event Definition */

function triggerEvent(overrides = {}) {
  return {
    type: 'user/message',
    seq: 4,
    time: NOW,
    data: {
      id: 'message-1',
      turn: 7,
      source: {
        kind: 'trigger',
        taskId: 'task-1',
        taskName: 'Task one',
        triggerType: 'at',
        firedAt: NOW - 1000,
        isDelayWake: false,
      },
      ...overrides.data,
    },
    ...overrides,
  }
}

test('trigger source Definition captures trigger messages only', () => {
  const definition = createTriggerSourceDefinition()
  assert.equal(definition.kind, TRIGGER_SOURCE_KIND)
  assert.equal(definition.publication(), 'none')
  assert.deepEqual(definition.match(triggerEvent()), { id: TRIGGER_SOURCE_KIND, role: 'start' })
  assert.equal(definition.match(triggerEvent({ data: { source: { kind: 'user' } } })), null)
  assert.equal(definition.match({ type: 'assistant/message', data: {} }), null)
})

test('locationTurn reads turn and step locations, ignoring session scope', () => {
  assert.equal(locationTurn({ kind: 'turn', turn: { turn: 7 } }), 7)
  assert.equal(locationTurn({ kind: 'step', turn: { turn: 8 }, step: { step: 1 } }), 8)
  assert.equal(locationTurn({ kind: 'turn', turn: 9 }), 9)
  assert.equal(locationTurn({ kind: 'session' }), null)
  assert.equal(locationTurn(undefined), null)
})

test('trigger source start/update record source, time and message id per Turn', () => {
  const definition = createTriggerSourceDefinition()
  const first = definition.start(undefined, {
    event: triggerEvent(),
    location: { kind: 'turn', turn: { turn: 7 } },
  })
  assert.equal(first.entries.length, 1)
  assert.equal(first.entries[0].turn, 7)
  assert.equal(first.entries[0].messageId, 'message-1')
  assert.equal(first.entries[0].firedAt, NOW - 1000)

  const laterEvent = {
    ...triggerEvent({ seq: 9, time: NOW + 500 }),
    data: {
      id: 'message-2',
      turn: 7,
      source: { kind: 'trigger', taskId: 'task-1', triggerType: 'at', firedAt: NOW },
    },
  }
  const second = definition.update(
    { state: first },
    { event: laterEvent, location: { kind: 'step', turn: { turn: 7 }, step: { step: 1 } } },
  )
  assert.equal(second.entries.length, 2)
  assert.equal(second.entries[1].turn, 7)
})

test('trigger source capture stays bounded to the current Turn', () => {
  const definition = createTriggerSourceDefinition()
  const eventAt = (turn, id) => ({
    type: 'user/message',
    time: NOW,
    data: { id, source: { kind: 'trigger', taskId: 'task-1', firedAt: NOW } },
  })
  const location = (turn) => ({ kind: 'turn', turn: { turn } })

  let state = definition.start(undefined, { event: eventAt(1, 'm1'), location: location(1) })
  for (let index = 2; index <= 200; index += 1) {
    state = definition.update({ state }, {
      event: eventAt(1, `m${index}`),
      location: location(1),
    })
  }
  assert.equal(state.turn, 1)
  assert.equal(state.entries.length, 200)

  // Replaying the same message reuses the state: no duplicate, no re-copy.
  const replay = definition.update({ state }, {
    event: eventAt(1, 'm200'),
    location: location(1),
  })
  assert.equal(replay, state)
  assert.equal(replay.entries.length, 200)

  // A new Turn replaces the previous Turn's entries instead of accumulating.
  const next = definition.update({ state }, {
    event: eventAt(2, 'm201'),
    location: location(2),
  })
  assert.equal(next.turn, 2)
  assert.deepEqual(next.entries.map((entry) => entry.messageId), ['m201'])
})

test('trigger-delivery Definition starts at turn/end and reads captured sources', () => {
  const definition = createTriggerDeliveryDefinition()
  assert.equal(definition.kind, TRIGGER_DELIVERY_KIND)
  assert.equal(definition.publication(), 'none')
  const turnEnd = { type: 'turn/end', seq: 10, time: NOW, data: { turn: 7 } }
  assert.deepEqual(definition.match(turnEnd), { id: '7', role: 'start' })
  assert.equal(definition.match(triggerEvent()), null)
  assert.equal(definition.match({ type: 'turn/end', data: {} }), null)

  const capture = {
    state: {
      entries: [
        { turn: 7, source: { kind: 'trigger', taskId: 'task-1', firedAt: NOW }, firedAt: NOW },
        { turn: 7, source: { kind: 'trigger', taskId: 'task-1', firedAt: NOW - 500 }, firedAt: NOW - 500 },
      ],
    },
  }
  const seenKinds = []
  const state = definition.start(undefined, { event: turnEnd, location: { kind: 'turn', turn: { turn: 7 } } }, {
    previous: (kind) => {
      seenKinds.push(kind)
      return capture
    },
  })
  assert.deepEqual(seenKinds, [TRIGGER_SOURCE_KIND])
  assert.equal(state.turn, 7)
  assert.equal(state.source.firedAt, NOW - 500)
  assert.equal(state.count, 2)
  assert.equal(state.firedAt, NOW - 500)
})

test('trigger-delivery without captured sources still returns a defined state', () => {
  const definition = createTriggerDeliveryDefinition()
  const state = definition.start(
    undefined,
    { event: { type: 'turn/end', data: { turn: 3 } }, location: { kind: 'turn', turn: { turn: 3 } } },
    { previous: () => undefined },
  )
  assert.equal(state.turn, 3)
  assert.equal(state.source, null)
  assert.equal(state.count, 0)
})

test('trigger-delivery builds turn location data for turn.data.get()', () => {
  const definition = createTriggerDeliveryDefinition()
  const state = definition.start(
    undefined,
    { event: { type: 'turn/end', data: { turn: 7 } }, location: { kind: 'turn', turn: { turn: 7 } } },
    {
      previous: () => ({
        state: {
          entries: [
            { turn: 7, source: { kind: 'trigger', taskId: 'task-1', firedAt: NOW }, firedAt: NOW },
          ],
        },
      }),
    },
  )
  const data = definition.buildLocationData({ state }, 'turn', null)
  assert.deepEqual(data, { kind: 'turn', turn: 7, key: TRIGGER_DELIVERY_KIND, value: state })
  assert.equal(definition.buildLocationData({ state }, 'step', null), null)
  assert.equal(definition.buildLocationData({ state: undefined }, 'turn', null), null)
  assert.equal(definition.buildLocationData({ state }, 'turn', data), data)
  const empty = definition.start(
    undefined,
    { event: { type: 'turn/end', data: { turn: 4 } }, location: { kind: 'turn', turn: { turn: 4 } } },
    { previous: () => undefined },
  )
  assert.equal(definition.buildLocationData({ state: empty }, 'turn', null), null)
})

test('replayed Turns merge same-turn messages and reuse the previous location data', () => {
  const delivery = createTriggerDeliveryDefinition()
  const turnEnd = { type: 'turn/end', data: { turn: 7 } }
  const entriesOf = (base) => [
    {
      turn: 7,
      source: { kind: 'trigger', taskId: 'task-1', triggerType: 'at', firedAt: base + 500 },
      firedAt: base + 500,
    },
    {
      turn: 7,
      source: { kind: 'trigger', taskId: 'task-1', triggerType: 'at', firedAt: base },
      firedAt: base,
    },
  ]
  const reader = (entries) => ({ previous: () => ({ state: { turn: 7, entries } }) })

  const firstState = delivery.start(undefined, { event: turnEnd }, reader(entriesOf(NOW)))
  assert.equal(firstState.count, 2)
  assert.equal(firstState.firedAt, NOW)
  const first = delivery.buildLocationData({ state: firstState }, 'turn', null)
  assert.equal(first.value, firstState)

  // Replay: equal content but new state/source objects -> previous is reused
  // (the Host does not re-publish an unchanged Turn tail).
  const replayState = delivery.start(undefined, { event: turnEnd }, reader(entriesOf(NOW)))
  assert.notEqual(replayState, firstState)
  assert.notEqual(replayState.source, firstState.source)
  assert.equal(delivery.buildLocationData({ state: replayState }, 'turn', first), first)

  // A real content change still produces fresh location data.
  const changedState = delivery.start(undefined, { event: turnEnd }, reader(entriesOf(NOW - 5000)))
  const changed = delivery.buildLocationData({ state: changedState }, 'turn', first)
  assert.notEqual(changed, first)
  assert.equal(changed.value, changedState)
})

/* ------------------------------------------------------- session cache */

function fakeCatalogRemote(handler) {
  const calls = []
  return {
    calls,
    catalog: async (request) => {
      calls.push(request)
      return handler(request)
    },
  }
}

test('sessionTasksRequest never merges global tasks', () => {
  assert.deepEqual(sessionTasksRequest(SESSION_A), {
    sessionId: SESSION_A,
    includeGlobal: false,
  })
})

test('session task cache serves one request per session within the TTL', async () => {
  let clock = NOW
  const remote = fakeCatalogRemote(async (request) => ({
    items: [{ taskId: `task-${request.sessionId}`, name: 'T', nextAt: clock }],
  }))
  const cache = createSessionTaskCache({ remote, now: () => clock })
  assert.equal(DEFAULT_SESSION_TASKS_TTL_MS, 60000)

  cache.ensure(SESSION_A)
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(remote.calls.length, 1)
  assert.deepEqual(remote.calls[0], { sessionId: SESSION_A, includeGlobal: false })
  assert.equal(cache.get(SESSION_A).status, 'ready')
  assert.equal(cache.get(SESSION_A).items[0].taskId, `task-${SESSION_A}`)

  clock += 30000
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(remote.calls.length, 1)

  cache.ensure(SESSION_B)
  await flush()
  assert.equal(remote.calls.length, 2)

  clock += 60000
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(remote.calls.length, 3)
  cache.dispose()
})

test('session task cache records errors and retries after the TTL', async () => {
  let clock = NOW
  let fail = true
  const remote = fakeCatalogRemote(async () => {
    if (fail) throw Object.assign(new Error('boom'), { code: 'trigger/internal-error' })
    return { items: [] }
  })
  const cache = createSessionTaskCache({ remote, now: () => clock })
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(cache.get(SESSION_A).status, 'error')
  assert.equal(cache.get(SESSION_A).error.code, 'trigger/internal-error')

  fail = false
  clock += 30000
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(remote.calls.length, 1, 'errors are cached for the TTL too')

  clock += 60000
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(cache.get(SESSION_A).status, 'ready')
  assert.equal(remote.calls.length, 2)

  cache.dispose()
})

test('session task cache publishes once per state change and stops after dispose', async () => {
  const remote = fakeCatalogRemote(async () => ({ items: [] }))
  const cache = createSessionTaskCache({ remote, now: () => NOW })
  const seen = []
  cache.subscribe(() => seen.push(cache.get(SESSION_A)?.status ?? 'missing'))
  cache.ensure(SESSION_A)
  assert.deepEqual(seen, ['loading'])
  await flush()
  assert.deepEqual(seen, ['loading', 'ready'])
  cache.dispose()
  cache.ensure(SESSION_A)
  await flush()
  assert.equal(remote.calls.length, 1)
})

/* ------------------------------------------------------ slot registration */

test('bindSlot registers, collects a disposer and skips a missing slot', () => {
  const registrations = []
  const disposed = []
  const warnings = []
  const disposers = []
  const slots = {
    inject(name, factory) {
      assert.equal(name, 'conversation.session.header.utilities')
      const dispose = factory()
      return () => {
        disposed.push(name)
        dispose()
      }
    },
    register(definition, component) {
      registrations.push({ definition, component })
      return () => {
        disposed.push(`registered:${definition.id}`)
      }
    },
  }
  const component = () => null
  const ok = bindSlot(
    slots,
    'conversation.session.header.utilities',
    { id: 'trigger-chip' },
    component,
    (dispose) => disposers.push(dispose),
    (name, error) => warnings.push([name, error]),
  )
  assert.equal(ok, true)
  assert.equal(registrations[0].definition.id, 'trigger-chip')
  assert.equal(registrations[0].component, component)
  assert.equal(disposers.length, 1)
  disposers[0]()
  assert.deepEqual(disposed, ['conversation.session.header.utilities', 'registered:trigger-chip'])

  const refused = bindSlot(
    { inject() { throw new Error('old host'); } },
    'conversation.session.header.utilities',
    { id: 'trigger-chip' },
    component,
    () => {},
    (name) => warnings.push([name]),
  )
  assert.equal(refused, false)
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0][0], 'conversation.session.header.utilities')
})

/* ------------------------------------------------------------- i18n */

test('decoration and chat i18n keys exist in zh and en and are all exported', () => {
  for (const key of [...DECORATION_I18N_KEYS, ...CHAT_TRIGGER_I18N_KEYS]) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
  const exported = new Set([...DECORATION_I18N_KEYS, ...CHAT_TRIGGER_I18N_KEYS])
  const unexported = Object.keys(zh).filter(
    (key) => (key.startsWith('decorations.') || key.startsWith('chat.trigger.'))
      && !exported.has(key),
  )
  assert.deepEqual(unexported, [])
})
