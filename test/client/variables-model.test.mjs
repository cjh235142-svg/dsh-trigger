/**
 * P6 variables model — pure logic for the variable tab.
 *
 * Covers scalar value parsing (boolean/number/string/null), display formatting,
 * read-only name detection (the client-side hint only; the Host stays
 * authoritative), local search, the write-request/confirm mapping and the
 * refresh reducer that discards stale responses after a write.
 *
 * No DOM and no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { VARIABLES } from '../../src/client/shared/fixtures.js'
import { runClientConfirmedWrite, runConfirmedWrite } from '../../src/client/shared/write.js'
import {
  RESERVED_VAR_NAMES,
  VARIABLES_DEBOUNCE_MS,
  VARIABLE_I18N_KEYS,
  createVariablesState,
  filterVars,
  formatVarValue,
  isReadOnlyName,
  parseVarValue,
  readOnlyHintKey,
  reduceVariables,
  truncateVarValue,
  valueTypeOf,
  varConfirmKey,
  varScopeMeta,
  variableWriteRequest,
  withValueType,
  writeScopeForItem,
} from '../../src/client/variables/model.js'
import { makeT } from './helpers.mjs'

const t = makeT(zh)

/* -------------------------------------------------------------- constants */

test('variable constants match the design decisions', () => {
  assert.equal(VARIABLES_DEBOUNCE_MS, 250)
  assert.deepEqual([...RESERVED_VAR_NAMES], ['executedToday', 'executedTotal', 'lastActionTime'])
})

