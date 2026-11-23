/**
 * P9-B2 calendar page model — pure selectors behind `CalendarPage.jsx`
 * (design §4.1/§6).
 *
 * The component itself is JSX, but every decision it makes (catalog request,
 * summary filtering/ordering/limits, selected-day items, layout downgrade,
 * header counters) lives in `calendar-page-model.js` and is covered here.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { monthRange, weekRange, dayKey } from '../../src/client/shared/calendar.js'
import {
  CALENDAR_CELL_TYPES,
  LAYOUT_BREAKPOINT,
  SUMMARY_LIMIT,
  TIME_TRIGGER_TYPES,
  PROBE_TRIGGER_TYPES,
  buildCalendarRequest,
  buildCalendarSummaries,
  calendarLayoutFor,
  calendarRequestKey,
  compareFireAt,
  compareNextAt,
  dayRangeFor,
  filterCalendarOccurrences,
  headerCounters,
  initialSelectedDay,
  selectedBucket,
  selectedDayItems,
  summarizeDelays,
  summarizeList,
  summarizeProbes,
  summarizeTimeTriggers,
} from '../../src/client/calendar/calendar-page-model.js'

/** One catalog task row with sane defaults. */
function task(overrides = {}) {
  return {
    taskId: 'task-x',
    sessionId: null,
    name: 'task',
    available: true,
    triggerType: 'at',
    nextAt: null,
    ...overrides,
  }
}

test('catalog request is scoped and never pulls other scopes in', () => {
  assert.deepEqual(buildCalendarRequest({ scopeKind: 'global' }), { scope: 'global' })
  assert.deepEqual(buildCalendarRequest({ scopeKind: 'session', sessionId: 's-1' }), {
    scope: 'session',
    sessionId: 's-1',
    includeGlobal: false,
  })
  // A session page without a usable session id degrades to global instead of
  // sending a request the Host cannot scope.
  assert.deepEqual(buildCalendarRequest({ scopeKind: 'session', sessionId: '' }), { scope: 'global' })
  assert.deepEqual(buildCalendarRequest({ scopeKind: 'session', sessionId: null }), { scope: 'global' })
  assert.deepEqual(buildCalendarRequest({ scopeKind: 'weird', sessionId: 's-1' }), { scope: 'global' })
})

test('catalog request key distinguishes scopes and is stable', () => {
  assert.equal(calendarRequestKey({ scope: 'global' }), 'global')
  assert.equal(calendarRequestKey({ scope: 'session', sessionId: 's-1' }), 'session:s-1')
  assert.equal(calendarRequestKey({ scope: 'session', sessionId: 's-2' }), 'session:s-2')
  assert.equal(calendarRequestKey(null), 'global')
})

test('layout downgrades to one column below the design breakpoint', () => {
  assert.equal(LAYOUT_BREAKPOINT, 720)
  assert.equal(calendarLayoutFor(0), 'two-column', 'before the first measurement keep the wide layout')
  assert.equal(calendarLayoutFor(Number.NaN), 'two-column')
  assert.equal(calendarLayoutFor(360), 'single')
  assert.equal(calendarLayoutFor(LAYOUT_BREAKPOINT - 1), 'single')
  assert.equal(calendarLayoutFor(LAYOUT_BREAKPOINT), 'two-column')
  assert.equal(calendarLayoutFor(1200), 'two-column')
})

test('visible range follows the month/week view', () => {
  const cursor = new Date(2026, 10, 22, 15, 30)
  assert.deepEqual(dayRangeFor('month', cursor), monthRange(2026, 10, 1))
  assert.deepEqual(dayRangeFor('week', cursor), weekRange(cursor, 1))
  // Invalid cursors fall back to "today" instead of producing NaN ranges.
  const fallback = dayRangeFor('month', new Date('nope'))
  assert.equal(Number.isSafeInteger(fallback.from), true)
  assert.equal(Number.isSafeInteger(fallback.to), true)
  assert.equal(fallback.to > fallback.from, true)
})

test('the page opens on today', () => {
  const now = new Date(2026, 10, 22, 9, 0).getTime()
  const selected = initialSelectedDay(now)
  assert.equal(selected.key, dayKey(new Date(now)))
  assert.equal(selected.date instanceof Date, true)
  assert.equal(initialSelectedDay(new Date('nope').getTime()).key, dayKey(new Date()))
})

