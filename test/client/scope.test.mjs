/**
 * P3 manager/scope.js — current-session detection and global fallback (design
 * §8). Pure Node, no Shell or DOM.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  activeSessionIdFromSnapshot,
  readCurrentSessionId,
  resolveActiveSessionId,
  resolveDefaultScope,
  scopeForSessionId,
} from '../../src/client/manager/scope.js'

/**
 * @param {Record<string, any>} byId
 */
function sessionsContext(byId) {
  return {
    get(name) {
      assert.equal(name, 'sessions')
      return { list: { getSnapshot: () => ({ byId }) } }
    },
  }
}

test('resolveActiveSessionId returns the session retained by the main view', () => {
  const ctx = sessionsContext({
    'sess-1': { id: 'sess-1', retainedBy: { mainView: 0 } },
    'sess-2': { id: 'sess-2', retainedBy: { mainView: 2 } },
  })
  assert.equal(resolveActiveSessionId(ctx), 'sess-2')
})

test('resolveActiveSessionId returns null when no main-view session is retained', () => {
  assert.equal(resolveActiveSessionId(sessionsContext({})), null)
  assert.equal(
    resolveActiveSessionId(sessionsContext({ 'sess-1': { id: 'sess-1', retainedBy: { mainView: 0 } } })),
    null,
  )
  assert.equal(resolveActiveSessionId(sessionsContext({ 'sess-1': { id: '' , retainedBy: { mainView: 1 } } })), null)
})

test('resolveActiveSessionId swallows a missing/broken shell context', () => {
  assert.equal(resolveActiveSessionId(null), null)
  assert.equal(resolveActiveSessionId({}), null)
  assert.equal(resolveActiveSessionId({ get: () => null }), null)
  assert.equal(resolveActiveSessionId({ get: () => ({ list: {} }) }), null)
  assert.equal(
    resolveActiveSessionId({
      get() {
        throw new Error('shell unavailable')
      },
    }),
    null,
  )
})

test('activeSessionIdFromSnapshot reads the sessions.list projection', () => {
  assert.equal(
    activeSessionIdFromSnapshot({
      byId: { a: { id: 'a', retainedBy: { mainView: 1 } } },
    }),
    'a',
  )
  assert.equal(activeSessionIdFromSnapshot({ byId: {} }), null)
  assert.equal(activeSessionIdFromSnapshot(null), null)
  assert.equal(activeSessionIdFromSnapshot({ byId: null }), null)
  assert.equal(
    activeSessionIdFromSnapshot({ byId: { a: { id: 'a', retainedBy: { mainView: 0 } } } }),
    null,
  )
  const throwing = {
    get byId() {
      throw new Error('projection replaced')
    },
  }
  assert.equal(activeSessionIdFromSnapshot(throwing), null)
})

test('scopeForSessionId falls back to global for missing/empty ids', () => {
  assert.deepEqual(scopeForSessionId('sess-1'), { kind: 'session', sessionId: 'sess-1' })
  assert.deepEqual(scopeForSessionId(null), { kind: 'global', sessionId: null })
  assert.deepEqual(scopeForSessionId(undefined), { kind: 'global', sessionId: null })
  assert.deepEqual(scopeForSessionId(''), { kind: 'global', sessionId: null })
  assert.deepEqual(scopeForSessionId(42), { kind: 'global', sessionId: null })
})

test('readCurrentSessionId is defensive across the slot boundary', () => {
  assert.equal(readCurrentSessionId(() => 'sess-1'), 'sess-1')
  assert.equal(readCurrentSessionId(() => ''), null)
  assert.equal(readCurrentSessionId(() => null), null)
  assert.equal(readCurrentSessionId(undefined), null)
  assert.equal(
    readCurrentSessionId(() => {
      throw new Error('session switched')
    }),
    null,
  )
})

test('resolveDefaultScope combines detection and fallback', () => {
  assert.deepEqual(
    resolveDefaultScope(sessionsContext({ 'sess-7': { id: 'sess-7', retainedBy: { mainView: 1 } } })),
    { kind: 'session', sessionId: 'sess-7' },
  )
  assert.deepEqual(resolveDefaultScope(sessionsContext({})), { kind: 'global', sessionId: null })
})