test('VARIABLE_I18N_KEYS are non-empty and exist in both locales', () => {
  assert.ok(Array.isArray(VARIABLE_I18N_KEYS))
  assert.ok(VARIABLE_I18N_KEYS.length > 0)
  for (const key of VARIABLE_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
})

/* ------------------------------------------------------------- value type */

test('valueTypeOf recognizes the four contract scalars', () => {
  assert.equal(valueTypeOf(null), 'null')
  assert.equal(valueTypeOf(true), 'boolean')
  assert.equal(valueTypeOf(false), 'boolean')
  assert.equal(valueTypeOf(0), 'number')
  assert.equal(valueTypeOf(-2.5), 'number')
  assert.equal(valueTypeOf(''), 'string')
  assert.equal(valueTypeOf('x'), 'string')
})

test('valueTypeOf rejects non-scalar values', () => {
  assert.equal(valueTypeOf(undefined), 'invalid')
  assert.equal(valueTypeOf(Number.NaN), 'invalid')
  assert.equal(valueTypeOf(Number.POSITIVE_INFINITY), 'invalid')
  assert.equal(valueTypeOf({}), 'invalid')
  assert.equal(valueTypeOf([]), 'invalid')
})

/* ------------------------------------------------------------ parse value */

test('parseVarValue: string keeps the typed text, blank input clears to null', () => {
  assert.deepEqual(parseVarValue('string', 'hello'), { ok: true, value: 'hello' })
  assert.deepEqual(parseVarValue('string', '  padded '), { ok: true, value: '  padded ' })
  assert.deepEqual(parseVarValue('string', ''), { ok: true, value: null })
  assert.deepEqual(parseVarValue('string', '   '), { ok: true, value: null })
})

test('parseVarValue: number accepts finite numerics and blanks to null', () => {
  assert.deepEqual(parseVarValue('number', '42'), { ok: true, value: 42 })
  assert.deepEqual(parseVarValue('number', ' -2.5 '), { ok: true, value: -2.5 })
  assert.deepEqual(parseVarValue('number', '1e3'), { ok: true, value: 1000 })
  assert.deepEqual(parseVarValue('number', ''), { ok: true, value: null })
  assert.deepEqual(parseVarValue('number', 7), { ok: true, value: 7 })
})

test('parseVarValue: number rejects NaN and infinity', () => {
  for (const input of ['abc', 'NaN', 'Infinity', '-Infinity', '1,5', '1 2']) {
    const parsed = parseVarValue('number', input)
    assert.equal(parsed.ok, false, `expected rejection for ${input}`)
    assert.equal(parsed.error, 'variables.invalidNumber')
  }
})

test('parseVarValue: boolean accepts booleans and true/false text only', () => {
  assert.deepEqual(parseVarValue('boolean', true), { ok: true, value: true })
  assert.deepEqual(parseVarValue('boolean', false), { ok: true, value: false })
  assert.deepEqual(parseVarValue('boolean', 'true'), { ok: true, value: true })
  assert.deepEqual(parseVarValue('boolean', ' FALSE '), { ok: true, value: false })
  assert.deepEqual(parseVarValue('boolean', ''), { ok: true, value: null })
  for (const input of ['yes', '1', '0', 'no']) {
    const parsed = parseVarValue('boolean', input)
    assert.equal(parsed.ok, false, `expected rejection for ${input}`)
    assert.equal(parsed.error, 'variables.invalidBoolean')
  }
})

test('parseVarValue: null type always clears the value', () => {
  assert.deepEqual(parseVarValue('null', 'anything'), { ok: true, value: null })
  assert.deepEqual(parseVarValue('null', ''), { ok: true, value: null })
})

test('parseVarValue rejects unknown value types', () => {
  const parsed = parseVarValue('date', '2026-01-01')
  assert.equal(parsed.ok, false)
  assert.equal(parsed.error, 'variables.invalidType')
})

/* ----------------------------------------------------------- format value */

test('formatVarValue renders all four scalars through the locale', () => {
  assert.equal(formatVarValue(null, t), t('variables.nullValue'))
  assert.equal(formatVarValue(true, t), t('variables.valueTrue'))
  assert.equal(formatVarValue(false, t), t('variables.valueFalse'))
  assert.equal(formatVarValue(42, t), '42')
  assert.equal(formatVarValue('hello', t), 'hello')
  assert.equal(formatVarValue('', t), '')
})

test('formatVarValue falls back to a JSON-safe text for odd values', () => {
  assert.equal(formatVarValue({ a: 1 }, t), '{"a":1}')
  assert.equal(formatVarValue(undefined, t), t('variables.nullValue'))
})

test('truncateVarValue shortens long strings without splitting code points', () => {
  assert.equal(truncateVarValue('short', 10), 'short')
  assert.equal(truncateVarValue('abcdefghij', 10), 'abcdefghij')
  const shortened = truncateVarValue('abcdefghijk', 10)
  assert.equal(shortened.length <= 10, true)
  assert.equal(shortened.endsWith('…'), true)
  // A surrogate pair at the cut boundary is dropped, not halved.
  assert.equal(truncateVarValue('12345678\u{1F600}9', 10), '12345678…')
  assert.equal(truncateVarValue(null, 10), '')
})

/* ------------------------------------------------------------- read-only */

test('isReadOnlyName flags sys/ scope and reserved task-state names', () => {
  assert.equal(isReadOnlyName('sys/counter'), true)
  assert.equal(isReadOnlyName('sys/'), true)
  // Bare `sys` is an ordinary name: the Host only reserves the `sys/` scope
  // (B09 parseScopedName / resolveWriteTarget, design D-P6-10).
  assert.equal(isReadOnlyName('sys'), false)
  assert.equal(isReadOnlyName(' sys '), false)
  for (const name of RESERVED_VAR_NAMES) {
    assert.equal(isReadOnlyName(name), true)
    assert.equal(isReadOnlyName(` ${name} `), true)
  }
  assert.equal(isReadOnlyName('executedTodayX'), false)
  assert.equal(isReadOnlyName('global/counter'), false)
  assert.equal(isReadOnlyName('enabled'), false)
  assert.equal(isReadOnlyName(''), false)
  assert.equal(isReadOnlyName(null), false)
})

test('readOnlyHintKey only warns for names the Host will reject', () => {
  assert.equal(readOnlyHintKey('executedToday'), 'variables.readOnlyHint')
  assert.equal(readOnlyHintKey('sys/x'), 'variables.readOnlyHint')
  assert.equal(readOnlyHintKey('sys'), null)
  assert.equal(readOnlyHintKey('enabled'), null)
  assert.equal(readOnlyHintKey(''), null)
})

test('an existing read-only row gets the same hint while editing', () => {
  // The tab calls readOnlyHintKey(editor.name) for both create and edit; this
  // keeps the model-level guarantee that an edited `sys/…` row is hinted.
  assert.equal(readOnlyHintKey('sys/counter'), 'variables.readOnlyHint')
})

/* ----------------------------------------------------------------- scope */

test('varScopeMeta maps the two contract scopes', () => {
  assert.deepEqual(varScopeMeta('session'), { key: 'variables.scope.session', tone: 'accent' })
  assert.deepEqual(varScopeMeta('global'), { key: 'variables.scope.global', tone: 'muted' })
})

test('varScopeMeta defaults unknown scopes to session', () => {
  assert.equal(varScopeMeta(undefined).key, 'variables.scope.session')
  assert.equal(varScopeMeta('nope').key, 'variables.scope.session')
})

/* ---------------------------------------------------------------- search */

test('filterVars searches the bare name as a case-insensitive substring', () => {
  const items = VARIABLES.items
  assert.equal(filterVars(items, '').length, items.length)
  assert.deepEqual(filterVars(items, 'COUN').map((item) => item.name), ['counter'])
  assert.deepEqual(filterVars(items, 't').map((item) => item.name), ['counter', 'note'].sort())
  assert.deepEqual(filterVars(items, 'zzz'), [])
})

test('filterVars trims the query and never mutates the input', () => {
  const items = VARIABLES.items
  const snapshot = JSON.stringify(items)
  assert.deepEqual(filterVars(items, '  note  ').map((item) => item.name), ['note'])
  assert.equal(JSON.stringify(items), snapshot)
})

test('filterVars tolerates missing or malformed lists', () => {
  assert.deepEqual(filterVars(null, 'x'), [])
  assert.deepEqual(filterVars(undefined, 'x'), [])
  assert.deepEqual(filterVars([null, { name: 'ok' }, { value: 1 }], '').map((item) => item.name), ['ok'])
})

/* ------------------------------------------------------ write scope (P1) */

test('writeScopeForItem follows the row scope, not the dashboard', () => {
  const session = { kind: 'session', sessionId: 'session-a' }
  const global = { kind: 'global', sessionId: null }
  // A session-scope read merges the global items; editing that row writes global.
  assert.deepEqual(writeScopeForItem(session, { scope: 'global', name: 'counter' }), {
    kind: 'global',
    sessionId: null,
  })
  assert.deepEqual(writeScopeForItem(session, { scope: 'session', name: 'counter' }), {
    kind: 'session',
    sessionId: 'session-a',
  })
  // Global dashboard: every row is global, and a session row cannot be addressed
  // without a session id, so the safe fallback is global.
  assert.deepEqual(writeScopeForItem(global, { scope: 'global' }), { kind: 'global', sessionId: null })
  assert.deepEqual(writeScopeForItem(global, { scope: 'session', sessionId: 'session-z' }), {
    kind: 'session',
    sessionId: 'session-z',
  })
  assert.deepEqual(writeScopeForItem(global, { scope: 'session' }), { kind: 'global', sessionId: null })
})

test('writeScopeForItem falls back to the dashboard for the create row', () => {
  const session = { kind: 'session', sessionId: 'session-a' }
  assert.deepEqual(writeScopeForItem(session, { scope: 'session' }), {
    kind: 'session',
    sessionId: 'session-a',
  })
  assert.deepEqual(writeScopeForItem(session, null), { kind: 'session', sessionId: 'session-a' })
  assert.deepEqual(writeScopeForItem({ kind: 'session', sessionId: '' }, null), {
    kind: 'global',
    sessionId: null,
  })
  assert.deepEqual(writeScopeForItem(undefined, undefined), { kind: 'global', sessionId: null })
})

test('variableWriteRequest combines with writeScopeForItem for merged rows', () => {
  const session = { kind: 'session', sessionId: 'session-a' }
  const request = variableWriteRequest(
    writeScopeForItem(session, { scope: 'global' }),
    'counter',
    null,
  )
  assert.deepEqual(request, { scope: 'global', name: 'counter', value: null })
})

/* ------------------------------------------------------ type switching */

test('withValueType resets the input so stale text cannot fail the new type', () => {
  const stringDraft = { type: 'string', input: 'hello' }
  assert.deepEqual(withValueType(stringDraft, 'boolean'), { type: 'boolean', input: '' })
  assert.deepEqual(withValueType(stringDraft, 'number'), { type: 'number', input: '' })
  assert.deepEqual(withValueType({ type: 'boolean', input: 'true' }, 'string'), {
    type: 'string',
    input: '',
  })
  assert.deepEqual(withValueType(stringDraft, 'null'), { type: 'null', input: '' })
  // An unknown type never reaches the editor; the draft is returned untouched.
  assert.equal(withValueType(stringDraft, 'date'), stringDraft)
  // The reset input parses as a clear instead of `variables.invalidBoolean`.
  assert.deepEqual(parseVarValue('boolean', withValueType(stringDraft, 'boolean').input), {
    ok: true,
    value: null,
  })
})

/* --------------------------------------------------------- write request */

test('variableWriteRequest includes sessionId only in session scope', () => {
  assert.deepEqual(
    variableWriteRequest({ kind: 'session', sessionId: 'session-a' }, 'counter', 3),
    { scope: 'session', sessionId: 'session-a', name: 'counter', value: 3 },
  )
  assert.deepEqual(
    variableWriteRequest({ kind: 'global', sessionId: null }, 'counter', null),
    { scope: 'global', name: 'counter', value: null },
  )
})

test('varConfirmKey distinguishes deletion from other writes', () => {
  assert.equal(varConfirmKey('delete'), 'confirm.variableDelete')
  assert.equal(varConfirmKey('write'), 'confirm.variableWrite')
  assert.equal(varConfirmKey(undefined), 'confirm.variableWrite')
})

/* -------------------------------------------------------------- reducer */

test('variables reducer starts idle and becomes ready on success', () => {
  let state = createVariablesState()
  assert.equal(state.status, 'idle')
  assert.deepEqual(state.items, [])
  state = reduceVariables(state, { type: 'load', token: 1 })
  assert.equal(state.status, 'loading')
  assert.equal(state.token, 1)
  state = reduceVariables(state, {
    type: 'success',
    token: 1,
    items: VARIABLES.items,
    sessionId: 'session-a',
  })
  assert.equal(state.status, 'ready')
  assert.equal(state.items.length, 3)
  assert.equal(state.sessionId, 'session-a')
  assert.equal(state.error, null)
})

test('variables reducer keeps the previous items while refreshing', () => {
  let state = reduceVariables(createVariablesState(), { type: 'load', token: 1 })
  state = reduceVariables(state, { type: 'success', token: 1, items: VARIABLES.items, sessionId: null })
  state = reduceVariables(state, { type: 'load', token: 2 })
  assert.equal(state.status, 'loading')
  assert.equal(state.items.length, 3)
})

test('variables reducer discards stale responses from older tokens', () => {
  let state = reduceVariables(createVariablesState(), { type: 'load', token: 2 })
  const staleSuccess = reduceVariables(state, {
    type: 'success',
    token: 1,
    items: [{ name: 'old', value: 1, scope: 'session' }],
    sessionId: null,
  })
  assert.equal(staleSuccess, state)
  const staleError = reduceVariables(state, { type: 'error', token: 1, error: { code: 'x' } })
  assert.equal(staleError, state)
})

test('variables reducer stores errors only for the active token', () => {
  let state = reduceVariables(createVariablesState(), { type: 'load', token: 3 })
  state = reduceVariables(state, { type: 'error', token: 3, error: { code: 'trigger/storage-error' } })
  assert.equal(state.status, 'error')
  assert.equal(state.error.code, 'trigger/storage-error')
})

test('variables reducer: a post-write refresh wins over the pre-write read', () => {
  // Initial read (token 1) is still in flight when a write triggers token 2.
  let state = reduceVariables(createVariablesState(), { type: 'load', token: 2 })
  state = reduceVariables(state, {
    type: 'success',
    token: 2,
    items: [{ name: 'counter', value: 4, scope: 'global' }],
    sessionId: null,
  })
  // The older read resolves afterwards and must not resurrect stale data.
  state = reduceVariables(state, {
    type: 'success',
    token: 1,
    items: [{ name: 'counter', value: 3, scope: 'global' }],
    sessionId: null,
  })
  assert.deepEqual(state.items, [{ name: 'counter', value: 4, scope: 'global' }])
})

/* -------------------------------------------------------- confirm mapping */

test('runConfirmedWrite retries once with confirmed:true after approval', async () => {
  const seen = []
  const remote = {
    async setVariable(request) {
      seen.push(request)
      if (request.confirmed === true) return { name: request.name, value: request.value }
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'variable.write' }
      throw error
    },
  }
  const prompts = []
  const outcome = await runConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { scope: 'global', name: 'counter', value: 4 },
    confirm: async (action, params) => {
      prompts.push({ action, params })
      return true
    },
    confirmParams: { name: 'counter' },
  })
  assert.equal(outcome.ok, true)
  assert.deepEqual(seen, [
    { scope: 'global', name: 'counter', value: 4 },
    { scope: 'global', name: 'counter', value: 4, confirmed: true },
  ])
  assert.deepEqual(prompts, [{ action: 'variable.write', params: { name: 'counter' } }])
})

