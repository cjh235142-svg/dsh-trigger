/**
 * P7 settings — runtimeInfo row model, sandbox warning and the read-only rules.
 *
 * Pure Node: no DOM, no React.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  RUNTIME_FIELDS,
  SETTINGS_DOC_PATH,
  SETTINGS_I18N_KEYS,
  runtimeRows,
  runtimeValue,
  sandboxMeta,
} from '../../src/client/settings/model.js'
import { makeT } from './helpers.mjs'

const t = makeT(zh)
const tEn = makeT(en)

const RUNTIME = {
  version: '0.1.0',
  storageRoot: '/tmp/dsh-trigger',
  timeZone: 'UTC',
  maxRounds: 8,
  inboxQueueSize: 120,
  sandbox: 'bwrap',
}

test('runtimeRows lists every contract field in a stable order', () => {
  assert.deepEqual(RUNTIME_FIELDS.map((field) => field.key), [
    'version',
    'storageRoot',
    'timeZone',
    'maxRounds',
    'inboxQueueSize',
    'sandbox',
  ])
  const rows = runtimeRows(RUNTIME, t)
  assert.deepEqual(rows.map((row) => row.key), [
    'version',
    'storageRoot',
    'timeZone',
    'maxRounds',
    'inboxQueueSize',
    'sandbox',
  ])
  assert.deepEqual(rows[0], { key: 'version', label: '版本', value: '0.1.0', tone: 'default' })
  assert.equal(rows[1].value, '/tmp/dsh-trigger')
  assert.equal(rows[2].value, 'UTC')
  assert.equal(rows[3].value, '8')
  assert.equal(rows[4].value, '120')
  assert.equal(rows[5].value, 'bwrap')
  assert.equal(rows[5].tone, 'success')
})

test('runtimeRows localizes sandbox state and warns when unavailable', () => {
  const rows = runtimeRows({ ...RUNTIME, sandbox: 'unavailable' }, t)
  assert.equal(rows.at(-1).value, '不可用')
  assert.equal(rows.at(-1).tone, 'warning')
  assert.deepEqual(sandboxMeta({ sandbox: 'unavailable' }), {
    code: 'unavailable',
    key: 'settings.sandbox.unavailable',
    tone: 'warning',
    warning: true,
  })
  assert.equal(sandboxMeta({ sandbox: 'bwrap' }).warning, false)
  assert.equal(sandboxMeta(null).code, 'unavailable')
})

test('runtimeRows uses a dash for missing values and ignores unknown fields', () => {
  const rows = runtimeRows({ version: '1.2.3', unexpected: 'ignored' }, t)
  assert.equal(rows[0].value, '1.2.3')
  for (const row of rows.slice(1)) assert.equal(row.value, '—')
  assert.equal(rows.length, RUNTIME_FIELDS.length)

  for (const input of [null, undefined, {}]) {
    const empty = runtimeRows(input, t)
    assert.equal(empty.length, RUNTIME_FIELDS.length)
    for (const row of empty) assert.equal(row.value, '—')
  }
})

test('runtimeValue formats numbers and rejects non-finite values', () => {
  assert.equal(runtimeValue('maxRounds', 8, t), '8')
  assert.equal(runtimeValue('inboxQueueSize', 0, t), '0')
  assert.equal(runtimeValue('maxRounds', Number.NaN, t), '—')
  assert.equal(runtimeValue('maxRounds', '8', t), '—')
  assert.equal(runtimeValue('version', '', t), '—')
  assert.equal(runtimeValue('timeZone', null, t), '—')
  assert.equal(runtimeValue('unknown', 'x', t), '—')
})

test('runtimeRows respects the English dictionary', () => {
  const rows = runtimeRows(RUNTIME, tEn)
  assert.equal(rows[0].label, 'Version')
  assert.equal(rows.at(-1).value, 'bwrap')
})

test('settings documentation path stays a repository-relative text path', () => {
  assert.equal(typeof SETTINGS_DOC_PATH, 'string')
  assert.ok(SETTINGS_DOC_PATH.startsWith('docs/'))
  assert.ok(!SETTINGS_DOC_PATH.includes('://'))
})

test('the settings section renders the canonical docs path, not an i18n copy', () => {
  const source = readFileSync(
    new URL('../../src/client/settings/SettingsSection.jsx', import.meta.url),
    'utf8',
  )
  assert.ok(source.includes('SETTINGS_DOC_PATH'))
  assert.ok(!source.includes('settings.docsPath'))
  assert.equal(Object.hasOwn(zh, 'settings.docsPath'), false)
  assert.equal(Object.hasOwn(en, 'settings.docsPath'), false)
})

test('settings i18n keys exist in zh and en and are all exported', () => {
  for (const key of SETTINGS_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
  const exported = new Set(SETTINGS_I18N_KEYS)
  const unexported = Object.keys(zh).filter(
    (key) => key.startsWith('settings.') && !exported.has(key),
  )
  assert.deepEqual(unexported, [])
})
