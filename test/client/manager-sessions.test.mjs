/**
 * Global "sessions" tab model — session aggregation, ordering, labels and the
 * click-to-open navigation contract (no React/DOM).
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  collectActiveSessions,
  countOf,
  openSessionPage,
  sessionLabel,
  timeOf,
} from '../../src/client/manager/sessions-model.js'
import { makeT } from './helpers.mjs'

const t = makeT(zh)

/** Build a store-shaped sessions snapshot. */
function snapshot(rows) {
  const bySessionId = {}
  rows.forEach((row, index) => {
    const key = row !== null && typeof row === 'object' && typeof row.sessionId === 'string' && row.sessionId !== ''
      ? row.sessionId
      : `row-${index}`
    bySessionId[key] = row
  })
  return { bySessionId, global: { total: 0, active: 0, nextAt: null }, status: 'ready', error: null }
}

test('collectActiveSessions keeps only sessions with enabled triggers', () => {
  const rows = collectActiveSessions(snapshot([
    { sessionId: 'sess-a', active: 2, total: 3, nextAt: 3000 },
    { sessionId: 'sess-b', active: 0, total: 1, nextAt: 1000 },
    { sessionId: 'sess-c', active: 1, total: 1, nextAt: null },
  ]))
  assert.deepEqual(rows.map((row) => row.sessionId), ['sess-a', 'sess-c'])
  assert.deepEqual(rows[0], { sessionId: 'sess-a', active: 2, total: 3, nextAt: 3000 })
})

test('collectActiveSessions sorts by next run, then active count, then id', () => {
  const rows = collectActiveSessions(snapshot([
    { sessionId: 'no-next-b', active: 1, total: 1, nextAt: null },
    { sessionId: 'later', active: 5, total: 5, nextAt: 5000 },
    { sessionId: 'soon', active: 1, total: 2, nextAt: 1000 },
    { sessionId: 'no-next-a', active: 3, total: 3, nextAt: null },
  ]))
  assert.deepEqual(rows.map((row) => row.sessionId), ['soon', 'later', 'no-next-a', 'no-next-b'])
})

test('collectActiveSessions drops malformed rows and tolerates missing data', () => {
  const rows = collectActiveSessions(snapshot([
    { sessionId: '', active: 1, total: 1, nextAt: 1 },
    { sessionId: 'bad-active', active: '1', total: 1, nextAt: 1 },
    { sessionId: 'ok', active: 1, total: 2, nextAt: 1 },
    null,
    'nope',
  ]))
  assert.deepEqual(rows.map((row) => row.sessionId), ['ok'])
  assert.deepEqual(collectActiveSessions(null), [])
  assert.deepEqual(collectActiveSessions({ bySessionId: 'oops' }), [])
})

test('collectActiveSessions hides archived sessions without hiding others', () => {
  const sessions = snapshot([
    { sessionId: 'archived', active: 2, total: 2, nextAt: 1000 },
    { sessionId: 'kept', active: 1, total: 1, nextAt: 2000 },
  ])
  assert.deepEqual(
    collectActiveSessions(sessions, (sessionId) => sessionId === 'archived').map((row) => row.sessionId),
    ['kept'],
  )
  // A throwing predicate degrades to "not archived" rather than dropping rows.
  assert.deepEqual(
    collectActiveSessions(sessions, () => { throw new Error('workspace store broke') }).map((row) => row.sessionId),
    ['archived', 'kept'],
  )
})

test('countOf/timeOf clamp malformed numeric fields', () => {
  assert.equal(countOf(3), 3)
  assert.equal(countOf(-1), 0)
  assert.equal(countOf(1.5), 0)
  assert.equal(countOf('3'), 0)
  assert.equal(countOf(undefined), 0)
  assert.equal(timeOf(123), 123)
  assert.equal(timeOf(Number.NaN), null)
  assert.equal(timeOf('123'), null)
  assert.equal(timeOf(null), null)
})

test('sessionLabel prefers the shell session title and falls back to a short id', () => {
  const row = { sessionId: 'session-1234567890' }
  assert.equal(sessionLabel(row, () => '杭州天气', t), '杭州天气')
  assert.equal(sessionLabel(row, () => '   ', t), '未命名会话 · session-')
  assert.equal(sessionLabel(row, () => '', t), '未命名会话 · session-')
  assert.equal(sessionLabel(row, () => { throw new Error('boom') }, t), '未命名会话 · session-')
  assert.equal(sessionLabel(row, undefined, t), '未命名会话 · session-')
})

test('openSessionPage calls the nav service with the list page', () => {
  const calls = []
  const pageNav = {
    openSessionPanel(sessionId, options) {
      calls.push([sessionId, options])
    },
  }
  assert.equal(openSessionPage(pageNav, 'sess-1'), true)
  assert.deepEqual(calls, [['sess-1', { page: 'list' }]])
  assert.equal(openSessionPage(pageNav, ''), false)
  assert.equal(openSessionPage(null, 'sess-1'), false)
  assert.equal(openSessionPage({}, 'sess-1'), false)
  assert.equal(openSessionPage({
    openSessionPanel() {
      throw new Error('sidebar unavailable')
    },
  }, 'sess-1'), false)
})

test('sessions tab copy exists in both locales', () => {
  const keys = [
    'tabs.sessions',
    'sessions.hint',
    'sessions.empty',
    'sessions.emptyDesc',
    'sessions.col.session',
    'sessions.col.active',
    'sessions.col.total',
    'sessions.col.nextAt',
    'sessions.unknown',
  ]
  for (const key of keys) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
    assert.notEqual(zh[key], '', `empty zh ${key}`)
    assert.notEqual(en[key], '', `empty en ${key}`)
  }
})
