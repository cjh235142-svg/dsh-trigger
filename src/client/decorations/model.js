/**
 * P7 decoration model — pure projection helpers shared by the session chip,
 * the sidebar row mark/hover card and the Chat trigger-delivery chip.
 *
 * Everything here is React-free so the aggregation, ordering and source
 * parsing rules can be unit tested without a DOM or the Host packages.
 *
 * Design: `docs/frontend/P7-入口装饰与设置页详细设计.md` §1.1/§1.3.
 */

import { formatDateTime, formatRelative, taskLabel } from '../shared/format.js'

/** Conversation Definition kind owned by this plugin (turn location data key). */
export const TRIGGER_DELIVERY_KIND = 'trigger-delivery'

/**
 * Helper Definition kind that captures every trigger-delivered message before
 * the owning Turn ends. `user/message` payloads carry no Turn number, so the
 * Turn is taken from the Match location; the delivery Definition then reads
 * this capture through `reader.previous()` at `turn/end`.
 */
export const TRIGGER_SOURCE_KIND = 'dsh-trigger-source'

/** Maximum task rows rendered by the sidebar hover card. */
export const HOVER_TASK_LIMIT = 3

/** Locale keys selected with computed keys at runtime (i18n test source of truth). */
export const DECORATION_I18N_KEYS = Object.freeze([
  'decorations.chip',
  'decorations.chipIdle',
  'decorations.chipIdleTitle',
  'decorations.chipNoNext',
  'decorations.chipTitle',
  'decorations.markTitle',
  'decorations.hoverTitle',
  'decorations.hoverLoading',
  'decorations.hoverEmpty',
  'decorations.hoverError',
  'decorations.hoverRetry',
  'decorations.hoverMore',
  'decorations.hoverNext',
])

/** Chat trigger-delivery keys (same dynamic-key contract as the decorations). */
export const CHAT_TRIGGER_I18N_KEYS = Object.freeze([
  'chat.trigger.chip',
  'chat.trigger.chipNoTime',
  'chat.trigger.title',
  'chat.trigger.unknownTask',
  'chat.trigger.delayWake',
])

const DASH = '—'

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function safeTime(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function safeCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0
}

/**
 * Normalize one `{ sessionId, total, active, nextAt }` row.
 *
 * @param {unknown} item
 * @returns {{ sessionId: string, total: number, active: number, nextAt: number | null } | null}
 */
function normalizeSessionRow(item) {
  if (item === null || typeof item !== 'object') return null
  const sessionId = /** @type {{ sessionId?: unknown }} */ (item).sessionId
  if (typeof sessionId !== 'string' || sessionId === '') return null
  return {
    sessionId,
    total: safeCount(/** @type {{ total?: unknown }} */ (item).total),
    active: safeCount(/** @type {{ active?: unknown }} */ (item).active),
    nextAt: safeTime(/** @type {{ nextAt?: unknown }} */ (item).nextAt),
  }
}

/**
 * @param {unknown} value
 * @returns {{ total: number, active: number, nextAt: number | null }}
 */
function normalizeTotals(value) {
  if (value === null || typeof value !== 'object') {
    return { total: 0, active: 0, nextAt: null }
  }
  return {
    total: safeCount(/** @type {{ total?: unknown }} */ (value).total),
    active: safeCount(/** @type {{ active?: unknown }} */ (value).active),
    nextAt: safeTime(/** @type {{ nextAt?: unknown }} */ (value).nextAt),
  }
}

/**
 * Shape the `catalogSessions()` payload into the store's `sessions` snapshot.
 *
 * Malformed rows are dropped instead of breaking the whole snapshot; the
 * session id is the only required field.
 *
 * @param {unknown} result
 * @returns {{ bySessionId: Record<string, { sessionId: string, total: number, active: number, nextAt: number | null }>, global: { total: number, active: number, nextAt: number | null } }}
 */
export function normalizeSessionCatalog(result) {
  /** @type {Record<string, any>} */
  const bySessionId = {}
  if (result !== null && typeof result === 'object') {
    const items = /** @type {{ items?: unknown }} */ (result).items
    if (Array.isArray(items)) {
      for (const raw of items) {
        const row = normalizeSessionRow(raw)
        if (row === null) continue
        bySessionId[row.sessionId] = row
      }
    }
  }
  return {
    bySessionId,
    global: normalizeTotals(
      result !== null && typeof result === 'object'
        ? /** @type {{ global?: unknown }} */ (result).global
        : null,
    ),
  }
}

