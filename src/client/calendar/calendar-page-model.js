/**
 * P9 calendar page model — pure selectors shared by `CalendarPage.jsx` and its
 * unit tests (design §4.1 / §6).
 *
 * The page renders three summaries (delay / probe / upcoming time triggers) and
 * the selected day's triggers inline. Everything that can be decided without
 * React lives here so the ordering, filtering and layout rules stay testable.
 *
 * @module dsh-trigger/client/calendar-page-model
 */

import { dayKey, monthRange, weekRange } from '../shared/calendar.js'

/** Container width (CSS px) below which the page collapses to one column. */
export const LAYOUT_BREAKPOINT = 720

/** How many rows one summary card shows. */
export const SUMMARY_LIMIT = 3

/** Trigger types listed as "upcoming time triggers" (design §6). */
export const TIME_TRIGGER_TYPES = Object.freeze(['at', 'after', 'periodic', 'random', 'cron'])

/** Trigger types listed as probes (design §6). */
export const PROBE_TRIGGER_TYPES = Object.freeze(['shell', 'web'])

/**
 * `catalog` request for one calendar page.
 *
 * The global page must not pull Session tasks in (`includeGlobal` only makes
 * sense for the session scope), and a session page without a session id falls
 * back to the global catalog instead of sending an unusable request.
 *
 * @param {{ scopeKind?: 'global' | 'session', sessionId?: string | null }} input
 * @returns {{ scope: 'global' } | { scope: 'session', sessionId: string, includeGlobal: false }}
 */
export function buildCalendarRequest(input = {}) {
  const sessionId = input.sessionId
  if (input.scopeKind === 'session' && typeof sessionId === 'string' && sessionId !== '') {
    return { scope: 'session', sessionId, includeGlobal: false }
  }
  return { scope: 'global' }
}

/**
 * Stable key of one calendar request (for `useAsync` dependencies / tests).
 *
 * @param {{ scope: string, sessionId?: string | null }} request
 * @returns {string}
 */
export function calendarRequestKey(request) {
  if (request === null || typeof request !== 'object') return 'global'
  if (request.scope === 'session') return `session:${String(request.sessionId ?? '')}`
  return 'global'
}

/**
 * Layout mode for one measured container width.
 *
 * @param {number} width - container width in CSS pixels.
 * @returns {'single' | 'two-column'} layout.
 */
export function calendarLayoutFor(width) {
  if (!Number.isFinite(width) || width <= 0) return 'two-column'
  return width < LAYOUT_BREAKPOINT ? 'single' : 'two-column'
}

/**
 * Keep only rows that belong to the page's own scope.
 *
 * The Host dashboard/occurrences read merges global tasks into a session
 * request (and the global request may carry stale session rows). The P9
 * calendar must never show or open a trigger from the other scope, so both
 * occurrence and delay rows are filtered by their recorded `sessionId`.
 *
 * @template {{ sessionId?: string | null }} T
 * @param {T[] | null | undefined} items
 * @param {{ scopeKind?: 'global' | 'session', sessionId?: string | null }} input
 * @returns {T[]}
 */
export function filterScopeItems(items, input = {}) {
  const rows = Array.isArray(items) ? items : []
  const sessionId = input.sessionId
  if (input.scopeKind === 'session') {
    if (typeof sessionId !== 'string' || sessionId === '') return []
    return rows.filter((row) => row !== null && typeof row === 'object' && row.sessionId === sessionId)
  }
  return rows.filter((row) => (
    row !== null
    && typeof row === 'object'
    && (row.sessionId === null || row.sessionId === undefined)
  ))
}

/**
 * Visible range for one calendar view cursor, in the shape `store.setRange`
 * expects.
 *
 * @param {'month' | 'week'} view
 * @param {Date | number} cursor
 * @returns {{ from: number, to: number }}
 */
export function dayRangeFor(view, cursor) {
  const date = cursor instanceof Date ? cursor : new Date(cursor ?? Date.now())
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
  return view === 'week'
    ? weekRange(safeDate, 1)
    : monthRange(safeDate.getFullYear(), safeDate.getMonth(), 1)
}

/**
 * The day selected when the page opens (today).
 *
 * @param {number} [now]
 * @returns {{ date: Date, key: string }}
 */
export function initialSelectedDay(now = Date.now()) {
  const date = new Date(now)
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
  return { date: safeDate, key: dayKey(safeDate) }
}

/**
 * Bucket of one selected day.
 *
 * @param {Map<string, any> | null | undefined} buckets - `occurrencesToCells` result.
 * @param {string} key - `YYYY-MM-DD`.
 * @returns {any | null} the bucket or null.
 */
export function selectedBucket(buckets, key) {
  if (buckets === null || buckets === undefined || typeof buckets.get !== 'function') return null
  return buckets.get(key) ?? null
}

/**
 * Trigger rows of the selected day (inline list, design §4.1).
 *
 * @param {any} bucket - `occurrencesToCells` bucket.
 * @returns {Array<object>} rows; empty when the day has no trigger.
 */
