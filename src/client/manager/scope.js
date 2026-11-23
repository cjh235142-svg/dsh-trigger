/**
 * Session-scope resolution for the manager page.
 *
 * The Shell does not expose a "current session" service, so the best available
 * signal is the session held by the main view: the sessions list keeps a
 * `retainedBy.mainView` counter for exactly that. Design §8 accepts that this
 * can be missing (e.g. no session mounted); callers then fall back to `global`.
 *
 * All functions are pure and React-free so they can be unit tested without a
 * browser.
 */

/**
 * Read the main-view session id from one `sessions.list` snapshot.
 *
 * @param {{ byId?: Record<string, any> } | null | undefined} snapshot
 * @returns {string | null}
 */
export function activeSessionIdFromSnapshot(snapshot) {
  try {
    const rows = snapshot?.byId
    if (rows === null || typeof rows !== 'object') return null
    const row = Object.values(rows).find(
      (candidate) => (candidate?.retainedBy?.mainView ?? 0) > 0,
    )
    const id = row?.id
    return typeof id === 'string' && id !== '' ? id : null
  } catch {
    return null
  }
}

/**
 * Read the current session id from a shell context.
 *
 * @param {any} ctx
 * @returns {string | null}
 */
export function resolveActiveSessionId(ctx) {
  try {
    const sessions = ctx?.sessions ?? ctx?.get?.('sessions')
    return activeSessionIdFromSnapshot(sessions?.list?.getSnapshot?.())
  } catch {
    return null
  }
}

/**
 * Run an injected session getter defensively (it crosses the slot boundary).
 *
 * @param {(() => string | null | undefined) | undefined} getCurrentSessionId
 * @returns {string | null}
 */
export function readCurrentSessionId(getCurrentSessionId) {
  try {
    const value = getCurrentSessionId?.()
    return typeof value === 'string' && value !== '' ? value : null
  } catch {
    return null
  }
}

/**
 * Store scope for a session id; unknown/empty ids fall back to global (design
 * §8: without a main-view session, only global tasks can be shown).
 *
 * @param {string | null | undefined} sessionId
 * @returns {{ kind: 'session', sessionId: string } | { kind: 'global', sessionId: null }}
 */
export function scopeForSessionId(sessionId) {
  return typeof sessionId === 'string' && sessionId !== ''
    ? { kind: 'session', sessionId }
    : { kind: 'global', sessionId: null }
}

/**
 * Initial/default scope for a shell context.
 *
 * @param {any} ctx
 * @returns {{ kind: 'session', sessionId: string } | { kind: 'global', sessionId: null }}
 */
export function resolveDefaultScope(ctx) {
  return scopeForSessionId(resolveActiveSessionId(ctx))
}