/**
 * Read one session's aggregate row from a normalized snapshot.
 *
 * @param {{ bySessionId?: Record<string, any> } | null | undefined} sessions
 * @param {string | null | undefined} sessionId
 * @returns {{ sessionId: string, total: number, active: number, nextAt: number | null } | null}
 */
export function sessionEntry(sessions, sessionId) {
  if (sessions === null || sessions === undefined) return null
  if (typeof sessionId !== 'string' || sessionId === '') return null
  const rows = sessions.bySessionId
  if (rows === null || typeof rows !== 'object') return null
  if (!Object.prototype.hasOwnProperty.call(rows, sessionId)) return null
  const row = rows[sessionId]
  return row === null || typeof row !== 'object' ? null : row
}

/**
 * `hasActive` (active > 0) drives the row dot and hover card; `hasTasks`
 * (total > 0) still lets the header chip show paused-only sessions. Keep that
 * split: switching the decorations to `hasTasks` would change the active-only
 * decision documented in P7 §1.1.
 *
 * @param {{ total?: unknown, active?: unknown, nextAt?: unknown } | null | undefined} entry
 * @returns {{ total: number, active: number, nextAt: number | null, hasTasks: boolean, hasActive: boolean }}
 */
export function sessionSummary(entry) {
  const total = safeCount(entry?.total)
  const active = safeCount(entry?.active)
  return {
    total,
    active,
    nextAt: safeTime(entry?.nextAt),
    hasTasks: total > 0,
    hasActive: active > 0,
  }
}

/**
 * Chip copy for the current session header; `null` when there is no task.
 *
 * @param {{ total?: unknown, active?: unknown, nextAt?: unknown } | null | undefined} entry
 * @param {number} now
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {{ count: number, label: string, title: string, summary: ReturnType<typeof sessionSummary> } | null}
 */
export function sessionChipText(entry, now, t) {
  if (entry === null || typeof entry !== 'object') return null
  const summary = sessionSummary(entry)
  if (!summary.hasTasks) {
    // Always render the session entry (v1.2): a session with no tasks still
    // needs a discoverable way into its scoped manager page.
    return {
      count: 0,
      idle: true,
      label: t('decorations.chipIdle'),
      title: t('decorations.chipIdleTitle'),
      summary,
    }
  }
  const count = summary.hasActive ? summary.active : summary.total
  const label = summary.nextAt === null
    ? t('decorations.chipNoNext', { count })
    : t('decorations.chip', { count, next: formatRelative(summary.nextAt, now, t) })
  return {
    count,
    idle: false,
    label,
    title: t('decorations.chipTitle', { total: summary.total, active: summary.active }),
    summary,
  }
}

/**
 * Resolve the header-chip view for one session, even when the catalog snapshot
 * does not contain the row yet (a session created after the last store refresh).
 *
 * v1.2 keeps the session entry permanently discoverable, so a missing catalog
 * row must render the idle chip instead of nothing; a missing session id still
 * renders nothing.
 *
 * @param {{ bySessionId?: Record<string, any> } | null | undefined} sessions
 * @param {string | null | undefined} sessionId
 * @param {number} now
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {ReturnType<typeof sessionChipText>}
 */
export function sessionChipView(sessions, sessionId, now, t) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  const entry = sessionEntry(sessions, sessionId)
  if (entry !== null) return sessionChipText(entry, now, t)
  return sessionChipText({ total: 0, active: 0, nextAt: null }, now, t)
}

/**
 * Task list for the hover card: de-duplicated by task id, real next runs first
 * (ascending), unscheduled tasks last, capped by `limit`.
 *
 * @param {unknown} tasks
 * @param {number} [limit]
 * @returns {Array<{ taskId: string, sessionId: string | null, name: string | null, label: string, triggerType: string, nextAt: number | null, nextApproximate: boolean }>}
 */
