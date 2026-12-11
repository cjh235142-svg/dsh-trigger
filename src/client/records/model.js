/**
 * P5 records model — pure, React-free logic for the execution-records tab.
 *
 * Everything user-visible is returned as a locale key (plus interpolation
 * parameters) instead of copy, so this module stays testable in plain Node and
 * the component owns translation. Record shapes follow contract §3.3
 * (`RunRecord`); `detail` is treated as opaque Host data.
 */

import { formatDuration } from '../shared/format.js'

/** Contract `history.limit` used by the records tab (design D-P5-1). */
export const HISTORY_PAGE_SIZE = 50

/** Contract `history.result` values, in display order. */
export const RUN_RESULTS = Object.freeze(['executed', 'skipped', 'delayed', 'error'])

/** Time-range keys supported by the filter bar. */
export const TIME_RANGES = Object.freeze(['today', 'last7Days', 'all', 'custom'])

/** Locale key for each `TIME_RANGES` value (also exported for i18n checks). */
export const TIME_RANGE_KEYS = Object.freeze({
  today: 'records.filter.today',
  last7Days: 'records.filter.last7Days',
  all: 'records.filter.allTime',
  custom: 'records.filter.custom',
})

/** Record-source filter values, in display order (`all` omits the request). */
export const RECORD_SOURCES = Object.freeze(['all', 'real', 'simulated'])

/** Locale key for each `RECORD_SOURCES` value. */
export const RECORD_SOURCE_KEYS = Object.freeze({
  all: 'records.filter.allSources',
  real: 'records.filter.realOnly',
  simulated: 'records.filter.simulatedOnly',
})

/** `detail.reason` values that have a dedicated locale key. */
export const SKIP_REASONS = Object.freeze(['filter', 'limit-daily', 'limit-total', 'unavailable'])

/** Default filter state; `range: 'all'` keeps the first render cheap. */
export const DEFAULT_RECORD_FILTERS = Object.freeze({
  taskId: '',
  result: 'all',
  source: 'all',
  range: 'all',
  fromDate: '',
  toDate: '',
})

/** Max characters kept in a one-line summary value. */
export const SUMMARY_TEXT_LIMIT = 80

const DASH = '—'
const ELLIPSIS = '…'

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Shorten one line of text without cutting UTF-16 in the middle of a code
 * point (a surrogate pair at the boundary becomes the ellipsis instead).
 *
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export function truncateText(value, max = SUMMARY_TEXT_LIMIT) {
  if (typeof value !== 'string') return ''
  const limit = typeof max === 'number' && max >= 2 ? Math.trunc(max) : 2
  if (value.length <= limit) return value
  let head = value.slice(0, limit - 1)
  const lastCode = head.charCodeAt(head.length - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) head = head.slice(0, -1)
  return `${head}${ELLIPSIS}`
}

/* ------------------------------------------------------------------ scope */

/**
 * @param {unknown} scope
 * @returns {{ kind: 'session', sessionId: string } | { kind: 'global', sessionId: null } | { kind: 'invalid' }}
 */
function readScope(scope) {
  const source = isPlainObject(scope) ? scope : {}
  const kind = source.kind ?? source.scope
  if (kind === 'session') {
    return isNonEmptyString(source.sessionId)
      ? { kind: 'session', sessionId: source.sessionId }
      : { kind: 'invalid' }
  }
  return { kind: 'global', sessionId: null }
}

/* ----------------------------------------------------------- query build */

/**
 * Parse a local `YYYY-MM-DD` date input into an epoch millisecond boundary.
 *
 * @param {unknown} value
 * @param {boolean} endOfDay - 23:59:59.999 instead of 00:00:00.000.
 * @returns {{ empty: true } | { value: number } | { error: 'history.invalidDate' }}
 */
function parseDateBoundary(value, endOfDay) {
  if (!isNonEmptyString(value)) return { empty: true }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (match === null) return { error: 'history.invalidDate' }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0)
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return { error: 'history.invalidDate' }
  }
  return { value: date.getTime() }
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function readNow(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : Date.now()
}

