/**
 * P6 shared write helper — confirm flow edge cases.
 *
 * The tab tests cover the happy path (ask → approve → retry with
 * `confirmed:true`) and cancellation. These cases pin the branches the audit
 * flagged: a missing Remote method and a Host deny must fail without a retry or
 * a confirmation prompt, and a client-confirmed delete must still honour a Host
 * ask afterwards.
 *
 * No DOM and no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  runClientConfirmedWrite,
  runConfirmedWrite,
} from '../../src/client/shared/write.js'

function confirmRequiredError() {
  const error = new Error('confirm')
  error.code = 'trigger/confirm-required'
  error.details = { action: 'variable.write' }
  return error
}

/* ------------------------------------------------------ missing method */

test('runConfirmedWrite fails closed when the Remote method is missing', async () => {
  let prompted = 0
  const outcome = await runConfirmedWrite({
    remote: {},
    method: 'setVariable',
    request: { scope: 'global', name: 'counter', value: 1 },
    confirm: async () => {
      prompted += 1
      return true
    },
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.cancelled, false)
  assert.equal(outcome.error.code, 'trigger/forbidden')
  assert.match(outcome.error.message, /remote\.setVariable/)
  assert.equal(prompted, 0)
})

test('runConfirmedWrite rejects a non-function Remote property', async () => {
  const outcome = await runConfirmedWrite({
    remote: { setVariable: 'nope' },
    method: 'setVariable',
    request: { name: 'x', value: 1 },
    confirm: async () => true,
  })
  assert.equal(outcome.error.code, 'trigger/forbidden')
})

/* --------------------------------------------------------------- deny */

test('a Host deny is reported once and never retried or confirmed', async () => {
  let calls = 0
  let prompted = 0
  const outcome = await runConfirmedWrite({
    remote: {
      async setVariable() {
        calls += 1
        const error = new Error('denied')
        error.code = 'remote-access/denied'
        throw error
      },
    },
    method: 'setVariable',
    request: { scope: 'session', sessionId: 'session-a', name: 'counter', value: 2 },
    confirm: async () => {
      prompted += 1
      return true
    },
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.cancelled, false)
  assert.equal(outcome.error.code, 'remote-access/denied')
  assert.equal(calls, 1)
  assert.equal(prompted, 0)
})

test('a deny after a confirm-required retry is not retried a second time', async () => {
  const seen = []
  const remote = {
    async setVariable(request) {
      seen.push(request)
      if (request.confirmed === true) {
        const error = new Error('denied')
        error.code = 'trigger/forbidden'
        throw error
      }
      throw confirmRequiredError()
    },
  }
  const outcome = await runConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { scope: 'global', name: 'counter', value: 1 },
    confirm: async () => true,
  })
  assert.equal(outcome.error.code, 'trigger/forbidden')
  assert.equal(seen.length, 2)
  assert.equal(seen[1].confirmed, true)
})

/* --------------------------------------------- client-first confirmation */

test('runClientConfirmedWrite asks before writing even when the Host allows', async () => {
  const events = []
  const remote = {
    async setVariable(request) {
      events.push(['write', request])
      return { ok: true }
    },
  }
  const outcome = await runClientConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { scope: 'session', sessionId: 'session-a', name: 'counter', value: null },
    confirm: async (action, params) => {
      events.push(['confirm', action, params])
      return true
    },
    confirmParams: { name: 'counter' },
  })
  assert.equal(outcome.ok, true)
  assert.equal(events.length, 2)
  assert.deepEqual(events[0], ['confirm', undefined, { name: 'counter' }])
  assert.deepEqual(events[1], [
    'write',
    { scope: 'session', sessionId: 'session-a', name: 'counter', value: null },
  ])
})

test('runClientConfirmedWrite returns a cancellation when the client declines', async () => {
  let calls = 0
  const outcome = await runClientConfirmedWrite({
    remote: {
      async setVariable() {
        calls += 1
        return {}
      },
    },
    method: 'setVariable',
    request: { name: 'counter', value: null },
    confirm: async () => false,
  })
  assert.deepEqual(outcome, { ok: false, cancelled: true })
  assert.equal(calls, 0)
})

test('runClientConfirmedWrite still honours a Host ask after the client confirm', async () => {
  const seen = []
  let prompted = 0
  const remote = {
    async setVariable(request) {
      seen.push(request)
      if (request.confirmed === true) return { ok: true }
      throw confirmRequiredError()
    },
  }
  const outcome = await runClientConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { scope: 'global', name: 'counter', value: null },
    confirm: async () => {
      prompted += 1
      return true
    },
    confirmParams: { name: 'counter' },
  })
  assert.equal(outcome.ok, true)
  assert.equal(prompted, 2)
  assert.equal(seen.length, 2)
  assert.equal(seen[1].confirmed, true)
})

test('runClientConfirmedWrite fails closed without a confirm function', async () => {
  let calls = 0
  const outcome = await runClientConfirmedWrite({
    remote: {
      async setVariable() {
        calls += 1
        return {}
      },
    },
    method: 'setVariable',
    request: { name: 'counter', value: null },
  })
  assert.deepEqual(outcome, { ok: false, cancelled: true })
  assert.equal(calls, 0)
})