test('selected day resolves its bucket and inline items', () => {
  const buckets = new Map([
    ['2026-11-22', { dayKey: '2026-11-22', items: [{ taskId: 'a' }, { taskId: 'b' }], total: 2, overflow: 0 }],
  ])
  assert.equal(selectedBucket(buckets, '2026-11-22').dayKey, '2026-11-22')
  assert.equal(selectedBucket(buckets, '2026-11-23'), null)
  assert.equal(selectedBucket(null, '2026-11-22'), null)
  assert.equal(selectedBucket(undefined, '2026-11-22'), null)
  assert.deepEqual(selectedDayItems(selectedBucket(buckets, '2026-11-22')).map((row) => row.taskId), ['a', 'b'])
  assert.deepEqual(selectedDayItems(null), [])
  assert.deepEqual(selectedDayItems({ items: 'nope' }), [])
})

test('timestamp comparators put missing values last and keep the order stable per key', () => {
  assert.equal(compareNextAt(1, 2) < 0, true)
  assert.equal(compareNextAt(2, 1) > 0, true)
  assert.equal(compareNextAt(1, 1), 0)
  assert.equal(compareNextAt(null, 1) > 0, true)
  assert.equal(compareNextAt(1, null) < 0, true)
  assert.equal(compareNextAt(null, null), 0)
  assert.equal(compareNextAt(Number.NaN, 1) > 0, true)
  assert.equal(compareFireAt(3, 4) < 0, true)
})

test('delay summary sorts by fireAt and keeps the first three plus the total', () => {
  const delays = [
    { taskId: 'c', fireAt: 300 },
    { taskId: 'a', fireAt: 100 },
    { taskId: 'e', fireAt: null },
    { taskId: 'b', fireAt: 200 },
    { taskId: 'd', fireAt: 400 },
  ]
  const summary = summarizeDelays(delays)
  assert.equal(SUMMARY_LIMIT, 3)
  assert.deepEqual(summary.items.map((row) => row.taskId), ['a', 'b', 'c'])
  assert.equal(summary.total, 5)
  assert.deepEqual(summarizeDelays([]), { items: [], total: 0 })
  assert.deepEqual(summarizeDelays(undefined), { items: [], total: 0 })
  // The input array is not mutated.
  assert.equal(delays[0].taskId, 'c')
})

test('probe summary keeps shell/web only, by nextAt with nulls last', () => {
  assert.deepEqual(PROBE_TRIGGER_TYPES, ['shell', 'web'])
  const tasks = [
    task({ taskId: 'cron', triggerType: 'cron', nextAt: 100 }),
    task({ taskId: 'shell-late', triggerType: 'shell', nextAt: 300 }),
    task({ taskId: 'web-soon', triggerType: 'web', nextAt: 200 }),
    task({ taskId: 'shell-null', triggerType: 'shell', nextAt: null }),
    task({ taskId: 'shell-mid', triggerType: 'shell', nextAt: 250 }),
  ]
  const summary = summarizeProbes(tasks)
  assert.deepEqual(summary.items.map((row) => row.taskId), ['web-soon', 'shell-mid', 'shell-late'])
  // Unscheduled/expired rows are not "upcoming".
  assert.equal(summary.total, 3)
  assert.deepEqual(summarizeProbes([]), { items: [], total: 0 })
})

test('time-trigger summary excludes expired one-shot at tasks without a next run', () => {
  const tasks = [
    task({ taskId: 'expired-at', triggerType: 'at', nextAt: null }),
    task({ taskId: 'future-at', triggerType: 'at', nextAt: 100 }),
  ]
  const summary = summarizeTimeTriggers(tasks)
  assert.deepEqual(summary.items.map((row) => row.taskId), ['future-at'])
  assert.equal(summary.total, 1)
})