/**
 * Build the `history` request for the current filters and page offset.
 *
 * Empty filter values are omitted (the Host owns defaults) and global scope
 * never sends `sessionId`. Custom dates are local-day boundaries; `from > to`
 * and malformed dates return a locale key instead of calling the Host.
 *
 * @param {{
 *   taskId?: string,
 *   result?: string,
 *   source?: 'all' | 'real' | 'simulated',
 *   range?: string,
 *   fromDate?: string,
 *   toDate?: string,
 * }} filters
 * @param {{ kind?: 'session' | 'global', scope?: 'session' | 'global', sessionId?: string | null }} scope
 * @param {number} [offset]
 * @param {number} [now]
 * @returns {{ ok: true, request: Record<string, unknown> } | { ok: false, error: string }}
 */
export function buildHistoryQuery(filters, scope, offset = 0, now = Date.now()) {
  const normalizedScope = readScope(scope)
  if (normalizedScope.kind === 'invalid') {
    return { ok: false, error: 'history.scopeMissing' }
  }

  const source = isPlainObject(filters) ? filters : {}
  const range = typeof source.range === 'string' ? source.range : 'all'
  const reference = readNow(now)

  /** @type {Record<string, unknown>} */
  const request = { scope: normalizedScope.kind }
  if (normalizedScope.kind === 'session') request.sessionId = normalizedScope.sessionId

  if (isNonEmptyString(source.taskId)) request.taskId = source.taskId.trim()
  if (typeof source.result === 'string' && RUN_RESULTS.includes(source.result)) {
    request.result = source.result
  }
  if (source.source === 'simulated') request.simulated = true
  else if (source.source === 'real') request.simulated = false

  if (range === 'today' || range === 'last7Days') {
    const today = new Date(reference)
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const days = range === 'today' ? 0 : 6
    const from = new Date(start.getFullYear(), start.getMonth(), start.getDate() - days)
    request.from = from.getTime()
    request.to = reference
  } else if (range === 'custom') {
    const from = parseDateBoundary(source.fromDate, false)
    if ('error' in from) return { ok: false, error: from.error }
    const to = parseDateBoundary(source.toDate, true)
    if ('error' in to) return { ok: false, error: to.error }
    if ('value' in from && 'value' in to && from.value > to.value) {
      return { ok: false, error: 'history.invalidRange' }
    }
    if ('value' in from) request.from = from.value
    if ('value' in to) request.to = to.value
  }

  request.limit = HISTORY_PAGE_SIZE
  request.offset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
  return { ok: true, request }
}

/* ---------------------------------------------------------------- source */

/**
 * Whether a record came from a simulated run.
 *
 * New records carry the envelope field `simulated: true`. B06 already lifts
 * the 0.2.0-only `detail.simulated` marker to the envelope on read, but the
 * client keeps this fallback for preview fixtures / stale cached pages.
 *
 * @param {any} record
 * @returns {boolean}
 */
export function recordIsSimulated(record) {
  const source = isPlainObject(record) ? record : {}
  if (source.simulated === true) return true
  const detail = isPlainObject(source.detail) ? source.detail : {}
  return detail.simulated === true
}

/* --------------------------------------------------------------- summary */

/**
 * @param {unknown[]} values
 * @returns {{ count: number, names: string }}
 */
function listParams(values) {
  const names = values.map((value) => String(value))
  return { count: names.length, names: truncateText(names.join(', ')) }
}

/**
 * One-line summary for a record row: `{ key, params }` for `t(key, params)`.
 *
 * Result mapping (design §3):
 * - executed → events, then changes, then prompts;
 * - skipped  → localized reason;
 * - delayed  → compact duration;
 * - error    → code + truncated message.
 *
 * @param {any} record
 * @returns {{ key: string, params: Record<string, any> }}
 */
