/**
 * P6 security model — pure logic for the whitelist/security tab.
 *
 * Covers the "one entry per line" text <-> list conversion, order-insensitive
 * diffs, draft/patch building (only changed fields), sandbox status metadata,
 * server-message -> field mapping and the always-confirm save flow.
 *
 * No DOM and no Host packages.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { SECURITY } from '../../src/client/shared/fixtures.js'
import { runConfirmedWrite } from '../../src/client/shared/write.js'
import {
  SECURITY_FIELDS,
  SECURITY_I18N_KEYS,
  SECURITY_SECTIONS,
  diffSummary,
  fieldForSecurityMessage,
  linesToList,
  listToLines,
  nextSecurityDraft,
  sameDraft,
  sameLines,
  sandboxMeta,
  securityDraft,
  securityPatch,
} from '../../src/client/security/model.js'
import { POOL_KINDS } from '../../src/client/pools/model.js'
import { makeT } from './helpers.mjs'

const t = makeT(zh)

/* -------------------------------------------------------------- constants */

test('security constants describe the three editable lists', () => {
  assert.deepEqual([...SECURITY_FIELDS], ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'])
  assert.equal(SECURITY_SECTIONS.length, 3)
  assert.deepEqual(
    SECURITY_SECTIONS.map((section) => section.field),
    ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'],
  )
  for (const section of SECURITY_SECTIONS) {
    assert.equal(typeof section.titleKey, 'string')
    assert.equal(typeof section.hintKey, 'string')
    assert.equal(section.rows >= 4, true)
  }
})

test('SECURITY_I18N_KEYS are non-empty and exist in both locales', () => {
  assert.ok(Array.isArray(SECURITY_I18N_KEYS))
  assert.ok(SECURITY_I18N_KEYS.length > 0)
  for (const key of SECURITY_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
})

test('the three models do not depend on each other by accident', () => {
  // POOL_KINDS exists (sanity for the sibling module) while security stays
  // independent: no pool/security key collision in the dictionaries.
  assert.deepEqual([...POOL_KINDS], ['prompt', 'event'])
  const collision = SECURITY_I18N_KEYS.filter((key) => !key.startsWith('security.')
    && !key.startsWith('confirm.'))
  assert.deepEqual(collision, [])
})

/* --------------------------------------------------------------- line I/O */

test('linesToList trims, drops blanks and keeps order', () => {
  assert.deepEqual(linesToList('ls\ncat\n\n  grep  \n'), ['ls', 'cat', 'grep'])
  assert.deepEqual(linesToList('a\r\nb\r\n'), ['a', 'b'])
  assert.deepEqual(linesToList('single'), ['single'])
  assert.deepEqual(linesToList('   '), [])
  assert.deepEqual(linesToList(''), [])
})

test('linesToList removes duplicates while preserving first occurrence', () => {
  assert.deepEqual(linesToList('ls\ncat\nls\ncat\nnpm'), ['ls', 'cat', 'npm'])
})

test('linesToList is defensive about non-string input', () => {
  assert.deepEqual(linesToList(null), [])
  assert.deepEqual(linesToList(undefined), [])
  assert.deepEqual(linesToList(42), [])
  assert.deepEqual(linesToList(['a', 'b']), ['a', 'b'])
})

test('listToLines joins with newlines and tolerates junk', () => {
  assert.equal(listToLines(['ls', 'cat']), 'ls\ncat')
  assert.equal(listToLines([]), '')
  assert.equal(listToLines(null), '')
  assert.equal(listToLines(undefined), '')
  assert.equal(listToLines([' ls ', '', null, 'cat']), 'ls\ncat')
})

test('listToLines and linesToList round-trip canonical lists', () => {
  const entries = ['https://example.com/*', 'http://localhost:8080/api']
  assert.deepEqual(linesToList(listToLines(entries)), entries)
})

test('sameLines compares order-insensitively after normalization', () => {
  assert.equal(sameLines(['ls', 'cat'], ['cat', 'ls']), true)
  assert.equal(sameLines(['ls'], ['ls', 'cat']), false)
  assert.equal(sameLines([' ls ', 'cat'], ['cat', 'ls']), true)
  assert.equal(sameLines(null, []), true)
})

/* ---------------------------------------------------------------- diffs */

test('diffSummary reports added, removed and unchanged entries', () => {
  assert.deepEqual(
    diffSummary(['ls', 'cat'], ['cat', 'grep', 'grep', 'npm']),
    { added: ['grep', 'npm'], removed: ['ls'], unchanged: 1 },
  )
  assert.deepEqual(diffSummary([], ['ls']), { added: ['ls'], removed: [], unchanged: 0 })
  assert.deepEqual(diffSummary(['ls'], []), { added: [], removed: ['ls'], unchanged: 0 })
  assert.deepEqual(diffSummary(['ls'], ['ls']), { added: [], removed: [], unchanged: 1 })
})

test('diffSummary tolerates missing lists and duplicate entries', () => {
  assert.deepEqual(diffSummary(null, undefined), { added: [], removed: [], unchanged: 0 })
  assert.deepEqual(
    diffSummary(['a', 'a', 'b'], ['a', 'b', 'b']),
    { added: [], removed: [], unchanged: 2 },
  )
})

/* ----------------------------------------------------------------- draft */

test('securityDraft converts the view lists into editable text areas', () => {
  assert.deepEqual(securityDraft(SECURITY), {
    shellWhitelist: 'ls\ncat',
    webWhitelist: 'https://example.com/*',
    fakeIpCidrs: '198.18.0.0/15',
  })
})

test('securityDraft is empty for a missing view', () => {
  assert.deepEqual(securityDraft(null), {
    shellWhitelist: '',
    webWhitelist: '',
    fakeIpCidrs: '',
  })
})

/* ------------------------------------------------------------ patch build */

test('securityPatch returns no patch when nothing changed', () => {
  const draft = securityDraft(SECURITY)
  const result = securityPatch(draft, SECURITY)
  assert.equal(result.patch, null)
  assert.equal(result.changed, false)
  assert.deepEqual(result.changedFields, [])
  assert.deepEqual(result.summary.added, [])
  assert.deepEqual(result.summary.removed, [])
  assert.equal(result.summary.unchanged, 4)
})

test('securityPatch ignores whitespace-only and duplicate-line edits', () => {
  const draft = {
    shellWhitelist: '  ls  \ncat\nls\n',
    webWhitelist: SECURITY.webWhitelist.join('\n'),
    fakeIpCidrs: SECURITY.fakeIpCidrs.join('\n'),
  }
  assert.equal(securityPatch(draft, SECURITY).patch, null)
})

test('securityPatch includes only the changed fields', () => {
  const draft = {
    shellWhitelist: 'ls\ncat\ngrep',
    webWhitelist: 'https://example.com/*',
    fakeIpCidrs: '198.18.0.0/15',
  }
  const result = securityPatch(draft, SECURITY)
  assert.equal(result.changed, true)
  assert.deepEqual(result.patch, { shellWhitelist: ['ls', 'cat', 'grep'] })
  assert.deepEqual(result.changedFields, ['shellWhitelist'])
  assert.deepEqual(result.summary.counts, { shellWhitelist: 3, webWhitelist: 1, fakeIpCidrs: 1 })
  assert.deepEqual(result.summary.added, ['grep'])
  assert.deepEqual(result.summary.removed, [])
  assert.equal(result.summary.unchanged, 4)
})

test('securityPatch aggregates diffs across all three lists', () => {
  const draft = {
    shellWhitelist: 'ls',
    webWhitelist: 'https://example.com/*\nhttps://api.example.com/*',
    fakeIpCidrs: '10.0.0.0/8',
  }
  const result = securityPatch(draft, SECURITY)
  assert.deepEqual(result.changedFields, ['shellWhitelist', 'webWhitelist', 'fakeIpCidrs'])
  assert.deepEqual(result.patch, {
    shellWhitelist: ['ls'],
    webWhitelist: ['https://example.com/*', 'https://api.example.com/*'],
    fakeIpCidrs: ['10.0.0.0/8'],
  })
  assert.deepEqual(result.summary.added.sort(), ['10.0.0.0/8', 'https://api.example.com/*'])
  assert.deepEqual(result.summary.removed.sort(), ['198.18.0.0/15', 'cat'])
  assert.equal(result.summary.unchanged, 2)
})

test('securityPatch treats a missing original view as empty', () => {
  const result = securityPatch({ shellWhitelist: 'ls', webWhitelist: '', fakeIpCidrs: '' }, null)
  assert.deepEqual(result.patch, { shellWhitelist: ['ls'] })
  assert.deepEqual(result.changedFields, ['shellWhitelist'])
  assert.equal(result.changed, true)
})

/* --------------------------------------------------------------- sandbox */

test('sandboxMeta maps the two sandbox statuses to localized banners', () => {
  assert.deepEqual(sandboxMeta('bwrap'), { key: 'security.sandbox.bwrap', tone: 'success' })
  assert.deepEqual(sandboxMeta('unavailable'), { key: 'security.sandbox.unavailable', tone: 'warning' })
})

test('sandboxMeta is defensive about unknown statuses', () => {
  assert.deepEqual(sandboxMeta(undefined), { key: 'security.sandbox.unavailable', tone: 'warning' })
  assert.deepEqual(sandboxMeta('bwrap2'), { key: 'security.sandbox.unavailable', tone: 'warning' })
})

/* -------------------------------------------------------- server messages */

test('fieldForSecurityMessage maps Host validation copy to a field', () => {
  assert.equal(fieldForSecurityMessage('shell.whitelist 必须是数组'), 'shellWhitelist')
  assert.equal(fieldForSecurityMessage('shell 白名单必须是数组'), 'shellWhitelist')
  assert.equal(fieldForSecurityMessage('web.whitelist 项必须是非空字符串'), 'webWhitelist')
  assert.equal(fieldForSecurityMessage('web.fakeIpCidrs 项不是合法 CIDR: 1.2.3.4'), 'fakeIpCidrs')
})

test('fieldForSecurityMessage understands the real B03 Chinese copy', () => {
  // These are the actual Host messages from src/security/{shell,url,policy}.js;
  // the mapping is best-effort and depends on this display copy.
  assert.equal(fieldForSecurityMessage('命令包含未闭合的引号'), 'shellWhitelist')
  assert.equal(fieldForSecurityMessage('URL 缺少 host'), 'webWhitelist')
  assert.equal(fieldForSecurityMessage('web 白名单必须是数组'), 'webWhitelist')
  assert.equal(fieldForSecurityMessage('web 白名单项必须是非空字符串'), 'webWhitelist')
  assert.equal(fieldForSecurityMessage('web.fakeIpCidrs 项不是合法 CIDR: 1.2.3.4'), 'fakeIpCidrs')
  assert.equal(fieldForSecurityMessage('IP 段不是合法 CIDR'), 'fakeIpCidrs')
})

test('fieldForSecurityMessage leaves unknown or field-less errors at the top', () => {
  assert.equal(fieldForSecurityMessage('patch 必须是 plain object'), null)
  assert.equal(fieldForSecurityMessage('patch 必须是对象（shellWhitelist/webWhitelist/fakeIpCidrs）'), null)
  assert.equal(fieldForSecurityMessage('invalid description'), null)
  assert.equal(fieldForSecurityMessage('storage unavailable'), null)
  assert.equal(fieldForSecurityMessage(''), null)
  assert.equal(fieldForSecurityMessage('   '), null)
  assert.equal(fieldForSecurityMessage(null), null)
  assert.equal(fieldForSecurityMessage({}), null)
})

/* ------------------------------------------------------- confirm write */

test('saveSecurity always confirms and retries with the same patch', async () => {
  const seen = []
  const patch = { shellWhitelist: ['ls', 'grep'] }
  const remote = {
    async saveSecurity(request) {
      seen.push(request)
      if (request.confirmed === true) {
        return {
          policy: { shellWhitelist: ['ls', 'grep'], webWhitelist: [], fakeIpCidrs: [] },
          sandbox: 'bwrap',
        }
      }
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'security.write' }
      throw error
    },
  }
  const prompts = []
  const outcome = await runConfirmedWrite({
    remote,
    method: 'saveSecurity',
    request: { patch },
    confirm: async (action, params) => {
      prompts.push({ action, params })
      return true
    },
    confirmParams: { target: 'global', shell: 2, web: 0, cidr: 0, added: 1, removed: 0 },
  })
  assert.equal(outcome.ok, true)
  assert.deepEqual(seen, [
    { patch },
    { patch, confirmed: true },
  ])
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].action, 'security.write')
  assert.equal(prompts[0].params.shell, 2)
})