test('time-trigger summary keeps the five time types by nextAt', () => {
  assert.deepEqual(TIME_TRIGGER_TYPES, ['at', 'after', 'periodic', 'random', 'cron'])
  const tasks = [
    task({ taskId: 'event', triggerType: 'event', nextAt: 10 }),
    task({ taskId: 'variable', triggerType: 'variable', nextAt: 20 }),
    task({ taskId: 'at', triggerType: 'at', nextAt: 500 }),
    task({ taskId: 'after', triggerType: 'after', nextAt: 100 }),
    task({ taskId: 'periodic', triggerType: 'periodic', nextAt: 300 }),
    task({ taskId: 'random', triggerType: 'random', nextAt: 200 }),
    task({ taskId: 'cron', triggerType: 'cron', nextAt: 400 }),
  ]
  const summary = summarizeTimeTriggers(tasks)
  assert.deepEqual(summary.items.map((row) => row.taskId), ['after', 'random', 'periodic'])
  assert.equal(summary.total, 5)
})

test('summarizeList keeps order, applies the limit and reports the full total', () => {
  assert.deepEqual(summarizeList([1, 2, 3, 4], 2), { items: [1, 2], total: 4 })
  assert.deepEqual(summarizeList([1]), { items: [1], total: 1 })
  assert.deepEqual(summarizeList([], 3), { items: [], total: 0 })
  assert.deepEqual(summarizeList(null), { items: [], total: 0 })
  // A negative/absurd limit falls back to the default instead of slicing weirdly.
  assert.deepEqual(summarizeList([1, 2, 3, 4, 5], -1).items.length, SUMMARY_LIMIT)
})

test('header counters prefer dashboard stats and fall back to the catalog rows', () => {
  assert.deepEqual(
    headerCounters({ total: 9, active: 7, paused: 2 }, []),
    { total: 9, active: 7, paused: 2 },
  )
  assert.deepEqual(
    headerCounters(null, [task({ available: true }), task({ available: true }), task({ available: false })]),
    { total: 3, active: 2, paused: 1 },
  )
  assert.deepEqual(headerCounters(undefined, null), { total: 0, active: 0, paused: 0 })
  // Invalid stats values fall back to the rows instead of printing NaN/negatives.
  assert.deepEqual(headerCounters({ total: Number.NaN, active: -1, paused: 2 }, [task()]), {
    total: 1,
    active: 1,
    paused: 2,
  })
})

test('one call builds all three summaries and the header counters', () => {
  const result = buildCalendarSummaries({
    delays: [{ taskId: 'd1', fireAt: 50 }],
    tasks: [
      task({ taskId: 'web', triggerType: 'web', nextAt: 10 }),
      task({ taskId: 'shell', triggerType: 'shell', nextAt: 20 }),
      task({ taskId: 'every', triggerType: 'periodic', nextAt: 30 }),
    ],
    stats: { total: 3, active: 3, paused: 0 },
  })
  assert.deepEqual(result.delays.items.map((row) => row.taskId), ['d1'])
  assert.equal(result.delays.total, 1)
  assert.deepEqual(result.probes.items.map((row) => row.taskId), ['web', 'shell'])
  assert.equal(result.probes.total, 2)
  assert.deepEqual(result.timeTriggers.items.map((row) => row.taskId), ['every'])
  assert.deepEqual(result.counters, { total: 3, active: 3, paused: 0 })
})


/* ---------------------------------------------------- calendar day cells */

test('filterCalendarOccurrences keeps only scheduled trigger points in day cells', () => {
  const rows = [
    { taskId: 'a', triggerType: 'at' },
    { taskId: 'b', triggerType: 'periodic' },
    { taskId: 'c', triggerType: 'random' },
    { taskId: 'd', triggerType: 'cron' },
    // Not "this day at this time" events: probes, after-delays, event triggers.
    { taskId: 'e', triggerType: 'shell' },
    { taskId: 'f', triggerType: 'web' },
    { taskId: 'g', triggerType: 'after' },
    { taskId: 'h', triggerType: 'event' },
    { taskId: 'i', triggerType: 'variable' },
  ]
  assert.deepEqual(
    filterCalendarOccurrences(rows).map((row) => row.taskId),
    ['a', 'b', 'c', 'd'],
  )
  assert.deepEqual([...CALENDAR_CELL_TYPES], ['at', 'periodic', 'random', 'cron'])
  // Defensive: non-arrays and junk entries never throw.
  assert.deepEqual(filterCalendarOccurrences(null), [])
  assert.deepEqual(filterCalendarOccurrences([null, 'x', { triggerType: 'at' }]), [{ triggerType: 'at' }])
})