export function hoverItems(tasks, limit = HOVER_TASK_LIMIT) {
  if (!Array.isArray(tasks)) return []
  const seen = new Set()
  const rows = []
  for (let index = 0; index < tasks.length; index += 1) {
    const task = tasks[index]
    if (task === null || typeof task !== 'object') continue
    const taskId = /** @type {{ taskId?: unknown }} */ (task).taskId
    if (typeof taskId !== 'string' || taskId === '' || seen.has(taskId)) continue
    seen.add(taskId)
    rows.push({
      taskId,
      sessionId: typeof task.sessionId === 'string' && task.sessionId !== '' ? task.sessionId : null,
      name: typeof task.name === 'string' && task.name !== '' ? task.name : null,
      label: taskLabel(task),
      triggerType: typeof task.triggerType === 'string' ? task.triggerType : '',
      nextAt: safeTime(task.nextAt),
      nextApproximate: task.nextApproximate === true,
      index,
    })
  }
  rows.sort((left, right) => {
    if (left.nextAt === null && right.nextAt !== null) return 1
    if (left.nextAt !== null && right.nextAt === null) return -1
    if (left.nextAt !== null && right.nextAt !== null && left.nextAt !== right.nextAt) {
      return left.nextAt - right.nextAt
    }
    return left.index - right.index
  })
  const bounded = Number.isSafeInteger(limit) && limit > 0 ? limit : HOVER_TASK_LIMIT
  return rows.slice(0, bounded).map(({ index: _index, ...row }) => row)
}

/**
 * Detail-tab target for one hover row.
 *
 * @param {{ taskId: string, sessionId?: string | null }} task
 * @param {string | null | undefined} sessionId
 * @returns {{ scope: 'session' | 'global', sessionId: string | null, taskId: string }}
 */
export function taskTarget(task, sessionId) {
  const taskSessionId = typeof task?.sessionId === 'string' && task.sessionId !== ''
    ? task.sessionId
    : null
  if (taskSessionId !== null) {
    return { scope: 'session', sessionId: taskSessionId, taskId: task.taskId }
  }
  if (typeof sessionId === 'string' && sessionId !== '') {
    return { scope: 'session', sessionId, taskId: task.taskId }
  }
  return { scope: 'global', sessionId: null, taskId: task.taskId }
}

/**
 * @param {unknown} source
 * @returns {boolean}
 */
export function isTriggerSource(source) {
  return source !== null
    && typeof source === 'object'
    && /** @type {{ kind?: unknown }} */ (source).kind === 'trigger'
}

/**
 * @param {unknown} source
 * @returns {number | null}
 */
function firedAtOf(source) {
  return source !== null && typeof source === 'object'
    ? safeTime(/** @type {{ firedAt?: unknown }} */ (source).firedAt)
    : null
}

/**
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {string} type
 * @returns {string}
 */
export function triggerTypeLabel(t, type) {
  if (typeof type !== 'string' || type === '') return DASH
  const key = `triggerType.${type}`
  const label = t(key)
  return typeof label === 'string' && label !== key ? label : type
}

/**
 * Format one trigger message's `source` for the Chat chip.
 *
 * @param {unknown} source - persisted `user/message` source metadata.
 * @param {number} now - reference clock for the relative label.
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {'zh' | 'en'} [locale] - absolute-time locale for the title.
 * @returns {{ taskId: string, name: string, triggerType: string, triggerTypeLabel: string, firedAt: number | null, timeLabel: string, isDelayWake: boolean, delayWake: string, label: string, title: string } | null}
 */
export function triggerSourceLabel(source, now, t, locale = 'zh') {
  // Tolerate the documented `(source, t)` shorthand as well as the explicit
  // `(source, now, t, locale)` form used by the chip.
  if (typeof now === 'function') {
    locale = typeof t === 'string' ? t : locale
    t = now
    now = Date.now()
  }
  if (!isTriggerSource(source)) return null
  const raw = /** @type {{ taskId?: unknown, taskName?: unknown, triggerType?: unknown, isDelayWake?: unknown }} */ (source)
  const taskId = typeof raw.taskId === 'string' ? raw.taskId : ''
  const name = typeof raw.taskName === 'string' && raw.taskName.trim() !== ''
    ? raw.taskName.trim()
    : taskId !== ''
      ? taskId.slice(0, 8)
      : t('chat.trigger.unknownTask')
  const triggerType = typeof raw.triggerType === 'string' ? raw.triggerType : ''
  const firedAt = firedAtOf(source)
  const timeLabel = firedAt === null ? '' : formatRelative(firedAt, now, t)
  const isDelayWake = raw.isDelayWake === true
  const delayWake = isDelayWake ? t('chat.trigger.delayWake') : ''
  const typeLabel = triggerTypeLabel(t, triggerType)
  const absolute = firedAt === null ? t('common.none') : `${timeLabel} (${formatDateTime(firedAt, locale)})`
  const label = timeLabel === ''
    ? t('chat.trigger.chipNoTime', { name })
    : t('chat.trigger.chip', { name, time: timeLabel })
  const title = t('chat.trigger.title', {
    name,
    taskId: taskId === '' ? DASH : taskId,
    type: typeLabel,
    time: absolute,
    delay: delayWake,
  })
  return {
    taskId,
    name,
    triggerType,
    triggerTypeLabel: typeLabel,
    firedAt,
    timeLabel,
    isDelayWake,
    delayWake,
    label,
    title,
  }
}