test('runConfirmedWrite reports cancellation without an error', async () => {
  const remote = {
    async setVariable() {
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'variable.write' }
      throw error
    },
  }
  const outcome = await runConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { name: 'sys/x', value: 1 },
    confirm: async () => false,
  })
  assert.deepEqual(outcome, { ok: false, cancelled: true })
})

test('runConfirmedWrite normalizes non-confirm failures', async () => {
  const remote = {
    async setVariable() {
      const error = new Error('只读')
      error.code = 'trigger/invalid-input'
      throw error
    },
  }
  const outcome = await runConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { name: 'sys/x', value: 1 },
    confirm: async () => true,
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.cancelled, false)
  assert.equal(outcome.error.code, 'trigger/invalid-input')
  assert.equal(outcome.error.message, '只读')
})

/* ------------------------------------------------- delete flow (P1) */

test('variable delete always asks the client first and writes null to the row scope', async () => {
  const events = []
  const remote = {
    async setVariable(request) {
      events.push(['write', request])
      return { name: request.name, value: request.value }
    },
  }
  const scopeInfo = { kind: 'session', sessionId: 'session-a' }
  const item = { name: 'counter', value: 3, scope: 'global' }
  const writeScope = writeScopeForItem(scopeInfo, item)
  const outcome = await runClientConfirmedWrite({
    remote,
    method: 'setVariable',
    request: variableWriteRequest(writeScope, item.name, null),
    confirm: async (action, params) => {
      events.push(['confirm', action, params])
      return true
    },
    confirmParams: { name: 'counter', messageKey: varConfirmKey('delete') },
  })
  assert.equal(outcome.ok, true)
  assert.deepEqual(events[0], [
    'confirm',
    undefined,
    { name: 'counter', messageKey: 'confirm.variableDelete' },
  ])
  assert.deepEqual(events[1], [
    'write',
    { scope: 'global', name: 'counter', value: null },
  ])
})