export function recordSummary(record) {
  const source = isPlainObject(record) ? record : {}
  const detail = isPlainObject(source.detail) ? source.detail : {}
  const result = typeof source.result === 'string' ? source.result : ''

  if (result === 'executed') {
    const events = Array.isArray(detail.events)
      ? detail.events.filter((value) => isNonEmptyString(value))
      : []
    if (events.length > 0) {
      return { key: 'records.summary.events', params: listParams(events) }
    }
    const changes = Array.isArray(detail.changes)
      ? detail.changes.filter((value) => isNonEmptyString(value))
      : []
    if (changes.length > 0) {
      return { key: 'records.summary.changes', params: listParams(changes) }
    }
    const prompts = finiteNumber(detail.prompts)
    if (prompts !== null) {
      const previews = Array.isArray(detail.promptPreviews)
        ? detail.promptPreviews.filter((value) => isNonEmptyString(value))
        : []
      if (previews.length > 0) {
        return {
          key: 'records.summary.promptsPreview',
          params: { count: prompts, preview: truncateText(previews[0]) },
        }
      }
      return { key: 'records.summary.prompts', params: { count: prompts } }
    }
    return { key: 'records.summary.executed', params: {} }
  }

  if (result === 'skipped') {
    const reason = isNonEmptyString(detail.reason) ? detail.reason.trim() : ''
    if (reason === '') return { key: 'records.summary.skipped', params: {} }
    if (SKIP_REASONS.includes(reason)) {
      return { key: `records.reason.${reason}`, params: {} }
    }
    return {
      key: 'records.summary.skippedReason',
      params: { reason: truncateText(reason) },
    }
  }

  if (result === 'delayed') {
    const delayMs = finiteNumber(detail.delayMs)
    if (delayMs === null) return { key: 'records.summary.delayedMissing', params: {} }
    return {
      key: 'records.summary.delayed',
      params: { duration: formatDuration(delayMs) },
    }
  }

  if (result === 'error') {
    const error = isPlainObject(detail.error) ? detail.error : {}
    const code = isNonEmptyString(error.code) ? error.code.trim() : ''
    const message = isNonEmptyString(error.message) ? error.message.trim() : ''
    if (code !== '' && message !== '') {
      return {
        key: 'records.summary.error',
        params: { code, message: truncateText(message) },
      }
    }
    if (code !== '') return { key: 'records.summary.errorCode', params: { code } }
    return { key: 'records.summary.errorUnknown', params: {} }
  }

  return {
    key: 'records.summary.unknown',
    params: { result: result === '' ? DASH : result },
  }
}

/**
 * Locale key and chip tone for one contract result value.
 *
 * @param {unknown} result
 * @returns {{ labelKey: string, tone: 'success' | 'muted' | 'accent' | 'danger' }}
 */
export function resultMeta(result) {
  if (result === 'executed') return { labelKey: 'result.executed', tone: 'success' }
  if (result === 'skipped') return { labelKey: 'result.skipped', tone: 'muted' }
  if (result === 'delayed') return { labelKey: 'result.delayed', tone: 'accent' }
  if (result === 'error') return { labelKey: 'result.error', tone: 'danger' }
  return { labelKey: 'result.unknown', tone: 'muted' }
}

/* ----------------------------------------------------------- detail rows */

/**
 * Basic detail fields shown above the grouped sections.
 *
 * @param {any} record
 * @returns {Array<{ key: string, labelKey: string, value: any, kind: 'count' | 'reason' | 'duration' | 'text' | 'source' }>}
 */
