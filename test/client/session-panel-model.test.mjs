/**
 * P9-B4 session panel model — pure logic behind `SessionTriggerPanel`.
 *
 * Covers page normalization (entry params vs. the default calendar page), the
 * session store options, header statistics, config-target derivation and the
 * "global variables are read-only and marked" mapping used by the session
 * panel's variables page.
 *
 * No DOM, no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { createFakeRemote } from '../../src/client/shared/fake-remote.js'
import { createTriggerStore } from '../../src/client/shared/store.js'
import {
  SESSION_PAGES,
  buildSessionStoreOptions,
  canCreateOnPage,
  normalizeSessionPage,
  resolveFocusTaskId,
  resolveSessionPage,
  sessionScope,
  sessionStats,
  variableRowMode,
} from '../../src/client/session/session-model.js'

/* ------------------------------------------------------------------ pages */

test('the session panel offers exactly the five P9 pages', () => {
  assert.deepEqual(SESSION_PAGES, ['calendar', 'list', 'variables', 'kv', 'records'])
  for (const page of SESSION_PAGES) {
    const key = `sessionPanel.page.${page}`
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
  assert.equal(normalizeSessionPage('list'), 'list')
  assert.equal(normalizeSessionPage('nope'), null)
  assert.equal(normalizeSessionPage(undefined), null)
})

test('resolveSessionPage prefers recent navigation params over the default', () => {
  assert.equal(resolveSessionPage({ paramsPage: 'list', initialPage: 'variables' }), 'list')
  assert.equal(resolveSessionPage({ paramsPage: 'nope', initialPage: 'variables' }), 'variables')
  assert.equal(resolveSessionPage({ paramsPage: undefined, initialPage: undefined }), 'calendar')
  assert.equal(resolveSessionPage({}), 'calendar')
})

test('resolveFocusTaskId prefers the navigation params', () => {
  assert.equal(resolveFocusTaskId({ paramsTaskId: 't-params', focusTaskId: 't-prop' }), 't-params')
  assert.equal(resolveFocusTaskId({ paramsTaskId: '', focusTaskId: 't-prop' }), 't-prop')
  assert.equal(resolveFocusTaskId({}), null)
  assert.equal(resolveFocusTaskId({ paramsTaskId: 42 }), null)
})

test('only the calendar and list pages show the create button', () => {
  assert.equal(canCreateOnPage('calendar'), true)
  assert.equal(canCreateOnPage('list'), true)
  assert.equal(canCreateOnPage('variables'), false)
  assert.equal(canCreateOnPage('records'), false)
  assert.equal(canCreateOnPage('nope'), false)
})

/* ----------------------------------------------------------------- scope */

test('sessionScope validates the session id', () => {
  assert.deepEqual(sessionScope('s1'), { kind: 'session', sessionId: 's1' })
  assert.equal(sessionScope(''), null)
  assert.equal(sessionScope('  '), null)
  assert.equal(sessionScope(undefined), null)
})

/* ------------------------------------------------------------------ store */

test('buildSessionStoreOptions creates a fixed-session, non-polling store config', () => {
  const remote = createFakeRemote()
  const options = buildSessionStoreOptions({ remote, sessionId: 's1', visibility: null })
  assert.ok(options !== null)
  assert.equal(options.remote, remote)
  assert.deepEqual(options.initialScope, { kind: 'session', sessionId: 's1' })
  assert.equal(options.polling, false)
  assert.equal(options.visibility, null)
  assert.equal(buildSessionStoreOptions({ remote, sessionId: '' }), null)
  assert.equal(buildSessionStoreOptions({ remote: undefined, sessionId: 's1' }), null)
})

test('two session stores keep independent scopes', async () => {
  const remoteA = createFakeRemote()
  const remoteB = createFakeRemote()
  const storeA = createTriggerStore(buildSessionStoreOptions({ remote: remoteA, sessionId: 's1' }))
  const storeB = createTriggerStore(buildSessionStoreOptions({ remote: remoteB, sessionId: 's2' }))
  storeA.start()
  storeB.start()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(storeA.getSnapshot().scope, 'session')
  assert.equal(storeA.getSnapshot().sessionId, 's1')
  assert.equal(storeB.getSnapshot().sessionId, 's2')
  storeA.dispose()
  storeB.dispose()
})

/* --------------------------------------------------------------- stats */

test('sessionStats reads the dashboard counters defensively', () => {
  assert.deepEqual(
    sessionStats({ dashboard: { stats: { total: 5, active: 3, paused: 2 } } }),
    { total: 5, active: 3, paused: 2 },
  )
  assert.deepEqual(sessionStats({ dashboard: null }), { total: 0, active: 0, paused: 0 })
  assert.deepEqual(sessionStats(undefined), { total: 0, active: 0, paused: 0 })
  assert.deepEqual(sessionStats({ dashboard: { stats: { total: 'x' } } }), { total: 0, active: 0, paused: 0 })
})

/* ------------------------------------------------------- variables marking */

test('global variables are marked read-only only for the session panel', () => {
  const globalRow = { name: 'shared.counter', value: 1, scope: 'global' }
  const sessionRow = { name: 'local.counter', value: 2, scope: 'session' }

  assert.deepEqual(variableRowMode(globalRow, { markGlobalScope: true }), {
    marked: true,
    readonly: true,
    badgeKey: 'sessionPanel.globalVar',
  })
  assert.deepEqual(variableRowMode(sessionRow, { markGlobalScope: true }), {
    marked: false,
    readonly: false,
    badgeKey: null,
  })
  // The global page keeps today's behaviour (no marking, still editable via its
  // own scope resolution).
  assert.deepEqual(variableRowMode(globalRow, { markGlobalScope: false }), {
    marked: false,
    readonly: false,
    badgeKey: null,
  })
  assert.deepEqual(variableRowMode(globalRow, { markGlobalScope: true, scopeKind: 'global' }), {
    marked: false,
    readonly: false,
    badgeKey: null,
  })
})