/**
 * Group trigger-delivered messages by Turn, keeping the earliest firedAt.
 *
 * @param {Array<{ turn?: unknown, source?: unknown, time?: unknown }>} messages
 * @returns {Array<{ turn: number, source: Record<string, any>, firedAt: number | null, count: number }>}
 */
export function mergeTurnSources(messages) {
  if (!Array.isArray(messages)) return []
  /** @type {Map<number, { turn: number, source: Record<string, any>, firedAt: number | null, count: number }>} */
  const byTurn = new Map()
  for (const message of messages) {
    if (message === null || typeof message !== 'object') continue
    const turn = message.turn
    if (!Number.isSafeInteger(turn)) continue
    const source = message.source
    if (!isTriggerSource(source)) continue
    const firedAt = firedAtOf(source) ?? safeTime(message.time)
    const existing = byTurn.get(turn)
    if (existing === undefined) {
      byTurn.set(turn, { turn, source, firedAt, count: 1 })
      continue
    }
    existing.count += 1
    if (firedAt !== null && (existing.firedAt === null || firedAt < existing.firedAt)) {
      existing.firedAt = firedAt
      existing.source = source
    }
  }
  return [...byTurn.values()]
}

/**
 * Extract the Turn number of a Match location.
 *
 * Conversation locations expose the Turn record (`location.turn.turn`) rather
 * than a bare number; session-level or unresolved locations have no Turn.
 *
 * @param {any} location
 * @returns {number | null}
 */
export function locationTurn(location) {
  if (location === null || typeof location !== 'object') return null
  if (location.kind !== 'turn' && location.kind !== 'step') return null
  const turn = location.turn
  if (Number.isSafeInteger(turn)) return turn
  return Number.isSafeInteger(turn?.turn) ? turn.turn : null
}

/**
 * Compare two persisted trigger sources for replay-stable location data.
 *
 * Replaying the same event stream produces equal-but-new source objects; the
 * location data must keep its prior identity in that case so the Turn tail does
 * not re-render (and does not re-publish) unchanged chips.
 *
 * @param {unknown} left
 * @param {unknown} right
 * @returns {boolean}
 */
function sameTriggerSource(left, right) {
  if (left === right) return true
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false
  }
  const a = /** @type {Record<string, unknown>} */ (left)
  const b = /** @type {Record<string, unknown>} */ (right)
  return a.kind === b.kind
    && a.taskId === b.taskId
    && a.taskName === b.taskName
    && a.triggerType === b.triggerType
    && a.firedAt === b.firedAt
    && a.isDelayWake === b.isDelayWake
}

/**
 * Whether two delivery states carry the same visible content.
 *
 * @param {any} left
 * @param {any} right
 * @returns {boolean}
 */
function sameDeliveryState(left, right) {
  if (left === right) return true
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false
  }
  return left.turn === right.turn
    && left.count === right.count
    && left.firedAt === right.firedAt
    && left.messageId === right.messageId
    && left.time === right.time
    && sameTriggerSource(left.source, right.source)
}

/**
 * Record one trigger-delivered `user/message` event for its Turn.
 *
 * @param {any} event
 * @param {any} location - Match location supplied by the conversation engine.
 * @returns {{ turn: number, source: Record<string, any>, time: number | null, messageId: string | null, firedAt: number | null } | null}
 */