test('a declined security save surfaces as a cancellation only', async () => {
  const remote = {
    async saveSecurity() {
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'security.write' }
      throw error
    },
  }
  const outcome = await runConfirmedWrite({
    remote,
    method: 'saveSecurity',
    request: { patch: { shellWhitelist: [] } },
    confirm: async () => false,
  })
  assert.deepEqual(outcome, { ok: false, cancelled: true })
})

test('the confirm copy includes the entry counts and the diff summary', () => {
  const params = { target: t('confirm.targetGlobal'), shell: 2, web: 1, cidr: 1, added: 1, removed: 2 }
  const message = t('confirm.securityWrite', params)
  assert.equal(message.includes('2'), true)
  assert.equal(message.includes('1'), true)
  assert.equal(message.includes('global') || message.includes('全局'), true)
})

/* ------------------------------------------- draft preservation (P2) */

test('sameDraft compares normalized entries and ignores order', () => {
  const left = { shellWhitelist: 'ls\ncat', webWhitelist: 'https://a.example', fakeIpCidrs: '198.18.0.0/15' }
  const reordered = {
    shellWhitelist: 'cat\n  ls  ',
    webWhitelist: 'https://a.example\n',
    fakeIpCidrs: '198.18.0.0/15',
  }
  assert.equal(sameDraft(left, reordered), true)
  assert.equal(sameDraft(left, { ...left, shellWhitelist: 'ls' }), false)
  assert.equal(sameDraft(null, { shellWhitelist: '', webWhitelist: '', fakeIpCidrs: '' }), true)
})