test('a declined variable delete never calls setVariable', async () => {
  let calls = 0
  const outcome = await runClientConfirmedWrite({
    remote: {
      async setVariable() {
        calls += 1
        return {}
      },
    },
    method: 'setVariable',
    request: { scope: 'session', sessionId: 'session-a', name: 'counter', value: null },
    confirm: async () => false,
  })
  assert.deepEqual(outcome, { ok: false, cancelled: true })
  assert.equal(calls, 0)
})

test('a Host ask after the client confirm asks again and retries confirmed', async () => {
  const seen = []
  const prompts = []
  const remote = {
    async setVariable(request) {
      seen.push(request)
      if (request.confirmed === true) return { deleted: true }
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'variable.write' }
      throw error
    },
  }
  const outcome = await runClientConfirmedWrite({
    remote,
    method: 'setVariable',
    request: { scope: 'global', name: 'counter', value: null },
    confirm: async (action, params) => {
      prompts.push({ action, params })
      return true
    },
    confirmParams: { name: 'counter', messageKey: 'confirm.variableDelete' },
  })
  assert.equal(outcome.ok, true)
  assert.equal(prompts.length, 2)
  assert.deepEqual(prompts[0], {
    action: undefined,
    params: { name: 'counter', messageKey: 'confirm.variableDelete' },
  })
  assert.equal(prompts[1].action, 'variable.write')
  assert.deepEqual(seen, [
    { scope: 'global', name: 'counter', value: null },
    { scope: 'global', name: 'counter', value: null, confirmed: true },
  ])
})

/* ------------------------------------- P9 session-panel global marking */

test('session panel marks global variables as read-only rows', async () => {
  const { variableRowMode } = await import('../../src/client/session/session-model.js')
  const globalRow = { name: 'shared.counter', value: 1, scope: 'global' }
  const sessionRow = { name: 'local.counter', value: 2, scope: 'session' }
  assert.deepEqual(variableRowMode(globalRow, { markGlobalScope: true }), {
    marked: true,
    readonly: true,
    badgeKey: 'sessionPanel.globalVar',
  })
  assert.equal(variableRowMode(sessionRow, { markGlobalScope: true }).marked, false)
  // Default (global page) must not change behaviour.
  assert.equal(variableRowMode(globalRow, { markGlobalScope: false }).readonly, false)
  // A global-scope dashboard never marks anything.
  assert.equal(variableRowMode(globalRow, { markGlobalScope: true, scopeKind: 'global' }).marked, false)
})
