/**
 * P3 shared/remote.js — 24-method forwarding, error normalization, confirm flow.
 *
 * The expected method list is read from the frozen contract's shared method
 * table (`src/ui-api/remote-spec.js`), which is the one Host/Client-shared
 * module the frontend is allowed to import.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import {
  INVOCATION_SPECS,
  REMOTE_NAMESPACE,
} from '../../src/ui-api/remote-spec.js'
import {
  CONFIRM_REQUIRED,
  REMOTE_METHODS,
  UiCancelled,
  createTriggerRemote,
  isConfirmRequired,
  normalizeRemoteError,
  withConfirm,
} from '../../src/client/shared/remote.js'

const CONTRACT_METHODS = INVOCATION_SPECS.map((spec) => spec.method)

/** A fake host namespace recording every call with its original request. */
function createHostNamespace() {
  const calls = []
  const trigger = {}
  for (const method of CONTRACT_METHODS) {
    trigger[method] = async (request) => {
      calls.push({ method, request })
      return { method, request }
    }
  }
  return { trigger, calls }
}

test('REMOTE_METHODS matches the frozen contract method table', () => {
  assert.equal(REMOTE_NAMESPACE, 'trigger')
  assert.equal(REMOTE_METHODS.length, 24)
  assert.deepEqual([...REMOTE_METHODS], CONTRACT_METHODS)
})

test('createTriggerRemote forwards all 24 methods unchanged', async () => {
  const host = createHostNamespace()
  const remote = createTriggerRemote({ ctx: { remote: host } })
  assert.deepEqual(Object.keys(remote).sort(), [...CONTRACT_METHODS].sort())

  const zeroArg = new Set(
    INVOCATION_SPECS.filter((spec) => spec.parameters.length === 0).map((spec) => spec.method),
  )
  for (const method of CONTRACT_METHODS) {
    const request = { method, nested: { value: 1 } }
    const result = await remote[method](request)
    assert.equal(host.calls.at(-1).method, method)
    if (zeroArg.has(method)) {
      // Typert enforces exact argument counts: zero-parameter methods are called
      // with no argument at all.
      assert.equal(host.calls.at(-1).request, undefined, `${method} forwards no argument`)
      continue
    }
    // Identity: no copying, renaming, or defaults.
    assert.equal(host.calls.at(-1).request, request)
    assert.equal(result.request, request)
  }
})

test('createTriggerRemote preserves omitted arguments as undefined', async () => {
  const host = createHostNamespace()
  const remote = createTriggerRemote({ ctx: { remote: host } })
  await remote.pools()
  await remote.changes()
  assert.equal(host.calls.at(-2).request, undefined)
  assert.equal(host.calls.at(-1).request, undefined)
})

test('createTriggerRemote calls zero-parameter methods without an argument', async () => {
  const host = createHostNamespace()
  const remote = createTriggerRemote({ ctx: { remote: host } })
  await remote.catalogSessions()
  await remote.pools()
  await remote.security()
  await remote.runtimeInfo()
  assert.deepEqual(host.calls.map((call) => call.request), [undefined, undefined, undefined, undefined])
})

test('createTriggerRemote unwraps Typert RemoteResult and throws its error', async () => {
  const host = {
    dashboard: async () => ({ ok: true, value: { items: [1] } }),
    pools: async () => ({ ok: false, error: { code: 'trigger/storage-error', message: 'boom' } }),
  }
  const remote = createTriggerRemote({ ctx: { remote: { trigger: host } } })
  assert.deepEqual(await remote.dashboard({ from: 1, to: 2 }), { items: [1] })
  await assert.rejects(remote.pools(), (error) => error.code === 'trigger/storage-error')
})

test('createTriggerRemote honours a non-default namespace', async () => {
  const host = { other: { dashboard: async (request) => request } }
  const remote = createTriggerRemote({ ctx: { remote: host }, namespace: 'other' })
  assert.deepEqual(await remote.dashboard({ from: 1, to: 2 }), { from: 1, to: 2 })
})

