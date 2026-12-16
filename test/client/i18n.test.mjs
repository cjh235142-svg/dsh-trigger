/**
 * P3 locale — zh/en dictionaries must stay structurally identical, every
 * literal `t('key')` in UI modules must exist, and components must not contain
 * hard-coded CJK copy (all user-facing text goes through `t`).
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MANAGER_NS, NS } from '../../src/client/i18n/index.js'
import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { RECORD_I18N_KEYS } from '../../src/client/records/model.js'
import { POOL_I18N_KEYS } from '../../src/client/pools/model.js'
import { SECURITY_I18N_KEYS } from '../../src/client/security/model.js'
import { VARIABLE_I18N_KEYS } from '../../src/client/variables/model.js'
import { KV_I18N_KEYS } from '../../src/client/kv/model.js'

const CLIENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'client')

const REQUIRED_KEYS = [
  'panel.title',
  'manager.title',
  'tabs.dashboard',
  'tabs.tasks',
  'tabs.records',
  'tabs.variables',
  'tabs.pools',
  'tabs.security',
  'scope.current',
  'scope.global',
  'scope.noSession',
  'common.refresh',
  'common.retry',
  'common.close',
  'common.today',
  'common.loading',
  'common.none',
  'common.updatedAt',
  'common.more',
  'common.approximate',
  'common.approximateHint',
  'dashboard.delayTitle',
  'dashboard.nextTitle',
  'dashboard.statsTitle',
  'dashboard.emptyTitle',
  'dashboard.emptyTitleSession',
  'dashboard.emptyTitleGlobal',
  'dashboard.emptyDescription',
  'dashboard.emptyDescriptionSession',
  'dashboard.emptyDescriptionGlobal',
  'dashboard.emptyAction',
  'calendar.month',
  'calendar.week',
  'calendar.prev',
  'calendar.next',
  'stats.total',
  'stats.active',
  'stats.paused',
  'stats.executedToday',
  'stats.executedTotal',
  'stats.sessions',
  'stats.byType',
  'time.justNow',
  'time.tomorrow',
  'time.yesterday',
  'time.inMinutes',
  'time.minutesAgo',
  'time.inHours',
  'time.hoursAgo',
  'time.inDays',
  'time.daysAgo',
  'loading.dashboard',
  'placeholder.batch',
  'placeholder.tasks',
  'placeholder.records',
  'placeholder.variables',
  'placeholder.pools',
  'placeholder.security',
  'error.unknown',
]

const CONTRACT_ERROR_KEYS = [
  'trigger/invalid-input',
  'trigger/invalid-config',
  'trigger/not-found',
  'trigger/conflict',
  'trigger/forbidden',
  'trigger/confirm-required',
  'trigger/storage-error',
  'trigger/internal-error',
  'gateway/definition-unavailable',
  'gateway/input-invalid',
  'remote-access/denied',
]

const TRIGGER_TYPES = ['at', 'after', 'periodic', 'cron', 'event', 'variable', 'shell', 'web']

function walk(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(path))
    else files.push(path)
  }
  return files
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

test('namespaces are stable', () => {
  assert.equal(NS, 'dsh-trigger-task')
  assert.equal(MANAGER_NS, 'dsh-trigger-task.manager')
})

test('zh and en expose exactly the same key set', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
})

test('all dictionary values are non-empty strings', () => {
  for (const [locale, dictionary] of [['zh', zh], ['en', en]]) {
    for (const [key, value] of Object.entries(dictionary)) {
      assert.equal(typeof value, 'string', `${locale}.${key} must be a string`)
      assert.notEqual(value.trim(), '', `${locale}.${key} must not be empty`)
    }
  }
})

test('required splash/dashboard/error/trigger-type keys exist', () => {
  for (const key of REQUIRED_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh key ${key}`)
    assert.equal(typeof en[key], 'string', `missing en key ${key}`)
  }
  for (const code of CONTRACT_ERROR_KEYS) {
    assert.equal(typeof zh[`error.${code}`], 'string', `missing error.${code}`)
  }
  for (const type of TRIGGER_TYPES) {
    assert.equal(typeof zh[`triggerType.${type}`], 'string', `missing triggerType.${type}`)
    assert.equal(typeof en[`triggerType.${type}`], 'string', `missing triggerType.${type}`)
  }
  for (const day of ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']) {
    assert.equal(typeof zh[`calendar.weekday.${day}`], 'string', `missing calendar.weekday.${day}`)
  }
  for (const tab of ['tasks', 'records', 'variables', 'pools', 'security']) {
    assert.equal(typeof zh[`placeholder.${tab}`], 'string', `missing placeholder.${tab}`)
  }
})

test('every literal t() key used by UI modules exists', () => {
  const files = walk(CLIENT_ROOT).filter(
    (file) => file.endsWith('.jsx') || file.endsWith('/manager/tabs.js'),
  )
  assert.ok(files.length > 0)
  const missing = []
  for (const file of files) {
    const source = stripComments(readFileSync(file, 'utf8'))
    for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) {
      const key = match[1]
      if (key.includes('${')) continue
      if (zh[key] === undefined) missing.push(`${file}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('dynamic records i18n keys exist in zh and en and are all exported', () => {
  assert.ok(RECORD_I18N_KEYS.length > 0)
  // Result chips, row summaries, skip reasons and time ranges are selected
  // with computed keys at runtime, so the literal t('key') scan above cannot
  // see them. `RECORD_I18N_KEYS` is the single source of truth; check both
  // directions so neither a missing translation nor a drifted list slips by.
  for (const key of RECORD_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
  const dynamicPrefixes = ['result.', 'records.summary.', 'records.reason.']
  const unexported = Object.keys(zh).filter(
    (key) => dynamicPrefixes.some((prefix) => key.startsWith(prefix))
      && !RECORD_I18N_KEYS.includes(key),
  )
  assert.deepEqual(unexported, [], 'dynamic records keys missing from RECORD_I18N_KEYS')
})

test('dynamic variables/pools/security i18n keys exist and are all exported', () => {
  const groups = [
    {
      name: 'variables',
      keys: VARIABLE_I18N_KEYS,
      prefixes: [
        'variables.scope.', 'variables.type.', 'variables.invalid',
        'variables.nullValue', 'variables.valueTrue', 'variables.valueFalse',
        'variables.readOnlyHint', 'confirm.variable',
      ],
    },
    {
      name: 'pools',
      keys: POOL_I18N_KEYS,
      prefixes: ['pools.kind.', 'pools.invalidWeight', 'pools.valueRequired', 'confirm.pool'],
    },
    {
      name: 'security',
      keys: SECURITY_I18N_KEYS,
      prefixes: [
        'security.sandbox.', 'security.shell', 'security.web',
        'security.fakeIp', 'confirm.securityWrite',
      ],
    },
    {
      name: 'kv',
      keys: KV_I18N_KEYS,
      prefixes: [
        'kv.scope.', 'kv.type.', 'kv.invalid', 'kv.valueTrue', 'kv.valueFalse',
        'kv.valueTooLong', 'confirm.kv',
      ],
    },
  ]
  for (const group of groups) {
    assert.ok(group.keys.length > 0, `${group.name} keys must not be empty`)
    for (const key of group.keys) {
      assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
      assert.equal(typeof en[key], 'string', `missing en ${key}`)
    }
    const unexported = Object.keys(zh).filter(
      (key) => group.prefixes.some((prefix) => key.startsWith(prefix))
        && !group.keys.includes(key),
    )
    assert.deepEqual(unexported, [], `${group.name}: dynamic keys missing from the exported list`)
  }
})

test('UI modules contain no hard-coded CJK copy', () => {
  const files = walk(CLIENT_ROOT).filter((file) => file.endsWith('.jsx'))
  const offenders = []
  for (const file of files) {
    const source = stripComments(readFileSync(file, 'utf8'))
    if (/[\u3400-\u9fff]/.test(source)) offenders.push(file)
  }
  assert.deepEqual(offenders, [])
})

test('P9: 全局页第二个 tab 用「触发器列表」而不是「任务」（E2E D-09）', () => {
  assert.equal(zh['tabs.tasks'], '触发器列表')
  assert.equal(en['tabs.tasks'], 'Trigger list')
})
