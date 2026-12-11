/**
 * P5 records model — pure logic for the history query, row summaries, result
 * chips, detail grouping, JSON formatting and the pagination reducer.
 *
 * No DOM and no Host packages; local-time assertions build their expectations
 * with `new Date(y, m, d, ...)` so they hold in every timezone.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { en } from '../../src/client/i18n/en.js'
import { zh } from '../../src/client/i18n/zh.js'
import {
  DEFAULT_RECORD_FILTERS,
  HISTORY_PAGE_SIZE,
  RECORD_SOURCES,
  RECORD_SOURCE_KEYS,
  RECORD_I18N_KEYS,
  RUN_RESULTS,
  SKIP_REASONS,
  TIME_RANGES,
  TIME_RANGE_KEYS,
  basicRows,
  buildHistoryQuery,
  canApplyHistoryPage,
  createHistoryGeneration,
  createHistoryState,
  detailRows,
  formatDetailJson,
  hasActiveFilters,
  nextPage,
  recordIsSimulated,
  recordSummary,
  recordTaskTarget,
  reduceHistory,
  resultMeta,
  truncateText,
} from '../../src/client/records/model.js'

const NOW = new Date(2026, 10, 22, 15, 30, 0, 0).getTime()

/** @param {Record<string, unknown>} [overrides] */
function filters(overrides = {}) {
  return { ...DEFAULT_RECORD_FILTERS, ...overrides }
}

/** @param {Record<string, unknown>} [detail] */
function record(result = 'executed', detail = { round: 1 }) {
  return {
    v: 1,
    pluginVersion: '0.1.0',
    time: NOW,
    taskId: 'task-aaaaaaaa-1111',
    result,
    detail,
  }
}

/* ------------------------------------------------------------ constants */

test('history constants match the frozen contract defaults', () => {
  assert.equal(HISTORY_PAGE_SIZE, 50)
  assert.deepEqual([...RUN_RESULTS], ['executed', 'skipped', 'delayed', 'error'])
  assert.deepEqual([...TIME_RANGES], ['today', 'last7Days', 'all', 'custom'])
  assert.deepEqual([...RECORD_SOURCES], ['all', 'real', 'simulated'])
  assert.deepEqual(Object.keys(RECORD_SOURCE_KEYS), ['all', 'real', 'simulated'])
  assert.deepEqual(DEFAULT_RECORD_FILTERS, {
    taskId: '',
    result: 'all',
    source: 'all',
    range: 'all',
    fromDate: '',
    toDate: '',
  })
})

/* ----------------------------------------------------------- query build */

test('global scope with no filters sends only scope/limit/offset', () => {
  const built = buildHistoryQuery(filters(), { kind: 'global', sessionId: null }, 0, NOW)
  assert.equal(built.ok, true)
  assert.deepEqual(built.request, { scope: 'global', limit: 50, offset: 0 })
  assert.equal('sessionId' in built.request, false)
  assert.equal('taskId' in built.request, false)
  assert.equal('result' in built.request, false)
  assert.equal('simulated' in built.request, false)
  assert.equal('from' in built.request, false)
  assert.equal('to' in built.request, false)
})