test('createTriggerRemote rejects a missing namespace service', () => {
  assert.throws(() => createTriggerRemote({ ctx: { remote: {} } }), /remote\.trigger/)
})

test('normalizeRemoteError keeps code, message and confirm action', () => {
  const error = {
    isDSHRemoteError: true,
    code: 'trigger/confirm-required',
    message: 'needs confirmation',
    details: { action: 'task.delete' },
  }
  assert.deepEqual(normalizeRemoteError(error), {
    code: 'trigger/confirm-required',
    message: 'needs confirmation',
    action: 'task.delete',
  })
})

test('normalizeRemoteError drops non-string actions', () => {
  const normalized = normalizeRemoteError({
    code: 'trigger/not-found',
    message: 'gone',
    details: { action: 42 },
  })
  assert.deepEqual(normalized, { code: 'trigger/not-found', message: 'gone' })
  assert.equal('action' in normalized, false)
})

test('normalizeRemoteError maps non-remote failures to unknown', () => {
  assert.deepEqual(normalizeRemoteError(new Error('boom')), { code: 'unknown', message: 'boom' })
  assert.deepEqual(normalizeRemoteError(undefined), { code: 'unknown', message: '' })
  assert.deepEqual(normalizeRemoteError({ code: '', message: 'x' }), { code: 'unknown', message: 'x' })
})

test('isConfirmRequired only matches the contract code', () => {
  assert.equal(isConfirmRequired({ code: CONFIRM_REQUIRED }), true)
  assert.equal(isConfirmRequired({ code: 'trigger/forbidden' }), false)
  assert.equal(isConfirmRequired(new Error('x')), false)
  assert.equal(CONFIRM_REQUIRED, 'trigger/confirm-required')
})

test('withConfirm retries once with confirmed:true after approval', async () => {
  const requests = []
  const calls = []
  const error = { code: CONFIRM_REQUIRED, message: 'ask', details: { action: 'task.delete' } }
  const result = await withConfirm(
    async (options) => {
      requests.push(options)
      if (options?.confirmed !== true) throw error
      return 'deleted'
    },
    async (action, normalized) => {
      calls.push({ action, code: normalized.code })
      return true
    },
  )
  assert.equal(result, 'deleted')
  assert.deepEqual(calls, [{ action: 'task.delete', code: CONFIRM_REQUIRED }])
  assert.equal(requests.length, 2)
  assert.equal(requests[0], undefined)
  assert.deepEqual(requests[1], { confirmed: true })
})

test('withConfirm throws UiCancelled when the user declines', async () => {
  let calls = 0
  await assert.rejects(
    withConfirm(
      async () => {
        calls += 1
        throw { code: CONFIRM_REQUIRED, details: { action: 'pool.write' } }
      },
      async () => false,
    ),
    (error) => {
      assert.ok(error instanceof UiCancelled)
      assert.equal(error.code, 'ui/cancelled')
      assert.equal(error.action, 'pool.write')
      return true
    },
  )
  assert.equal(calls, 1)
})

test('withConfirm rethrows unrelated errors untouched', async () => {
  const other = Object.assign(new Error('nope'), { code: 'trigger/forbidden' })
  await assert.rejects(
    withConfirm(async () => {
      throw other
    }, async () => true),
    (error) => error === other,
  )
})

test('withConfirm works with a synchronous confirm callback', async () => {
  const result = await withConfirm(
    async (options) => {
      if (options?.confirmed !== true) throw { code: CONFIRM_REQUIRED, details: { action: 'a' } }
      return 7
    },
    () => true,
  )
  assert.equal(result, 7)
})

test('withConfirm asks even when confirm-required omits details', async () => {
  let asked = 0
  await withConfirm(
    async (options) => {
      if (options?.confirmed !== true) throw { code: CONFIRM_REQUIRED }
      return 'ok'
    },
    (action) => {
      asked += 1
      assert.equal(action, undefined)
      return true
    },
  )
  assert.equal(asked, 1)
})
