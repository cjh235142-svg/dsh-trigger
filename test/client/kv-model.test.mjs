/**
 * P11 KV model — pure logic for the key-value tab.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  KV_I18N_KEYS,
  KV_VALUE_LIMIT,
  createKvState,
  filterKv,
  formatKvValue,
  kvConfirmKey,
  kvDeleteRequest,
  kvScopeMeta,
  kvWriteRequest,
  parseKvValue,
  reduceKv,
  truncateKvValue,
  utf8Bytes,
  validateKvKey,
  valueTypeOf,
  writeScopeForItem,
} from '../../src/client/kv/model.js'

const t = (key, params) => {
  const text = zh[key] ?? key
  return params === undefined
    ? text
    : text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
}

test('valueTypeOf maps KV scalars', () => {
  assert.equal(valueTypeOf('x'), 'string')
  assert.equal(valueTypeOf(1), 'number')
  assert.equal(valueTypeOf(true), 'boolean')
  assert.equal(valueTypeOf(null), 'invalid')
  assert.equal(valueTypeOf(Number.NaN), 'invalid')
  assert.equal(valueTypeOf({}), 'invalid')
})

test('validateKvKey mirrors the Host key grammar', () => {
  for (const key of ['weather.last', 'weather_2', '_private', 'a.b.c']) {
    assert.equal(validateKvKey(key), null, key)
  }
  for (const key of ['', '  ', 'weather-last', 'weather:last', 'weather..last', '.hidden', 'a b', 'a/b', 'x'.repeat(129)]) {
    assert.notEqual(validateKvKey(key), null, key)
  }
  assert.equal(validateKvKey('a'.repeat(129)), 'kv.invalidKeyTooLong')
})

test('parseKvValue keeps empty strings, parses numbers/booleans, rejects bad input', () => {
  assert.deepEqual(parseKvValue('string', ''), { ok: true, value: '' })
  assert.deepEqual(parseKvValue('string', 'hello'), { ok: true, value: 'hello' })
  assert.deepEqual(parseKvValue('number', ' 23.5 '), { ok: true, value: 23.5 })
  assert.deepEqual(parseKvValue('number', ''), { ok: false, error: 'kv.invalidNumber' })
  assert.deepEqual(parseKvValue('number', 'abc'), { ok: false, error: 'kv.invalidNumber' })
  assert.deepEqual(parseKvValue('boolean', 'true'), { ok: true, value: true })
  assert.deepEqual(parseKvValue('boolean', 'FALSE'), { ok: true, value: false })
  assert.deepEqual(parseKvValue('boolean', 'yes'), { ok: false, error: 'kv.invalidBoolean' })
  assert.deepEqual(parseKvValue('null', ''), { ok: false, error: 'kv.invalidType' })
  assert.deepEqual(parseKvValue('string', 'x'.repeat(8193)), { ok: false, error: 'kv.valueTooLong' })
  assert.equal(utf8Bytes('中'), 3)
  assert.deepEqual(parseKvValue('string', '中'.repeat(2730)), { ok: true, value: '中'.repeat(2730) })
})

test('formatKvValue / truncateKvValue render scalars for the table', () => {
  assert.equal(formatKvValue(true, t), 'true')
  assert.equal(formatKvValue(false, t), 'false')
  assert.equal(formatKvValue(23.5, t), '23.5')
  assert.equal(formatKvValue('hello', t), 'hello')
  assert.equal(formatKvValue(null, t), '')

  assert.equal(truncateKvValue('short'), 'short')
  const long = 'a'.repeat(KV_VALUE_LIMIT + 10)
  const cut = truncateKvValue(long)
  assert.equal(cut.length, KV_VALUE_LIMIT)
  assert.ok(cut.endsWith('…'))
  // Surrogate pair at the cut boundary must not be split.
  const emoji = `${'a'.repeat(KV_VALUE_LIMIT - 2)}😀xx`
  const truncated = truncateKvValue(emoji)
  assert.ok(truncated.endsWith('…'))
  const lastCode = truncated.charCodeAt(truncated.length - 2)
  assert.ok(lastCode < 0xd800 || lastCode > 0xdbff, 'no dangling high surrogate')
})

test('filterKv searches the key case-insensitively', () => {
  const items = [
    { key: 'Weather.Last', value: 1, scope: 'global', updatedAt: null },
    { key: 'counter', value: 2, scope: 'session', updatedAt: null },
    { key: '', value: 3, scope: 'session', updatedAt: null },
  ]
  assert.equal(filterKv(items, '').length, 3)
  assert.deepEqual(filterKv(items, 'WEATHER').map((item) => item.key), ['Weather.Last'])
  assert.deepEqual(filterKv(items, 'nope'), [])
  assert.deepEqual(filterKv(null, 'x'), [])
})

test('writeScopeForItem / requests target the row scope', () => {
  const dashboard = { kind: 'session', sessionId: 'sess-1' }
  assert.deepEqual(writeScopeForItem(dashboard, { scope: 'global' }), { kind: 'global', sessionId: null })
  assert.deepEqual(writeScopeForItem(dashboard, { scope: 'session' }), { kind: 'session', sessionId: 'sess-1' })
  assert.deepEqual(writeScopeForItem({ kind: 'global', sessionId: null }, { scope: 'session' }), {
    kind: 'global',
    sessionId: null,
  })

  assert.deepEqual(kvWriteRequest({ kind: 'session', sessionId: 'sess-1' }, 'x', 5), {
    scope: 'session',
    sessionId: 'sess-1',
    key: 'x',
    value: 5,
  })
  assert.deepEqual(kvWriteRequest({ kind: 'global', sessionId: null }, 'g', null), {
    scope: 'global',
    key: 'g',
    value: null,
  })
  assert.deepEqual(kvDeleteRequest({ kind: 'global', sessionId: null }, 'g'), {
    scope: 'global',
    key: 'g',
  })
})

test('kvScopeMeta and kvConfirmKey map copy keys', () => {
  assert.equal(kvScopeMeta('global').key, 'kv.scope.global')
  assert.equal(kvScopeMeta('session').key, 'kv.scope.session')
  assert.equal(kvConfirmKey('write'), 'confirm.kvWrite')
  assert.equal(kvConfirmKey('delete'), 'confirm.kvDelete')
  assert.equal(kvConfirmKey(), 'confirm.kvWrite')
})

test('reduceKv is latest-token-wins', () => {
  let state = createKvState()
  state = reduceKv(state, { type: 'load', token: 2 })
  state = reduceKv(state, { type: 'success', token: 1, items: [{ key: 'old' }] })
  assert.deepEqual(state.items, [])
  state = reduceKv(state, { type: 'success', token: 2, items: [{ key: 'new' }], sessionId: 'sess-1' })
  assert.equal(state.status, 'ready')
  assert.deepEqual(state.items, [{ key: 'new' }])
  assert.equal(state.sessionId, 'sess-1')
  state = reduceKv(state, { type: 'error', token: 2, error: { code: 'x' } })
  assert.equal(state.status, 'error')
  assert.deepEqual(state.error, { code: 'x' })
})

test('KV_I18N_KEYS exist in both dictionaries', () => {
  for (const key of KV_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
})