export function triggerMessageEntry(event, location) {
  if (event?.type !== 'user/message') return null
  const source = event?.data?.source
  if (!isTriggerSource(source)) return null
  const turn = locationTurn(location)
  if (turn === null) return null
  return {
    turn,
    source,
    time: safeTime(event.time),
    messageId: typeof event.data.id === 'string' || typeof event.data.id === 'number'
      ? String(event.data.id)
      : null,
    firedAt: firedAtOf(source) ?? safeTime(event.time),
  }
}

/**
 * Helper Definition: append each trigger-delivered message to one per-session
 * capture context. It publishes no view node and no location data.
 *
 * The capture is bounded to the Turn of the most recent trigger message: the
 * `turn/end` consumer runs while that Turn is still current, so keeping older
 * Turns would only grow the state (and its per-message copies) with session
 * length. A replayed message (same `messageId` in the same Turn) returns the
 * previous state object instead of appending a duplicate.
 *
 * @returns {Record<string, any>}
 */
export function createTriggerSourceDefinition() {
  return {
    kind: TRIGGER_SOURCE_KIND,
    match: (event) => (event?.type === 'user/message' && isTriggerSource(event?.data?.source)
      ? { id: TRIGGER_SOURCE_KIND, role: 'start' }
      : null),
    start: (_context, match) => {
      const entry = triggerMessageEntry(match.event, match.location)
      return entry === null
        ? { turn: null, entries: [] }
        : { turn: entry.turn, entries: [entry] }
    },
    update: (context, match) => {
      const entry = triggerMessageEntry(match.event, match.location)
      const state = context?.state
      if (entry === null) return state
      const entries = Array.isArray(state?.entries) ? state.entries : []
      if (state?.turn !== entry.turn) {
        // New Turn: drop the previous Turn's entries instead of accumulating.
        return { turn: entry.turn, entries: [entry] }
      }
      if (entry.messageId !== null && entries.some((existing) => (
        existing?.turn === entry.turn && existing?.messageId === entry.messageId
      ))) {
        return state
      }
      return { turn: entry.turn, entries: [...entries, entry] }
    },
    publication: () => 'none',
  }
}

/**
 * Conversation Definition that records trigger-delivered messages against
 * their Turn; the `conversation.chat.turnTail` chip reads it with
 * `turn.data.get('trigger-delivery')`.
 *
 * It starts at `turn/end` (the Turn tail only renders for completed Turns) and
 * reads the captured sources through `reader.previous('trigger-source')`. The
 * definition publishes no view node, so the Host's own trigger notice renderer
 * is untouched.
 *
 * @returns {Record<string, any>}
 */
export function createTriggerDeliveryDefinition() {
  return {
    kind: TRIGGER_DELIVERY_KIND,
    match: (event) => {
      if (event?.type !== 'turn/end') return null
      const turn = event?.data?.turn
      return Number.isSafeInteger(turn) ? { id: String(turn), role: 'start' } : null
    },
    start: (_context, match, reader) => {
      const turn = match.event.data.turn
      const capture = typeof reader?.previous === 'function'
        ? reader.previous(TRIGGER_SOURCE_KIND)
        : undefined
      const captured = Array.isArray(capture?.state?.entries) ? capture.state.entries : []
      // The capture already only holds the current Turn; keep the filter as a
      // compatibility guard for older in-flight states.
      const entries = capture?.state?.turn === turn
        ? captured
        : captured.filter((entry) => entry.turn === turn)
      const merged = mergeTurnSources(entries)
      const first = merged[0]
      if (first === undefined) {
        return { turn, source: null, firedAt: null, count: 0, messageId: null, time: null }
      }
      return {
        turn,
        source: first.source,
        firedAt: first.firedAt,
        count: first.count,
        messageId: null,
        time: null,
      }
    },
    update: (context) => context.state,
    publication: () => 'none',
    buildLocationData: (context, scope, previous) => {
      const state = context.state
      if (scope !== 'turn' || state === undefined || !isTriggerSource(state.source)) return null
      if (previous?.kind === 'turn'
        && previous.turn === state.turn
        && previous.key === TRIGGER_DELIVERY_KIND
        && sameDeliveryState(previous.value, state)) {
        // Replayed Turn: reuse the previous location data object (and its
        // value) rather than re-publishing an equal chip.
        return previous
      }
      return {
        kind: 'turn',
        turn: state.turn,
        key: TRIGGER_DELIVERY_KIND,
        value: state,
      }
    },
  }
}
