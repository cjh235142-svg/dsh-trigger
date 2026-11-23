/**
 * `sidebar.session.row.leading` seat — a small dot on sessions with at least
 * one active trigger task (P7 §2).
 *
 * Active-only is deliberate (consistent with ui-schedule): a paused-only
 * session (`active === 0`) shows no dot and no hover card. It is not invisible
 * altogether — the session header chip still shows its `total` count. If a
 * paused-only affordance is ever wanted, `sessionSummary().hasTasks` is the
 * merge point; do not switch this seat to `active | paused` by accident.
 *
 * Counts come from the shared `catalogSessions()` snapshot in the store, so a
 * sidebar with N rows still performs one read per refresh.
 */

import { useCatalog } from '../shared/hooks.js'
import { sessionEntry, sessionSummary } from './model.js'

/**
 * @param {{
 *   sessionId?: string | null,
 *   store: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   open?: (sessionId: string) => unknown,
 * }} props
 */
export function SessionRowMark({ sessionId, store, t, open = undefined }) {
  const snapshot = useCatalog(store)
  const summary = sessionSummary(sessionEntry(snapshot?.sessions, sessionId))
  if (!summary.hasActive) return null
  const title = t('decorations.markTitle', { count: summary.active })
  const handleClick = (event) => {
    event.stopPropagation()
    if (typeof open === 'function' && typeof sessionId === 'string' && sessionId !== '') open(sessionId)
  }
  if (typeof open === 'function') {
    return (
      <button
        type="button"
        className="dsh-trigger-session-mark dsh-trigger-session-mark-button"
        data-trigger-session-mark=""
        aria-label={title}
        title={title}
        onClick={handleClick}
      />
    )
  }
  return (
    <span
      className="dsh-trigger-session-mark"
      data-trigger-session-mark=""
      role="img"
      aria-label={title}
      title={title}
      onClick={(event) => event.stopPropagation()}
    />
  )
}