test('source filter maps to the boolean simulated request field', () => {
  const simulated = buildHistoryQuery(
    filters({ source: 'simulated' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(simulated.ok, true)
  assert.equal(simulated.request.simulated, true)

  const real = buildHistoryQuery(filters({ source: 'real' }), { kind: 'global' }, 0, NOW)
  assert.equal(real.ok, true)
  assert.equal(real.request.simulated, false)

  const all = buildHistoryQuery(filters({ source: 'all' }), { kind: 'global' }, 0, NOW)
  assert.equal(all.ok, true)
  assert.equal('simulated' in all.request, false)

  // 未知值按全部处理，不把脏值透传给 Host
  const unknown = buildHistoryQuery(filters({ source: 'weird' }), { kind: 'global' }, 0, NOW)
  assert.equal(unknown.ok, true)
  assert.equal('simulated' in unknown.request, false)
})

test('session scope translates the session id and keeps the offset', () => {
  const built = buildHistoryQuery(
    filters({ taskId: 'task-aaaaaaaa-1111', result: 'error' }),
    { kind: 'session', sessionId: 'sess-1234' },
    100,
    NOW,
  )
  assert.equal(built.ok, true)
  assert.deepEqual(built.request, {
    scope: 'session',
    sessionId: 'sess-1234',
    taskId: 'task-aaaaaaaa-1111',
    result: 'error',
    limit: 50,
    offset: 100,
  })
})

test('empty/all filter values are omitted instead of sent', () => {
  const built = buildHistoryQuery(
    filters({ taskId: '   ', result: 'all' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(built.ok, true)
  assert.equal('taskId' in built.request, false)
  assert.equal('result' in built.request, false)

  const unknownResult = buildHistoryQuery(
    filters({ result: 'weird' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(unknownResult.ok, true)
  assert.equal('result' in unknownResult.request, false)
})

test('invalid or negative offsets fall back to zero', () => {
  for (const offset of [-10, 2.5, Number.NaN, '20', undefined, null]) {
    const built = buildHistoryQuery(filters(), { kind: 'global' }, offset, NOW)
    assert.equal(built.ok, true)
    assert.equal(built.request.offset, 0, String(offset))
  }
})

test('today starts at local midnight and ends at "now"', () => {
  const built = buildHistoryQuery(filters({ range: 'today' }), { kind: 'global' }, 0, NOW)
  assert.equal(built.ok, true)
  assert.equal(built.request.from, new Date(2026, 10, 22, 0, 0, 0, 0).getTime())
  assert.equal(built.request.to, NOW)
})

test('last 7 days starts at local midnight six days ago', () => {
  const built = buildHistoryQuery(filters({ range: 'last7Days' }), { kind: 'global' }, 0, NOW)
  assert.equal(built.ok, true)
  assert.equal(built.request.from, new Date(2026, 10, 16, 0, 0, 0, 0).getTime())
  assert.equal(built.request.to, NOW)
})

test('all time never sends a range even when custom dates linger', () => {
  const built = buildHistoryQuery(
    filters({ range: 'all', fromDate: '2026-11-01', toDate: '2026-11-03' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(built.ok, true)
  assert.equal('from' in built.request, false)
  assert.equal('to' in built.request, false)
})

test('custom range maps local day boundaries (00:00:00.000 / 23:59:59.999)', () => {
  const built = buildHistoryQuery(
    filters({ range: 'custom', fromDate: '2026-11-01', toDate: '2026-11-03' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(built.ok, true)
  assert.equal(built.request.from, new Date(2026, 10, 1, 0, 0, 0, 0).getTime())
  assert.equal(built.request.to, new Date(2026, 10, 3, 23, 59, 59, 999).getTime())
})

test('custom range accepts a single boundary and empty dates', () => {
  const fromOnly = buildHistoryQuery(
    filters({ range: 'custom', fromDate: '2026-11-01' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(fromOnly.ok, true)
  assert.equal(fromOnly.request.from, new Date(2026, 10, 1, 0, 0, 0, 0).getTime())
  assert.equal('to' in fromOnly.request, false)

  const toOnly = buildHistoryQuery(
    filters({ range: 'custom', toDate: '2026-11-03' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.equal(toOnly.ok, true)
  assert.equal('from' in toOnly.request, false)
  assert.equal(toOnly.request.to, new Date(2026, 10, 3, 23, 59, 59, 999).getTime())

  const empty = buildHistoryQuery(filters({ range: 'custom' }), { kind: 'global' }, 0, NOW)
  assert.equal(empty.ok, true)
  assert.equal('from' in empty.request, false)
  assert.equal('to' in empty.request, false)
})

test('custom range rejects a reversed range and malformed dates', () => {
  const reversed = buildHistoryQuery(
    filters({ range: 'custom', fromDate: '2026-11-05', toDate: '2026-11-01' }),
    { kind: 'global' },
    0,
    NOW,
  )
  assert.deepEqual(reversed, { ok: false, error: 'history.invalidRange' })

  for (const bad of ['2026-13-01', '2026-02-30', '2026-1-1', 'tomorrow']) {
    const built = buildHistoryQuery(
      filters({ range: 'custom', fromDate: bad }),
      { kind: 'global' },
      0,
      NOW,
    )
    assert.deepEqual(built, { ok: false, error: 'history.invalidDate' }, bad)
  }
})

test('session scope without a session id is rejected', () => {
  for (const scope of [{ kind: 'session' }, { kind: 'session', sessionId: '' }]) {
    assert.deepEqual(
      buildHistoryQuery(filters(), scope, 0, NOW),
      { ok: false, error: 'history.scopeMissing' },
    )
  }
})

test('buildHistoryQuery accepts a store snapshot-style scope object', () => {
  const built = buildHistoryQuery(
    filters(),
    { scope: 'session', sessionId: 'sess-9' },
    0,
    NOW,
  )
  assert.equal(built.ok, true)
  assert.equal(built.request.scope, 'session')
  assert.equal(built.request.sessionId, 'sess-9')
})

/* ----------------------------------------------------- pagination generation */

test('createHistoryGeneration freezes the time window for the whole scroll', () => {
  const generation = createHistoryGeneration(
    filters({ range: 'today' }),
    { kind: 'global', sessionId: null },
    NOW,
  )
  assert.equal(generation.ok, true)
  assert.equal(generation.error, null)
  assert.equal(generation.now, NOW)
  assert.equal(generation.request.from, new Date(2026, 10, 22, 0, 0, 0, 0).getTime())
  assert.equal(generation.request.to, NOW)
  assert.equal(generation.request.limit, HISTORY_PAGE_SIZE)
  assert.equal(generation.request.offset, 0)
  assert.equal(Object.isFrozen(generation), true)
  assert.equal(Object.isFrozen(generation.request), true)
})

test('nextPage reuses the generation request and never re-reads the clock', () => {
  const generation = createHistoryGeneration(
    filters({ range: 'last7Days', result: 'error' }),
    { kind: 'session', sessionId: 'sess-1' },
    NOW,
  )
  const originalNow = Date.now
  Date.now = () => NOW + 6 * 60 * 60 * 1000
  try {
    const first = nextPage(generation, 0)
    const second = nextPage(generation, 50)
    const third = nextPage(generation, 100)
    assert.equal(first.ok, true)
    assert.equal(first.request.offset, 0)
    assert.equal(second.request.offset, 50)
    assert.equal(third.request.offset, 100)
    for (const page of [first, second, third]) {
      assert.equal(page.request.from, generation.request.from)
      assert.equal(page.request.to, generation.request.to)
      assert.equal(page.request.limit, HISTORY_PAGE_SIZE)
      assert.equal(page.request.scope, 'session')
      assert.equal(page.request.sessionId, 'sess-1')
      assert.equal(page.request.result, 'error')
    }
    assert.equal(second.request.to, NOW)
    // The base request stays at offset 0; pages are copies.
    assert.equal(generation.request.offset, 0)
  } finally {
    Date.now = originalNow
  }
})

test('a new generation captures a new now for relative ranges', () => {
  const later = NOW + 60 * 60 * 1000
  const first = createHistoryGeneration(filters({ range: 'today' }), { kind: 'global' }, NOW)
  const second = createHistoryGeneration(filters({ range: 'today' }), { kind: 'global' }, later)
  assert.equal(first.request.from, second.request.from)
  assert.notEqual(first.request.to, second.request.to)
  assert.equal(first.request.to, NOW)
  assert.equal(second.request.to, later)
  assert.notEqual(first, second)
})

test('invalid filters produce a generation with the locale error and no request', () => {
  const reversed = createHistoryGeneration(
    filters({ range: 'custom', fromDate: '2026-11-05', toDate: '2026-11-01' }),
    { kind: 'global' },
    NOW,
  )
  assert.deepEqual(reversed, {
    ok: false,
    error: 'history.invalidRange',
    now: NOW,
    request: null,
  })
  assert.deepEqual(nextPage(reversed, 0), { ok: false, error: 'history.invalidRange' })
  assert.deepEqual(nextPage(null, 50), { ok: false, error: 'history.scopeMissing' })
})

test('a response from an older generation is discarded', () => {
  const older = createHistoryGeneration(filters({ range: 'today' }), { kind: 'global' }, NOW)
  const newer = createHistoryGeneration(filters({ range: 'today' }), { kind: 'global' }, NOW + 1000)
  assert.equal(canApplyHistoryPage(older, newer, 0, 0), false)
  assert.equal(canApplyHistoryPage(newer, newer, 0, 0), true)
  assert.equal(canApplyHistoryPage(newer, newer, 0, 50), false)
  assert.equal(canApplyHistoryPage(null, newer, 0, 0), false)
  assert.equal(canApplyHistoryPage(newer, newer, -1, -1), false)
})

test('a load-more page is only applied at the loaded offset', () => {
  const generation = createHistoryGeneration(filters(), { kind: 'global' }, NOW)
  // Settled first page of 50 rows: only offset 50 may append.
  assert.equal(canApplyHistoryPage(generation, generation, 50, 50), true)
  // A replacement first page moved the cursor back to 0: offset 50 must not
  // append (it would duplicate rows / skip the replacement).
  assert.equal(canApplyHistoryPage(generation, generation, 50, 0), false)
  // A page requested at 0 is only valid on an empty page.
  assert.equal(canApplyHistoryPage(generation, generation, 0, 0), true)
  assert.equal(canApplyHistoryPage(generation, generation, 0, 50), false)
})

/* -------------------------------------------------------------- summary */

test('executed summaries prefer events, then changes, then prompts', () => {
  assert.deepEqual(
    recordSummary(record('executed', { events: ['evt.a', 'evt.b'], changes: ['x'], prompts: 3 })),
    { key: 'records.summary.events', params: { count: 2, names: 'evt.a, evt.b' } },
  )
  assert.deepEqual(
    recordSummary(record('executed', { changes: ['counter'], prompts: 3 })),
    { key: 'records.summary.changes', params: { count: 1, names: 'counter' } },
  )
  assert.deepEqual(
    recordSummary(record('executed', { prompts: 3 })),
    { key: 'records.summary.prompts', params: { count: 3 } },
  )
  assert.deepEqual(
    recordSummary(record('executed', {})),
    { key: 'records.summary.executed', params: {} },
  )
})

test('executed prompt summaries prefer the delivered-prompt preview', () => {
  assert.deepEqual(
    recordSummary(record('executed', { prompts: 2, promptPreviews: ['hello world', 'second'] })),
    { key: 'records.summary.promptsPreview', params: { count: 2, preview: 'hello world' } },
  )
  assert.deepEqual(
    recordSummary(record('executed', { prompts: 1, promptPreviews: [] })),
    { key: 'records.summary.prompts', params: { count: 1 } },
  )
  assert.deepEqual(
    recordSummary(record('executed', { prompts: 1, promptPreviews: ['', '  '] })),
    { key: 'records.summary.prompts', params: { count: 1 } },
  )
  // events/changes still win over the prompt preview in the one-line summary.
  assert.deepEqual(
    recordSummary(record('executed', { changes: ['x'], prompts: 1, promptPreviews: ['hi'] })),
    { key: 'records.summary.changes', params: { count: 1, names: 'x' } },
  )
})

test('long event/change lists are truncated with an ellipsis', () => {
  const many = Array.from({ length: 20 }, (_, index) => `event-${index}`)
  const summary = recordSummary(record('executed', { events: many }))
  assert.equal(summary.params.count, 20)
  assert.ok(summary.params.names.length <= 80, summary.params.names)
  assert.ok(summary.params.names.endsWith('…'))
})

test('skipped summaries expose the reason', () => {
  for (const reason of ['filter', 'limit-daily', 'limit-total', 'unavailable']) {
    assert.deepEqual(
      recordSummary(record('skipped', { reason })),
      { key: `records.reason.${reason}`, params: {} },
    )
  }
  assert.deepEqual(
    recordSummary(record('skipped', { reason: 'weird' })),
    { key: 'records.summary.skippedReason', params: { reason: 'weird' } },
  )
  assert.deepEqual(
    recordSummary(record('skipped', {})),
    { key: 'records.summary.skipped', params: {} },
  )
})

test('delayed summaries show a compact duration', () => {
  assert.deepEqual(
    recordSummary(record('delayed', { delayMs: 90000 })),
    { key: 'records.summary.delayed', params: { duration: '1m 30s' } },
  )
  assert.deepEqual(
    recordSummary(record('delayed', {})),
    { key: 'records.summary.delayedMissing', params: {} },
  )
})

test('error summaries show code and a truncated message', () => {
  assert.deepEqual(
    recordSummary(record('error', { error: { code: 'trigger/internal-error', message: 'boom' } })),
    {
      key: 'records.summary.error',
      params: { code: 'trigger/internal-error', message: 'boom' },
    },
  )
  const long = recordSummary(
    record('error', { error: { code: 'trigger/internal-error', message: 'x'.repeat(200) } }),
  )
  assert.ok(long.params.message.length <= 80)
  assert.ok(long.params.message.endsWith('…'))

  assert.deepEqual(
    recordSummary(record('error', { error: { code: 'trigger/forbidden' } })),
    { key: 'records.summary.errorCode', params: { code: 'trigger/forbidden' } },
  )
  assert.deepEqual(
    recordSummary(record('error', {})),
    { key: 'records.summary.errorUnknown', params: {} },
  )
})

test('unknown or missing results degrade gracefully', () => {
  assert.deepEqual(
    recordSummary(record('weird', {})),
    { key: 'records.summary.unknown', params: { result: 'weird' } },
  )
  assert.deepEqual(
    recordSummary(null),
    { key: 'records.summary.unknown', params: { result: '—' } },
  )
})

test('truncateText keeps short text and cuts long text at the limit', () => {
  assert.equal(truncateText('short', 10), 'short')
  assert.equal(truncateText('abcdefghij', 10), 'abcdefghij')
  const cut = truncateText('abcdefghijk', 10)
  assert.equal(cut, 'abcdefghi…')
  assert.equal(cut.length, 10)
  assert.equal(truncateText('  padded  ', 20), '  padded  ')
  assert.equal(truncateText(null, 10), '')
})

/* ---------------------------------------------------------- result meta */

test('resultMeta maps the four contract results to label keys and tones', () => {
  assert.deepEqual(resultMeta('executed'), { labelKey: 'result.executed', tone: 'success' })
  assert.deepEqual(resultMeta('skipped'), { labelKey: 'result.skipped', tone: 'muted' })
  assert.deepEqual(resultMeta('delayed'), { labelKey: 'result.delayed', tone: 'accent' })
  assert.deepEqual(resultMeta('error'), { labelKey: 'result.error', tone: 'danger' })
  assert.deepEqual(resultMeta('weird'), { labelKey: 'result.unknown', tone: 'muted' })
  assert.deepEqual(resultMeta(undefined), { labelKey: 'result.unknown', tone: 'muted' })
})

/* ----------------------------------------------------------- detail rows */

test('detailRows groups trigger/events/changes/prompts/error in order', () => {
  const groups = detailRows(record('executed', {
    round: 2,
    trigger: {
      kind: 'event',
      taskId: 'task-aaaaaaaa-1111',
      eventName: 'evt.x',
      triggerUtcTime: NOW,
      isDelayWake: true,
    },
    events: ['evt.a', 'evt.b'],
    changes: ['counter'],
    prompts: 2,
    error: { code: 'trigger/internal-error', message: 'boom' },
  }))

  assert.deepEqual(groups.map((group) => group.key), [
    'trigger', 'events', 'changes', 'prompts', 'error',
  ])
  const trigger = groups[0]
  assert.deepEqual(trigger.rows.map((row) => row.key), [
    'kind', 'taskId', 'eventName', 'triggerUtcTime', 'isDelayWake',
  ])
  assert.equal(trigger.rows.find((row) => row.key === 'triggerUtcTime').kind, 'time')
  assert.equal(trigger.rows.find((row) => row.key === 'triggerUtcTime').value, NOW)
  assert.equal(trigger.rows.find((row) => row.key === 'isDelayWake').kind, 'boolean')

  assert.deepEqual(groups[1].rows[0].value, ['evt.a', 'evt.b'])
  assert.equal(groups[1].rows[0].kind, 'list')
  assert.deepEqual(groups[2].rows[0].value, ['counter'])
  assert.equal(groups[3].rows[0].value, 2)
  assert.equal(groups[3].rows[0].kind, 'count')
  assert.deepEqual(groups[4].rows.map((row) => row.key), ['code', 'message'])
})

test('detailRows lists delivered prompt previews under the prompts group', () => {
  const groups = detailRows(record('executed', { prompts: 2, promptPreviews: ['first', 'second'] }))
  const prompts = groups.find((group) => group.key === 'prompts')
  assert.deepEqual(prompts.rows.map((row) => row.key), ['prompts', 'promptPreviews'])
  assert.equal(prompts.rows[0].value, 2)
  assert.equal(prompts.rows[0].kind, 'count')
  assert.deepEqual(prompts.rows[1].value, ['first', 'second'])
  assert.equal(prompts.rows[1].kind, 'list')

  const withoutPreview = detailRows(record('executed', { prompts: 1 }))
  assert.deepEqual(
    withoutPreview.find((group) => group.key === 'prompts').rows.map((row) => row.key),
    ['prompts'],
  )
})

test('detailRows drops empty values and missing groups', () => {
  const groups = detailRows(record('skipped', {
    trigger: {
      kind: 'task',
      taskId: null,
      eventName: null,
      triggerUtcTime: Number.NaN,
      isDelayWake: false,
    },
    events: [],
    changes: [],
    prompts: 0,
  }))
  assert.deepEqual(groups.map((group) => group.key), ['trigger', 'prompts'])
  assert.deepEqual(groups[0].rows.map((row) => row.key), ['kind', 'isDelayWake'])
  assert.equal(groups[1].rows[0].value, 0)

  assert.deepEqual(detailRows(record('executed', { error: {} })), [])
  assert.deepEqual(detailRows({}), [])
  assert.deepEqual(detailRows(null), [])
})

test('basicRows always shows the record source, then optional fields', () => {
  const skipped = basicRows(record('skipped', { round: 3, reason: 'filter', delayMs: 1500 }))
  assert.deepEqual(
    skipped.map((row) => row.key),
    ['recordSource', 'round', 'reason', 'delayMs'],
  )
  assert.equal(skipped[0].value, 'real')
  assert.equal(skipped[1].kind, 'count')
  assert.equal(skipped[2].kind, 'reason')
  assert.equal(skipped[3].kind, 'duration')
  assert.equal(skipped[3].value, 1500)

  const plain = basicRows(record('executed', {}))
  assert.deepEqual(plain.map((row) => [row.key, row.value]), [['recordSource', 'real']])
})

test('basicRows marks simulated records and shows the simulation batch/time', () => {
  const simulated = {
    ...record('executed', {
      round: 1,
      simulationId: 'sim-1234',
      simulationAt: NOW - 1000,
      simulationRoot: { taskId: 't-1', triggerType: 'shell', forcedUnavailable: false },
    }),
    simulated: true,
  }
  assert.deepEqual(
    basicRows(simulated).map((row) => [row.key, row.value, row.kind]),
    [
      ['recordSource', 'simulated', 'source'],
      ['round', 1, 'count'],
      ['simulationId', 'sim-1234', 'text'],
      ['simulationAt', NOW - 1000, 'time'],
    ],
  )

  // 0.2.0 及更早的记录只有 detail.simulated，没有顶层字段
  const legacy = record('executed', {
    simulationId: 'sim-old',
    simulationAt: NOW,
    simulated: true,
  })
  assert.equal(recordIsSimulated(legacy), true)
  assert.equal(basicRows(legacy)[0].value, 'simulated')

  assert.equal(recordIsSimulated(record()), false)
  assert.equal(recordIsSimulated(null), false)
})

test('recordTaskTarget prefers the catalog task session over the current scope', () => {
  const sessionTask = { taskId: 'task-1', sessionId: 'sess-1' }
  assert.deepEqual(
    recordTaskTarget(record(), sessionTask, { kind: 'global' }),
    { scope: 'session', sessionId: 'sess-1', taskId: 'task-aaaaaaaa-1111' },
  )
  assert.deepEqual(
    recordTaskTarget(record(), { taskId: 'task-1', sessionId: null }, { kind: 'global' }),
    { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' },
  )
  assert.deepEqual(
    recordTaskTarget(record(), null, { kind: 'session', sessionId: 'sess-2' }),
    { scope: 'session', sessionId: 'sess-2', taskId: 'task-aaaaaaaa-1111' },
  )
  assert.deepEqual(
    recordTaskTarget(record(), null, { kind: 'global', sessionId: null }),
    { scope: 'global', sessionId: null, taskId: 'task-aaaaaaaa-1111' },
  )
})

/* ---------------------------------------------------------- detail JSON */

test('formatDetailJson sorts keys recursively and keeps array order', () => {
  const a = formatDetailJson({
    b: 1,
    a: { z: 2, y: [3, { q: 1, p: 2 }] },
  })
  const b = formatDetailJson({
    a: { y: [3, { p: 2, q: 1 }], z: 2 },
    b: 1,
  })
  assert.equal(a, b)
  assert.deepEqual(JSON.parse(a), {
    a: { y: [3, { p: 2, q: 1 }], z: 2 },
    b: 1,
  })
  assert.match(a, /^\{\n {2}"a": \{\n {4}"y": \[/)
  assert.ok(a.indexOf('"p"') < a.indexOf('"q"'))
})

test('formatDetailJson handles null, undefined and primitives', () => {
  assert.equal(formatDetailJson(null), '{}')
  assert.equal(formatDetailJson(undefined), '{}')
  assert.equal(formatDetailJson({}), '{}')
  assert.equal(formatDetailJson('text'), '{}')
})

/* ------------------------------------------------------------ pagination */

test('the history reducer replaces the first page and accumulates offsets', () => {
  const zero = createHistoryState()
  assert.deepEqual(zero, { records: [], offset: 0, hasMore: false })

  const first = reduceHistory(zero, {
    type: 'replace',
    page: { records: [record(), record()], hasMore: true },
  })
  assert.equal(first.records.length, 2)
  assert.equal(first.offset, 2)
  assert.equal(first.hasMore, true)

  const second = reduceHistory(first, {
    type: 'append',
    page: { records: [record()], hasMore: true },
  })
  assert.equal(second.records.length, 3)
  assert.equal(second.offset, 3)
  assert.equal(second.hasMore, true)

  const last = reduceHistory(second, {
    type: 'append',
    page: { records: [], hasMore: false },
  })
  assert.equal(last.offset, 3)
  assert.equal(last.hasMore, false)
})

test('append is a no-op without more pages and reset clears everything', () => {
  const exhausted = reduceHistory(createHistoryState(), {
    type: 'replace',
    page: { records: [record()], hasMore: false },
  })
  const ignored = reduceHistory(exhausted, {
    type: 'append',
    page: { records: [record()], hasMore: true },
  })
  assert.equal(ignored, exhausted)

  const reset = reduceHistory(exhausted, { type: 'reset' })
  assert.deepEqual(reset, createHistoryState())
  assert.notEqual(reset, exhausted)
})

test('replace resets the offset to the incoming page length', () => {
  const previous = reduceHistory(createHistoryState(), {
    type: 'replace',
    page: { records: [record(), record(), record()], hasMore: true },
  })
  const replaced = reduceHistory(previous, {
    type: 'replace',
    page: { records: [record()], hasMore: true },
  })
  assert.equal(replaced.records.length, 1)
  assert.equal(replaced.offset, 1)
})

/* -------------------------------------------------------------- filters */

test('hasActiveFilters ignores defaults and detects every active filter', () => {
  assert.equal(hasActiveFilters(filters()), false)
  assert.equal(hasActiveFilters(filters({ taskId: 'task-1' })), true)
  assert.equal(hasActiveFilters(filters({ result: 'error' })), true)
  assert.equal(hasActiveFilters(filters({ source: 'simulated' })), true)
  assert.equal(hasActiveFilters(filters({ source: 'real' })), true)
  assert.equal(hasActiveFilters(filters({ range: 'today' })), true)
  assert.equal(hasActiveFilters(filters({ range: 'custom' })), true)
  assert.equal(hasActiveFilters(null), false)
})

/* ------------------------------------ task name / trigger-type snapshot */

test('records keep the task-name snapshot and the English trigger type', () => {
  const record = {
    v: 1,
    pluginVersion: '0.1.0',
    time: NOW,
    taskId: 't-1',
    result: 'executed',
    detail: {
      round: 1,
      taskName: 'E2E_LIVE_DELIVER',
      triggerType: 'periodic',
      trigger: { kind: 'task', taskId: 't-1', eventName: null },
    },
  }
  assert.deepEqual(
    basicRows(record).map((row) => [row.key, row.labelKey, row.value]),
    [
      ['recordSource', 'records.detail.recordSource', 'real'],
      ['taskName', 'records.detail.taskName', 'E2E_LIVE_DELIVER'],
      ['round', 'records.detail.round', 1],
    ],
  )
  const trigger = detailRows(record).find((group) => group.key === 'trigger')
  assert.ok(trigger !== undefined)
  assert.deepEqual(
    trigger.rows.map((row) => [row.key, row.labelKey, row.value]),
    [
      ['triggerType', 'records.detail.triggerType', 'periodic'],
      ['kind', 'records.detail.source', 'task'],
      ['taskId', 'records.detail.taskId', 't-1'],
    ],
  )
})

/* ----------------------------------------------------------------- i18n */

test('the exported i18n key list is complete and unique', () => {
  assert.ok(RECORD_I18N_KEYS.length > 0)
  assert.equal(new Set(RECORD_I18N_KEYS).size, RECORD_I18N_KEYS.length)
  // Dynamic result/reason/time-range keys are generated from model constants,
  // so every contract value and skip reason must be represented.
  for (const result of RUN_RESULTS) assert.ok(RECORD_I18N_KEYS.includes(`result.${result}`))
  for (const reason of SKIP_REASONS) assert.ok(RECORD_I18N_KEYS.includes(`records.reason.${reason}`))
  for (const key of Object.values(TIME_RANGE_KEYS)) assert.ok(RECORD_I18N_KEYS.includes(key))
  for (const key of RECORD_I18N_KEYS) {
    assert.equal(typeof zh[key], 'string', `missing zh ${key}`)
    assert.equal(typeof en[key], 'string', `missing en ${key}`)
  }
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
})