export function basicRows(record) {
  const source = isPlainObject(record) ? record : {}
  const detail = isPlainObject(source.detail) ? source.detail : {}
  /** @type {Array<{ key: string, labelKey: string, value: any, kind: 'count' | 'reason' | 'duration' | 'text' | 'source' }>} */
  const rows = []

  rows.push({
    key: 'recordSource',
    labelKey: 'records.detail.recordSource',
    value: recordIsSimulated(source) ? 'simulated' : 'real',
    kind: 'source',
  })
  if (isNonEmptyString(detail.taskName)) {
    rows.push({
      key: 'taskName',
      labelKey: 'records.detail.taskName',
      value: detail.taskName.trim(),
      kind: 'text',
    })
  }
  const round = finiteNumber(detail.round)
  if (round !== null) {
    rows.push({ key: 'round', labelKey: 'records.detail.round', value: round, kind: 'count' })
  }
  if (isNonEmptyString(detail.reason)) {
    rows.push({
      key: 'reason',
      labelKey: 'records.detail.reason',
      value: detail.reason.trim(),
      kind: 'reason',
    })
  }
  const delayMs = finiteNumber(detail.delayMs)
  if (delayMs !== null) {
    rows.push({
      key: 'delayMs',
      labelKey: 'records.detail.delayMs',
      value: delayMs,
      kind: 'duration',
    })
  }
  const simulationId = isNonEmptyString(detail.simulationId) ? detail.simulationId.trim() : ''
  if (simulationId !== '') {
    rows.push({
      key: 'simulationId',
      labelKey: 'records.detail.simulationId',
      value: simulationId,
      kind: 'text',
    })
  }
  const simulationAt = finiteNumber(detail.simulationAt)
  if (simulationAt !== null) {
    rows.push({
      key: 'simulationAt',
      labelKey: 'records.detail.simulationAt',
      value: simulationAt,
      kind: 'time',
    })
  }
  return rows
}

/**
 * Group the `detail` object into renderable rows, dropping empty fields.
 *
 * Groups appear in a fixed order: trigger, events, changes, prompts, error.
 *
 * @param {any} record
 * @returns {Array<{ key: string, labelKey: string, rows: Array<{ key: string, labelKey: string, value: any, kind: 'text' | 'time' | 'boolean' | 'list' | 'count' }> }>}
 */
export function detailRows(record) {
  const source = isPlainObject(record) ? record : {}
  const detail = isPlainObject(source.detail) ? source.detail : {}
  /** @type {Array<{ key: string, labelKey: string, rows: Array<{ key: string, labelKey: string, value: any, kind: 'text' | 'time' | 'boolean' | 'list' | 'count' }> }>} */
  const groups = []

  const trigger = isPlainObject(detail.trigger) ? detail.trigger : null
  if (trigger !== null) {
    const rows = []
    if (isNonEmptyString(detail.triggerType)) {
      rows.push({
        key: 'triggerType',
        labelKey: 'records.detail.triggerType',
        value: detail.triggerType.trim(),
        kind: 'text',
      })
    }
    if (isNonEmptyString(trigger.kind)) {
      rows.push({ key: 'kind', labelKey: 'records.detail.source', value: trigger.kind, kind: 'text' })
    }
    if (isNonEmptyString(trigger.taskId)) {
      rows.push({ key: 'taskId', labelKey: 'records.detail.taskId', value: trigger.taskId, kind: 'text' })
    }
    if (isNonEmptyString(trigger.eventName)) {
      rows.push({
        key: 'eventName',
        labelKey: 'records.detail.eventName',
        value: trigger.eventName,
        kind: 'text',
      })
    }
    const triggerTime = finiteNumber(trigger.triggerUtcTime)
    if (triggerTime !== null) {
      rows.push({
        key: 'triggerUtcTime',
        labelKey: 'records.detail.triggerUtcTime',
        value: triggerTime,
        kind: 'time',
      })
    }
    if (typeof trigger.isDelayWake === 'boolean') {
      rows.push({
        key: 'isDelayWake',
        labelKey: 'records.detail.isDelayWake',
        value: trigger.isDelayWake,
        kind: 'boolean',
      })
    }
    if (rows.length > 0) {
      groups.push({ key: 'trigger', labelKey: 'records.detail.trigger', rows })
    }
  }

  /** @param {'events' | 'changes'} key @param {string} labelKey */
  function pushList(key, labelKey) {
    const raw = detail[key]
    if (!Array.isArray(raw)) return
    const values = raw.filter((value) => isNonEmptyString(value))
    if (values.length === 0) return
    groups.push({
      key,
      labelKey,
      rows: [{ key, labelKey, value: values, kind: 'list' }],
    })
  }
  pushList('events', 'records.detail.events')
  pushList('changes', 'records.detail.changes')

  const prompts = finiteNumber(detail.prompts)
  if (prompts !== null) {
    const rows = [{ key: 'prompts', labelKey: 'records.detail.prompts', value: prompts, kind: 'count' }]
    const previews = Array.isArray(detail.promptPreviews)
      ? detail.promptPreviews.filter((value) => isNonEmptyString(value))
      : []
    if (previews.length > 0) {
      rows.push({
        key: 'promptPreviews',
        labelKey: 'records.detail.promptPreviews',
        value: previews,
        kind: 'list',
      })
    }
    groups.push({ key: 'prompts', labelKey: 'records.detail.prompts', rows })
  }

  const error = isPlainObject(detail.error) ? detail.error : null
  if (error !== null) {
    const rows = []
    if (isNonEmptyString(error.code)) {
      rows.push({
        key: 'code',
        labelKey: 'records.detail.errorCode',
        value: error.code,
        kind: 'text',
      })
    }
    if (isNonEmptyString(error.message)) {
      rows.push({
        key: 'message',
        labelKey: 'records.detail.errorMessage',
        value: error.message,
        kind: 'text',
      })
    }
    if (rows.length > 0) {
      groups.push({ key: 'error', labelKey: 'records.detail.error', rows })
    }
  }

  return groups
}

