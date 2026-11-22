/**
 * P6 pools model — pure logic for the prompt/event pool tab.
 *
 * Covers summary/sorting, preview-count clamping, weight parsing/validation,
 * entry drafts (create vs update), write-request shapes, the list/view refresh
 * reducers and the confirm-key mapping.
 *
 * No DOM and no Host packages.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import { POOLS, POOL_VIEW } from '../../src/client/shared/fixtures.js'
import { runConfirmedWrite } from '../../src/client/shared/write.js'
import {
  POOL_I18N_KEYS,
  entryLabel,
  POOL_KINDS,
  POOL_KIND_KEYS,
  PREVIEW_COUNTS,
  PREVIEW_MAX,
  activePoolView,
  clampPreviewCount,
  createPoolListState,
  createPoolViewState,
  entryDraft,
  entryError,
  entrySetRequest,
  parseWeight,
  poolConfirmKey,
  poolDialogIds,
  poolPreviewRequest,
  poolViewRequest,
  reducePoolList,
  reducePoolView,
  shortEntryId,
  summarizePools,
} from '../../src/client/pools/model.js'
import { makeT } from './helpers.mjs'

const t = makeT(zh)

/* -------------------------------------------------------------- constants */

test('pool constants match the frozen contract', () => {
  assert.deepEqual([...POOL_KINDS], ['prompt', 'event'])
  assert.deepEqual([...PREVIEW_COUNTS], [1, 3, 5])
  assert.equal(PREVIEW_MAX, 20)
  assert.equal(POOL_KIND_KEYS.prompt, 'pools.kind.prompt')
  assert.equal(POOL_KIND_KEYS.event, 'pools.kind.event')
})

