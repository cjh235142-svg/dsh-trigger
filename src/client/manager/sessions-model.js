/**
 * Pure model for the global "sessions" tab.
 *
 * The tab answers one question: **which sessions currently have at least one
 * enabled trigger?** It reads the already-loaded `catalogSessions()` aggregate
 * from the shared store (`snapshot.sessions.bySessionId`) instead of issuing a
 * per-session request, so opening the tab costs no extra Host round-trips.
 *
 * @module dsh-trigger/client/manager/sessions-model
 */

/**
 * @param {unknown} value
 * @returns {number} a non-negative safe integer (0 for malformed input).
 */
export function countOf(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

/**
 * @param {unknown} value
 * @returns {number | null} a finite timestamp or null.
 */
export function timeOf(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Collect sessions with a positive number of enabled triggers.
 *
 * Rows are sorted by next run time (soonest first, sessions without a next run
 * last), then by active count and session id so the order is deterministic.
 * Malformed rows are skipped rather than breaking the whole tab.
 *
 * Archived sessions (workspace-level `archivedSessionIds`) are skipped when
 * `isArchived` is supplied; a throwing predicate never hides a session.
 *
 * @param {{ bySessionId?: unknown } | null | undefined} sessionsSnapshot
 * @param {((sessionId: string) => boolean) | undefined} [isArchived]
 * @returns {Array<{ sessionId: string, active: number, total: number, nextAt: number | null }>}
 */
export function collectActiveSessions(sessionsSnapshot, isArchived = undefined) {
  /** @type {Map<string, { sessionId: string, active: number, total: number, nextAt: number | null }>} */
  const byId = new Map()
  const pool = sessionsSnapshot?.bySessionId
  if (pool === null || typeof pool !== 'object') return []
  for (const raw of Object.values(pool)) {
    if (raw === null || typeof raw !== 'object') continue
    const sessionId = /** @type {{ sessionId?: unknown }} */ (raw).sessionId
    if (typeof sessionId !== 'string' || sessionId === '') continue
    if (typeof isArchived === 'function') {
      try {
        if (isArchived(sessionId)) continue
      } catch {
        // A broken workspace store must not hide a real session.
      }
    }
    const active = countOf(/** @type {{ active?: unknown }} */ (raw).active)
    if (active <= 0) continue
    byId.set(sessionId, {
      sessionId,
      active,
      total: countOf(/** @type {{ total?: unknown }} */ (raw).total),
      nextAt: timeOf(/** @type {{ nextAt?: unknown }} */ (raw).nextAt),
    })
  }
  return [...byId.values()].sort(compareRows)
}

/**
 * @param {{ sessionId: string, active: number, nextAt: number | null }} a
 * @param {{ sessionId: string, active: number, nextAt: number | null }} b
 * @returns {number}
 */
function compareRows(a, b) {
  if (a.nextAt === null && b.nextAt !== null) return 1
  if (a.nextAt !== null && b.nextAt === null) return -1
  if (a.nextAt !== null && b.nextAt !== null && a.nextAt !== b.nextAt) {
    return a.nextAt - b.nextAt
  }
  if (a.active !== b.active) return b.active - a.active
  return a.sessionId.localeCompare(b.sessionId)
}

/**
 * Human-readable label for a session row.
 *
 * Uses the shell's session title when available; otherwise renders the
 * localized "untitled" label plus a short id so two unknown sessions stay
 * distinguishable.
 *
 * @param {{ sessionId: string }} row
 * @param {((sessionId: string) => string | null | undefined) | undefined} getSessionLabel
 * @param {(key: string) => string} t
 * @returns {string}
 */
export function sessionLabel(row, getSessionLabel, t) {
  if (typeof getSessionLabel === 'function') {
    try {
      const label = getSessionLabel(row.sessionId)
      if (typeof label === 'string' && label.trim() !== '') return label.trim()
    } catch {
      // A broken session store keeps the fallback label.
    }
  }
  const fallback = typeof t === 'function' ? t('sessions.unknown') : 'Untitled session'
  const shortId = row.sessionId.length > 8 ? row.sessionId.slice(0, 8) : row.sessionId
  return `${fallback} · ${shortId}`
}

/**
 * Open one session's trigger page (list page) from the global manager.
 *
 * Kept as a pure helper so the tab's click contract can be unit-tested without
 * React: navigation failures return false instead of throwing into the UI.
 *
 * @param {{
 *   openSessionPanel?: (sessionId: string, options?: { page?: string }) => unknown,
 * } | null | undefined} pageNav
 * @param {string} sessionId
 * @returns {boolean}
 */
export function openSessionPage(pageNav, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return false
  if (pageNav === null || pageNav === undefined || typeof pageNav.openSessionPanel !== 'function') {
    return false
  }
  try {
    pageNav.openSessionPanel(sessionId, { page: 'list' })
    return true
  } catch {
    return false
  }
}