export function selectedDayItems(bucket) {
  if (bucket === null || bucket === undefined) return []
  return Array.isArray(bucket.items) ? bucket.items : []
}

/**
 * Sort helper: `nextAt` ascending, missing/invalid timestamps last.
 *
 * @param {number | null | undefined} left
 * @param {number | null | undefined} right
 * @returns {number}
 */
export function compareNextAt(left, right) {
  const a = typeof left === 'number' && Number.isFinite(left) ? left : null
  const b = typeof right === 'number' && Number.isFinite(right) ? right : null
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

/**
 * Sort helper: `fireAt` ascending, missing/invalid timestamps last.
 *
 * @param {number | null | undefined} left
 * @param {number | null | undefined} right
 * @returns {number}
 */
export function compareFireAt(left, right) {
  return compareNextAt(left, right)
}

/**
 * Split one sorted list into the first `limit` rows plus its total.
 *
 * @template T
 * @param {T[]} items - sorted rows.
 * @param {number} [limit]
 * @returns {{ items: T[], total: number }} summary.
 */
export function summarizeList(items, limit = SUMMARY_LIMIT) {
  const rows = Array.isArray(items) ? items : []
  const bound = Number.isSafeInteger(limit) && limit >= 0 ? limit : SUMMARY_LIMIT
  return { items: rows.slice(0, bound), total: rows.length }
}

/**
 * Delay summary: pending delayed tasks by `fireAt` (design §6).
 *
 * @param {Array<{ taskId: string, fireAt?: unknown }> | null | undefined} delays
 * @param {number} [limit]
 * @returns {{ items: any[], total: number }}
 */
export function summarizeDelays(delays, limit = SUMMARY_LIMIT) {
  const rows = Array.isArray(delays) ? [...delays] : []
  rows.sort((left, right) => compareFireAt(left?.fireAt, right?.fireAt))
  return summarizeList(rows, limit)
}

/**
 * Probe summary: `shell` / `web` tasks by `nextAt` (null last), design §6.
 *
 * @param {Array<{ triggerType?: string, nextAt?: unknown }> | null | undefined} tasks
 * @param {number} [limit]
 * @returns {{ items: any[], total: number }}
 */
export function summarizeProbes(tasks, limit = SUMMARY_LIMIT) {
  const rows = (Array.isArray(tasks) ? tasks : []).filter((task) =>
    PROBE_TRIGGER_TYPES.includes(task?.triggerType))
  rows.sort((left, right) => compareNextAt(left?.nextAt, right?.nextAt))
  return summarizeList(rows, limit)
}

/**
 * Upcoming time-trigger summary by `nextAt` (null last), design §6.
 *
 * @param {Array<{ triggerType?: string, nextAt?: unknown }> | null | undefined} tasks
 * @param {number} [limit]
 * @returns {{ items: any[], total: number }}
 */
export function summarizeTimeTriggers(tasks, limit = SUMMARY_LIMIT) {
  const rows = (Array.isArray(tasks) ? tasks : []).filter((task) =>
    TIME_TRIGGER_TYPES.includes(task?.triggerType))
  rows.sort((left, right) => compareNextAt(left?.nextAt, right?.nextAt))
  return summarizeList(rows, limit)
}

/**
 * Header counters of the page (total / active / paused).
 *
 * Dashboard stats win when present (they cover both scopes the Host resolved);
 * the catalog rows are the fallback so the header still says something before
 * the dashboard read lands.
 *
 * @param {{ total?: unknown, active?: unknown, paused?: unknown } | null | undefined} stats
 * @param {Array<{ available?: unknown }> | null | undefined} tasks
 * @returns {{ total: number, active: number, paused: number }}
 */
export function headerCounters(stats, tasks) {
  const rows = Array.isArray(tasks) ? tasks : []
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null)
  const fallbackActive = rows.filter((task) => task?.available !== false).length
  const fallbackPaused = rows.length - fallbackActive
  const total = count(stats?.total) ?? rows.length
  const active = count(stats?.active) ?? fallbackActive
  const paused = count(stats?.paused) ?? fallbackPaused
  return { total, active, paused }
}

/**
 * All summary cards of the page in one value (used by the component and tests).
 *
 * @param {{ delays?: Array<object>, tasks?: Array<object>, stats?: object }} input
 * @returns {{
 *   delays: { items: any[], total: number },
 *   probes: { items: any[], total: number },
 *   timeTriggers: { items: any[], total: number },
 *   counters: { total: number, active: number, paused: number },
 * }}
 */
export function buildCalendarSummaries(input = {}) {
  const tasks = Array.isArray(input.tasks) ? input.tasks : []
  return {
    delays: summarizeDelays(input.delays),
    probes: summarizeProbes(tasks),
    timeTriggers: summarizeTimeTriggers(tasks),
    counters: headerCounters(input.stats, tasks),
  }
}