/* ------------------------------------------------------------ task target */

/**
 * Resolve the P4 detail-tab target for a record's task.
 *
 * A record only carries `taskId`; the catalog (when loaded) supplies the
 * owning session. A deleted task falls back to the tab's current scope so the
 * detail tab can show its own not-found state.
 *
 * @param {any} record
 * @param {{ taskId?: string, sessionId?: string | null } | null | undefined} task
 * @param {{ kind?: 'session' | 'global', scope?: 'session' | 'global', sessionId?: string | null }} scope
 * @returns {{ scope: 'session' | 'global', sessionId: string | null, taskId: string }}
 */
export function recordTaskTarget(record, task, scope) {
  const taskId = isPlainObject(record) && isNonEmptyString(record.taskId)
    ? record.taskId
    : (isPlainObject(task) && isNonEmptyString(task.taskId) ? task.taskId : '')
  if (isPlainObject(task)) {
    if (isNonEmptyString(task.sessionId)) {
      return { scope: 'session', sessionId: task.sessionId, taskId }
    }
    return { scope: 'global', sessionId: null, taskId }
  }
  const normalized = readScope(scope)
  if (normalized.kind === 'session') {
    return { scope: 'session', sessionId: normalized.sessionId, taskId }
  }
  return { scope: 'global', sessionId: null, taskId }
}

/* ------------------------------------------------------------- detail JSON */

/**
 * @param {any} value
 * @returns {any}
 */
function sortValue(value) {
  if (Array.isArray(value)) return value.map((item) => sortValue(item))
  if (isPlainObject(value)) {
    /** @type {Record<string, any>} */
    const sorted = {}
    for (const key of Object.keys(value).sort()) sorted[key] = sortValue(value[key])
    return sorted
  }
  return value
}

/**
 * Stable (recursively key-sorted) JSON for the raw `detail` viewer.
 *
 * @param {any} detail
 * @returns {string}
 */
export function formatDetailJson(detail) {
  if (!isPlainObject(detail)) return '{}'
  try {
    return JSON.stringify(sortValue(detail), null, 2)
  } catch {
    return '{}'
  }
}

/* ------------------------------------------------------------- pagination */

/**
 * A pagination generation fixes the clock at creation time.
 *
 * Offset pagination is only sound while every page of one scroll session
 * queries the same time window. `today`/`last7Days` derive `from`/`to` from
 * "now", so rebuilding the query per page would silently move the window and
 * make the Host's offset skip or repeat rows. One generation therefore owns
 * one frozen base request; every page is `nextPage(generation, offset)`.
 *
 * `request` is frozen and always has `offset: 0`; `nextPage` is the only way
 * to derive another page, and it never reads the clock.
 *
 * @param {any} filters
 * @param {any} scope
 * @param {number} [now]
 * @returns {Readonly<{ ok: true, error: null, now: number, request: Readonly<Record<string, any>> }>
 *   | Readonly<{ ok: false, error: string, now: number, request: null }>}
 */