test('nextSecurityDraft rebuilds on the initial read and on explicit reload', () => {
  const current = { shellWhitelist: 'user edit', webWhitelist: '', fakeIpCidrs: '' }
  assert.deepEqual(nextSecurityDraft(current, SECURITY, { initialized: false }), securityDraft(SECURITY))
  assert.deepEqual(nextSecurityDraft(current, SECURITY, { initialized: true, force: true }), securityDraft(SECURITY))
})

test('nextSecurityDraft keeps user input on automatic refreshes', () => {
  const current = { shellWhitelist: 'ls', webWhitelist: '', fakeIpCidrs: '' }
  // An automatic refresh after a failed write must not discard the draft.
  assert.equal(nextSecurityDraft(current, SECURITY, { initialized: true }), current)
})

test('nextSecurityDraft preserves edits made while a save was in flight', () => {
  const current = { shellWhitelist: 'ls\ncat', webWhitelist: '', fakeIpCidrs: '' }
  const savedSnapshot = { shellWhitelist: 'ls', webWhitelist: '', fakeIpCidrs: '' }
  // The draft changed after the save snapshot: keep it instead of clobbering.
  assert.equal(nextSecurityDraft(current, SECURITY, { savedSnapshot }), current)
  // No concurrent edit: adopt the Host-normalized view.
  assert.deepEqual(
    nextSecurityDraft(savedSnapshot, SECURITY, { savedSnapshot }),
    securityDraft(SECURITY),
  )
})