test('POOL_I18N_KEYS are non-empty and exist in both locales', () => {
  assert.ok(Array.isArray(POOL_I18N_KEYS))
  assert.ok(POOL_I18N_KEYS.length > 0)
  for (const key of POOL_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
})

/* -------------------------------------------------------------- summaries */

test('summarizePools returns the requested kind sorted by name', () => {
  const summary = summarizePools(POOLS, 'prompt')
  assert.deepEqual(summary.items.map((item) => item.name), ['snippets'])
  assert.equal(summary.count, 1)
  assert.equal(summary.entries, 3)
  assert.equal(summary.weightSum, 6)

  const events = summarizePools(POOLS, 'event')
  assert.deepEqual(events.items.map((item) => item.name), ['signals'])
  assert.equal(events.entries, 1)
  assert.equal(events.weightSum, 1)
})

test('summarizePools sorts multiple pools by name without mutating input', () => {
  const pools = {
    prompts: [
      { name: 'zeta', entries: 2, weightSum: 3, revision: 1 },
      { name: 'alpha', entries: 1, weightSum: 1, revision: 2 },
      { name: 'Beta', entries: 0, weightSum: 0, revision: 3 },
    ],
    events: [],
    revisions: { prompts: 3, events: 0 },
  }
  const snapshot = JSON.stringify(pools)
  const summary = summarizePools(pools, 'prompt')
  assert.deepEqual(summary.items.map((item) => item.name), ['Beta', 'alpha', 'zeta'])
  assert.equal(summary.count, 3)
  assert.equal(summary.entries, 3)
  assert.equal(summary.weightSum, 4)
  assert.equal(JSON.stringify(pools), snapshot)
})

test('summarizePools tolerates missing lists and malformed summaries', () => {
  for (const input of [null, undefined, {}, { prompts: null }]) {
    const summary = summarizePools(input, 'prompt')
    assert.deepEqual(summary.items, [])
    assert.equal(summary.count, 0)
    assert.equal(summary.entries, 0)
    assert.equal(summary.weightSum, 0)
  }
  const summary = summarizePools(
    { prompts: [{ name: 'p', entries: Number.NaN, weightSum: -1, revision: 'x' }, null] },
    'prompt',
  )
  assert.equal(summary.items.length, 1)
  assert.equal(summary.items[0].entries, 0)
  assert.equal(summary.items[0].weightSum, 0)
  assert.equal(summary.items[0].revision, 0)
})

test('an empty kind is reported as an empty list, not an error', () => {
  const summary = summarizePools({ prompts: [], events: [], revisions: { prompts: 0, events: 0 } }, 'event')
  assert.deepEqual(summary, { items: [], count: 0, entries: 0, weightSum: 0 })
})

/* ---------------------------------------------------------------- preview */

test('clampPreviewCount keeps counts inside 1..20', () => {
  assert.equal(clampPreviewCount(1), 1)
  assert.equal(clampPreviewCount(3), 3)
  assert.equal(clampPreviewCount(5), 5)
  assert.equal(clampPreviewCount(20), 20)
  assert.equal(clampPreviewCount(21), 20)
  assert.equal(clampPreviewCount(0), 1)
  assert.equal(clampPreviewCount(-3), 1)
})

test('clampPreviewCount normalizes fractions and non-numbers', () => {
  assert.equal(clampPreviewCount(3.7), 3)
  assert.equal(clampPreviewCount('5'), 1)
  assert.equal(clampPreviewCount(Number.NaN), 1)
  assert.equal(clampPreviewCount(Number.POSITIVE_INFINITY), 1)
  assert.equal(clampPreviewCount(undefined), 1)
  assert.equal(clampPreviewCount(null), 1)
})

/* ----------------------------------------------------------------- weight */

test('parseWeight accepts finite numbers >= 0', () => {
  assert.deepEqual(parseWeight('2'), { ok: true, value: 2 })
  assert.deepEqual(parseWeight(' 0 '), { ok: true, value: 0 })
  assert.deepEqual(parseWeight('2.5'), { ok: true, value: 2.5 })
  assert.deepEqual(parseWeight('1e2'), { ok: true, value: 100 })
  assert.deepEqual(parseWeight(3), { ok: true, value: 3 })
})

test('parseWeight rejects negatives, NaN, infinity and non-numeric text', () => {
  for (const input of ['-1', 'abc', 'NaN', 'Infinity', '-Infinity', '', '   ', null, undefined, {}]) {
    const parsed = parseWeight(input)
    assert.equal(parsed.ok, false, `expected rejection for ${String(input)}`)
    assert.equal(parsed.error, 'pools.invalidWeight')
  }
})

/* ------------------------------------------------------------- entry draft */

test('entryDraft builds a create draft from scratch', () => {
  assert.deepEqual(entryDraft(), { id: null, value: '', weight: '1' })
  assert.deepEqual(entryDraft(null), { id: null, value: '', weight: '1' })
})

test('entryDraft keeps the id and value of an existing entry', () => {
  assert.deepEqual(
    entryDraft({ id: 'e2', value: 'second', weight: 2 }),
    { id: 'e2', value: 'second', weight: '2' },
  )
  assert.deepEqual(
    entryDraft({ id: 'e3', value: 'third', weight: 0 }),
    { id: 'e3', value: 'third', weight: '0' },
  )
})

test('entryDraft normalizes malformed entries', () => {
  assert.deepEqual(entryDraft({ id: 7, value: 3, weight: 'x' }), { id: null, value: '', weight: '1' })
})

test('entryError validates weight and value order', () => {
  assert.equal(entryError({ id: null, value: 'hello', weight: '1' }), null)
  assert.equal(entryError({ id: null, value: '  hello  ', weight: '0' }), null)
  assert.equal(entryError({ id: null, value: '', weight: '1' }), 'pools.valueRequired')
  assert.equal(entryError({ id: null, value: '   ', weight: '1' }), 'pools.valueRequired')
  assert.equal(entryError({ id: null, value: 'hello', weight: '-1' }), 'pools.invalidWeight')
  assert.equal(entryError({ id: null, value: '', weight: '-1' }), 'pools.invalidWeight')
})

test('entrySetRequest omits id for creates and includes it for updates', () => {
  assert.deepEqual(
    entrySetRequest('prompt', 'snippets', { id: null, value: 'hello', weight: '2' }),
    { kind: 'prompt', name: 'snippets', value: 'hello', weight: 2 },
  )
  assert.deepEqual(
    entrySetRequest('event', 'signals', { id: 'e2', value: ' ping ', weight: '0' }),
    { kind: 'event', name: 'signals', id: 'e2', value: ' ping ', weight: 0 },
  )
})

test('entrySetRequest returns null when the draft does not validate', () => {
  assert.equal(entrySetRequest('prompt', 'snippets', { id: null, value: '', weight: '1' }), null)
  assert.equal(entrySetRequest('prompt', 'snippets', { id: null, value: 'x', weight: 'NaN' }), null)
})

test('entryLabel keeps confirm copy short without splitting code points', () => {
  assert.equal(entryLabel('hello'), 'hello')
  assert.equal(entryLabel('abcdef', 4), 'abc…')
  assert.equal(entryLabel(null), '')
  assert.equal(entryLabel(12), '12')
  const label = entryLabel('1234567\u{1F600}9', 8)
  assert.equal(label, '1234567…')
})

test('shortEntryId shortens long ids and keeps short ones', () => {
  assert.equal(shortEntryId('e2'), 'e2')
  assert.equal(shortEntryId('entry-0123456789'), 'entry-01')
  assert.equal(shortEntryId(null), '')
})

/* ------------------------------------------------------- request builders */

test('poolViewRequest and poolPreviewRequest match the contract', () => {
  assert.deepEqual(poolViewRequest('prompt', 'snippets'), { kind: 'prompt', name: 'snippets' })
  assert.deepEqual(
    poolPreviewRequest('event', 'signals', 3),
    { kind: 'event', name: 'signals', count: 3 },
  )
  assert.deepEqual(
    poolPreviewRequest('event', 'signals', 99),
    { kind: 'event', name: 'signals', count: 20 },
  )
})

/* --------------------------------------------------------------- confirm */

test('poolConfirmKey maps each pool operation', () => {
  assert.equal(poolConfirmKey('create'), 'confirm.poolCreate')
  assert.equal(poolConfirmKey('delete'), 'confirm.poolDelete')
  assert.equal(poolConfirmKey('entrySet'), 'confirm.poolEntrySet')
  assert.equal(poolConfirmKey('entryDelete'), 'confirm.poolEntryDelete')
  assert.equal(poolConfirmKey('other'), 'confirm.poolWrite')
})

/* -------------------------------------------------------- list reducer */

test('pool list reducer loads, succeeds and stores errors', () => {
  let state = createPoolListState()
  assert.equal(state.status, 'idle')
  state = reducePoolList(state, { type: 'load', token: 1 })
  assert.equal(state.status, 'loading')
  state = reducePoolList(state, { type: 'success', token: 1, data: POOLS })
  assert.equal(state.status, 'ready')
  assert.equal(state.data.prompts.length, 1)

  let failed = reducePoolList(createPoolListState(), { type: 'load', token: 1 })
  failed = reducePoolList(failed, { type: 'error', token: 1, error: { code: 'trigger/storage-error' } })
  assert.equal(failed.status, 'error')
  assert.equal(failed.error.code, 'trigger/storage-error')
})

test('pool list reducer ignores responses from an older token', () => {
  let state = reducePoolList(createPoolListState(), { type: 'load', token: 2 })
  const stale = reducePoolList(state, { type: 'success', token: 1, data: POOLS })
  assert.equal(stale, state)
  assert.equal(reducePoolList(state, { type: 'error', token: 1, error: { code: 'x' } }), state)
})

test('pool list reducer keeps the current data while a write refreshes it', () => {
  let state = reducePoolList(createPoolListState(), { type: 'load', token: 1 })
  state = reducePoolList(state, { type: 'success', token: 1, data: POOLS })
  state = reducePoolList(state, { type: 'load', token: 2 })
  assert.equal(state.status, 'loading')
  assert.equal(state.data.prompts.length, 1)
})

/* -------------------------------------------------------- view reducer */

test('pool view reducer opens a pool and applies its entries', () => {
  let state = createPoolViewState()
  assert.equal(state.status, 'idle')
  state = reducePoolView(state, { type: 'open', token: 1, kind: 'prompt', name: 'snippets' })
  assert.equal(state.status, 'loading')
  assert.equal(state.kind, 'prompt')
  assert.equal(state.name, 'snippets')
  state = reducePoolView(state, { type: 'success', token: 1, pool: POOL_VIEW })
  assert.equal(state.status, 'ready')
  assert.equal(state.pool.entries.length, 3)
  assert.equal(state.error, null)
})

test('pool view reducer drops a stale pool after switching selection', () => {
  let state = reducePoolView(createPoolViewState(), { type: 'open', token: 1, kind: 'prompt', name: 'a' })
  state = reducePoolView(state, { type: 'open', token: 2, kind: 'prompt', name: 'b' })
  const stale = reducePoolView(state, { type: 'success', token: 1, pool: POOL_VIEW })
  assert.equal(stale, state)
  assert.equal(state.name, 'b')
  assert.equal(state.pool, null)
})

test('pool view reducer records not-found for the active token', () => {
  let state = reducePoolView(createPoolViewState(), { type: 'open', token: 4, kind: 'event', name: 'gone' })
  state = reducePoolView(state, {
    type: 'error',
    token: 4,
    error: { code: 'trigger/not-found', message: 'pool not found' },
  })
  assert.equal(state.status, 'error')
  assert.equal(state.error.code, 'trigger/not-found')
})

test('pool reducers: a post-write list+view refresh supersedes the old read', () => {
  let list = reducePoolList(createPoolListState(), { type: 'load', token: 2 })
  list = reducePoolList(list, {
    type: 'success',
    token: 2,
    data: { prompts: [{ name: 'fresh', entries: 1, weightSum: 1, revision: 9 }], events: [] },
  })
  list = reducePoolList(list, { type: 'success', token: 1, data: POOLS })
  assert.deepEqual(list.data.prompts.map((pool) => pool.name), ['fresh'])

  let view = reducePoolView(createPoolViewState(), { type: 'open', token: 2, kind: 'prompt', name: 'fresh' })
  view = reducePoolView(view, { type: 'success', token: 2, pool: { ...POOL_VIEW, name: 'fresh' } })
  view = reducePoolView(view, { type: 'success', token: 1, pool: POOL_VIEW })
  assert.equal(view.pool.name, 'fresh')
})

/* -------------------------------------------------------- confirm writes */

test('runConfirmedWrite sends pool entry writes with confirmed:true after approval', async () => {
  const seen = []
  const remote = {
    async poolEntrySet(request) {
      seen.push(request)
      if (request.confirmed === true) return { entry: { id: request.id ?? 'new', value: request.value, weight: request.weight } }
      const error = new Error('confirm')
      error.code = 'trigger/confirm-required'
      error.details = { action: 'pool.write' }
      throw error
    },
  }
  const outcome = await runConfirmedWrite({
    remote,
    method: 'poolEntrySet',
    request: entrySetRequest('prompt', 'snippets', { id: 'e2', value: 'second', weight: '2' }),
    confirm: async (action) => action === 'pool.write',
    confirmParams: { pool: 'snippets' },
  })
  assert.equal(outcome.ok, true)
  assert.equal(seen.length, 2)
  assert.deepEqual(seen[1], {
    kind: 'prompt',
    name: 'snippets',
    id: 'e2',
    value: 'second',
    weight: 2,
    confirmed: true,
  })
})

test('entryError keys are used by the confirm flow without touching the Host', () => {
  // Wrong weight never reaches the remote: the UI shows `t('pools.invalidWeight')`.
  assert.equal(t(entryError({ id: null, value: 'x', weight: '-1' })), zh['pools.invalidWeight'])
})

/* -------------------------------------------- kind-safe view (P2-9) */

test('activePoolView only returns the payload for the current kind and name', () => {
  const viewState = { status: 'ready', kind: 'prompt', name: 'shared', pool: POOL_VIEW }
  assert.equal(activePoolView(viewState, 'prompt', 'shared'), POOL_VIEW)
  // The same name exists in both kinds; a kind switch must not show the other
  // kind's entries while the new view request is in flight.
  assert.equal(activePoolView(viewState, 'event', 'shared'), null)
  assert.equal(activePoolView(viewState, 'prompt', 'other'), null)
  assert.equal(activePoolView({ ...viewState, pool: null }, 'prompt', 'shared'), null)
  assert.equal(activePoolView(null, 'prompt', 'shared'), null)
  assert.equal(activePoolView(viewState, 'prompt', null), null)
})

test('activePoolView accepts a loading state that still names the new pool', () => {
  const loaded = { status: 'ready', kind: 'event', name: 'signals', pool: { name: 'signals', entries: [] } }
  assert.equal(activePoolView(loaded, 'event', 'signals')?.name, 'signals')
})

test('poolDialogIds derives distinct ids for the two dialogs', () => {
  const ids = poolDialogIds(':r1:')
  assert.deepEqual(ids, {
    poolName: ':r1:-pool-name',
    entryValue: ':r1:-entry-value',
    entryWeight: ':r1:-entry-weight',
  })
  assert.equal(new Set(Object.values(ids)).size, 3)
  assert.equal(poolDialogIds('').poolName, 'pool-pool-name')
})

/* ------------------------------------------------ dialog a11y (P2-4) */

test('pool dialog labels are wired to their controls', () => {
  // No DOM in this suite (component rendering stays P8), so this is a
  // source-level wiring check: each id must be used by both Field.htmlFor and
  // the actual control.
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'client', 'pools', 'PoolsTab.jsx'),
    'utf8',
  )
  for (const field of ['poolName', 'entryValue', 'entryWeight']) {
    assert.match(source, new RegExp(`htmlFor=\\{ids\\.${field}\\}`), `missing htmlFor for ${field}`)
    assert.match(source, new RegExp(`id=\\{ids\\.${field}\\}`), `missing id for ${field}`)
  }
})

test('pool and entry dialog errors render inside their dialogs', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'client', 'pools', 'PoolsTab.jsx'),
    'utf8',
  )
  // A dialog write failure must not be hidden behind the modal overlay: the
  // error slot lives in the dialog body, while delete failures keep using the
  // page-level bar.
  assert.match(source, /<ErrorBar error=\{poolModalError\}/)
  assert.match(source, /<ErrorBar error=\{entryModalError\}/)
  assert.match(source, /<ErrorBar\s+error=\{writeError\}/)
})