export function createHistoryGeneration(filters, scope, now = Date.now()) {
  const captured = readNow(now)
  const built = buildHistoryQuery(filters, scope, 0, captured)
  if (!built.ok) {
    return Object.freeze({ ok: false, error: built.error, now: captured, request: null })
  }
  return Object.freeze({
    ok: true,
    error: null,
    now: captured,
    request: Object.freeze({ ...built.request }),
  })
}

/**
 * Derive one page request from an existing generation.
 *
 * Deliberately does not call `buildHistoryQuery`: the generation's `from`/`to`
 * (and scope/filters/limit) must stay byte-identical across pages. `offset` is
 * the caller's already-loaded row count, i.e. the offset *sequence* is
 * 0, 50, 100 … within one generation.
 *
 * @param {any} generation
 * @param {number} [offset]
 * @returns {{ ok: true, request: Record<string, unknown> } | { ok: false, error: string }}
 */
export function nextPage(generation, offset = 0) {
  if (!isPlainObject(generation) || generation.ok !== true || !isPlainObject(generation.request)) {
    return {
      ok: false,
      error: isNonEmptyString(generation?.error) ? generation.error : 'history.scopeMissing',
    }
  }
  const safeOffset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
  return { ok: true, request: { ...generation.request, offset: safeOffset } }
}

/**
 * Guard an async page response before it mutates pagination state.
 *
 * Both checks matter: a response from an older generation must be dropped
 * (filter/scope/revision/retry changed meanwhile), and a page must start
 * exactly where the loaded rows end (otherwise a replacement first page raced
 * a "load more" and appending would duplicate/skip rows).
 *
 * @param {any} source - generation that produced the response.
 * @param {any} active - generation currently accepting responses.
 * @param {number} offset - offset the response was requested at.
 * @param {number} loaded - rows already loaded in the active generation.
 * @returns {boolean}
 */
export function canApplyHistoryPage(source, active, offset, loaded) {
  if (!isPlainObject(source) || !isPlainObject(active) || source !== active) return false
  if (!Number.isSafeInteger(offset) || offset < 0) return false
  if (!Number.isSafeInteger(loaded) || loaded < 0) return false
  return offset === loaded
}

/** Initial pagination state: no records and no "load more" affordance yet. */
export function createHistoryState() {
  return { records: [], offset: 0, hasMore: false }
}

/**
 * Pure pagination reducer.
 *
 * - `replace`: first page (initial load, filter change or revision refresh);
 * - `append`: "load more" result, ignored once the Host reported `hasMore:false`;
 * - `reset`: back to the empty initial state.
 *
 * @param {{ records: any[], offset: number, hasMore: boolean } | null | undefined} state
 * @param {{ type: 'replace' | 'append' | 'reset', page?: { records?: any[], hasMore?: boolean } }} action
 * @returns {{ records: any[], offset: number, hasMore: boolean }}
 */
export function reduceHistory(state, action) {
  const original = isPlainObject(state) ? state : null
  const previous = isPlainObject(state)
    ? {
        records: Array.isArray(state.records) ? state.records : [],
        offset: Number.isSafeInteger(state.offset) && state.offset >= 0 ? state.offset : 0,
        hasMore: state.hasMore === true,
      }
    : createHistoryState()
  const type = action?.type

  if (type === 'reset') return createHistoryState()
  if (type === 'replace') {
    const records = Array.isArray(action.page?.records) ? action.page.records : []
    return {
      records,
      offset: records.length,
      hasMore: action.page?.hasMore === true,
    }
  }
  if (type === 'append') {
    if (previous.hasMore !== true) return original ?? previous
    const incoming = Array.isArray(action.page?.records) ? action.page.records : []
    const records = incoming.length === 0 ? previous.records : [...previous.records, ...incoming]
    return {
      records,
      offset: previous.offset + incoming.length,
      hasMore: action.page?.hasMore === true,
    }
  }
  return original ?? previous
}

/**
 * Whether the current filters differ from the defaults (drives the empty copy).
 *
 * @param {any} filters
 * @returns {boolean}
 */
