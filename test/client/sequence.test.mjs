/**
 * P4 audit fix — `shared/sequence.js`: latest-request-wins tokens behind
 * `useAsync`. Pure logic, no React or DOM.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { createRequestSequence } from '../../src/client/shared/sequence.js'

test('only the newest request token stays current', () => {
  const sequence = createRequestSequence()
  assert.equal(sequence.current(), 0)
  assert.equal(sequence.isCurrent(0), true)

  const first = sequence.next()
  const second = sequence.next()
  assert.equal(sequence.current(), second)
  assert.equal(sequence.isCurrent(first), false)
  assert.equal(sequence.isCurrent(second), true)
})

test('cancel invalidates every in-flight token', () => {
  const sequence = createRequestSequence()
  const token = sequence.next()
  sequence.cancel()
  assert.equal(sequence.isCurrent(token), false)
  // A run started after cancellation becomes the new current run.
  const restarted = sequence.next()
  assert.equal(sequence.isCurrent(restarted), true)
  assert.equal(sequence.isCurrent(token), false)
})

test('a stale response is dropped instead of overwriting the newer one', () => {
  // Mirrors the useAsync rule: publish only when the token is still current.
  const sequence = createRequestSequence()
  const published = []

  function settle(token, value) {
    if (sequence.isCurrent(token)) published.push(value)
  }

  const slow = sequence.next() // e.g. old taskId read
  const fast = sequence.next() // e.g. user switched taskId
  settle(fast, 'new-task')
  settle(slow, 'old-task')

  assert.deepEqual(published, ['new-task'])
})

test('a stale rejection also cannot clobber the latest state', () => {
  const sequence = createRequestSequence()
  const events = []

  function settle(token, outcome) {
    if (!sequence.isCurrent(token)) return
    events.push(outcome)
  }

  const old = sequence.next()
  const latest = sequence.next()
  settle(latest, 'ready')
  settle(old, 'error')

  assert.deepEqual(events, ['ready'])
})