export function hasActiveFilters(filters) {
  const source = isPlainObject(filters) ? filters : {}
  if (isNonEmptyString(source.taskId)) return true
  if (typeof source.result === 'string' && source.result !== '' && source.result !== 'all') return true
  if (typeof source.source === 'string' && source.source !== '' && source.source !== 'all') return true
  if (typeof source.range === 'string' && source.range !== 'all' && source.range !== '') return true
  return false
}

/* ------------------------------------------------------------ i18n keys */

/**
 * Every locale key the records tab can ask for at runtime.
 *
 * Most of them are selected dynamically (`result.${result}`,
 * `records.reason.${reason}`, the time-range map), so the i18n test cannot find
 * them by scanning literal `t('key')` calls. Keeping the list next to the
 * model that generates the keys means a new result/reason/summary/key cannot
 * ship without adding its translations; `test/client/i18n.test.mjs` asserts
 * every entry exists in both zh and en.
 *
 * @type {ReadonlyArray<string>}
 */
export const RECORD_I18N_KEYS = Object.freeze([...new Set([
  // Toolbar, table, detail dialog and placeholder copy rendered by RecordsTab.
  'records.filter.task',
  'records.filter.allTasks',
  'records.filter.result',
  'records.filter.source',
  'records.filter.time',
  'records.filter.fromDate',
  'records.filter.toDate',
  'records.filter.clear',
  'records.col.time',
  'records.col.task',
  'records.col.result',
  'records.col.summary',
  'records.detailTitle',
  'records.copyJson',
  'records.copied',
  'records.copyFailed',
  'records.openTask',
  'records.unavailableTitle',
  'records.unavailableDescription',
  // Record-source filter labels (`RECORD_SOURCE_KEYS`) and row badge.
  ...Object.values(RECORD_SOURCE_KEYS),
  'records.badge.simulated',
  'records.detail.recordSource',
  'records.source.real',
  'records.source.simulated',
  'records.detail.simulationId',
  'records.detail.simulationAt',
  // Time-range labels (`TIME_RANGE_KEYS`).
  ...Object.values(TIME_RANGE_KEYS),
  // Result chip labels (`resultMeta`) plus the "all" option.
  'result.all',
  ...RUN_RESULTS.map((result) => `result.${result}`),
  'result.unknown',
  // One-line row summaries (`recordSummary`).
  'records.summary.events',
  'records.summary.changes',
  'records.summary.prompts',
  'records.summary.promptsPreview',
  'records.summary.executed',
  'records.summary.skipped',
  'records.summary.skippedReason',
  'records.summary.delayed',
  'records.summary.delayedMissing',
  'records.summary.error',
  'records.summary.errorCode',
  'records.summary.errorUnknown',
  'records.summary.unknown',
  // Skip reasons (`recordSummary` + `basicRows` reason rows).
  ...SKIP_REASONS.map((reason) => `records.reason.${reason}`),
  // Grouped detail rows (`basicRows`/`detailRows`).
  'records.detail.round',
  'records.detail.reason',
  'records.detail.delayMs',
  'records.detail.trigger',
  'records.detail.triggerType',
  'records.detail.source',
  'records.detail.taskName',
  'records.detail.kind',
  'records.detail.taskId',
  'records.detail.eventName',
  'records.detail.triggerUtcTime',
  'records.detail.isDelayWake',
  'records.detail.events',
  'records.detail.changes',
  'records.detail.prompts',
  'records.detail.promptPreviews',
  'records.detail.error',
  'records.detail.errorCode',
  'records.detail.errorMessage',
  'records.detail.json',
  // Loading/empty/error/refresh copy and query-validation keys.
  'history.loading',
  'history.loadMore',
  'history.loadingMore',
  'history.loaded',
  'history.hasMore',
  'history.newRecords',
  'history.taskMissing',
  'history.taskDeleted',
  'history.invalidRange',
  'history.invalidDate',
  'history.scopeMissing',
  'history.emptyTitle',
  'history.emptyDescription',
  'history.emptyFilteredTitle',
  'history.emptyFilteredDescription',
  // Boolean values in detail rows.
  'common.yes',
  'common.no',
])])
