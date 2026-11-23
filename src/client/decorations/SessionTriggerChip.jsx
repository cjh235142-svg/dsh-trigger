/**
 * `conversation.session.header.utilities` seat — the current session's trigger
 * chip: active task count plus the next run (P7 §1.2).
 *
 * It always renders for a resolved session — idle copy when the session has no
 * tasks or is not in the catalog snapshot yet; clicking switches the manager
 * page to this session's scope (design D-P7-2).
 */

import { useCatalog, useNow, useSessionsList } from '../shared/hooks.js'
import { activeSessionIdFromSnapshot, readCurrentSessionId } from '../manager/scope.js'
import { sessionChipView } from './model.js'

/**
 * @param {{
 *   sessionId?: string | null,
 *   sessions?: { list?: { subscribe?: Function, getSnapshot?: Function } } | null,
 *   store: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   open?: (sessionId: string) => unknown,
 *   getSessionId?: () => string | null,
 * }} props
 */
export function SessionTriggerChip({
  sessionId,
  sessions = null,
  getSessionId = undefined,
  store,
  t,
  open = undefined,
}) {
  const snapshot = useCatalog(store)
  // Re-render when the main view retains a session (page load / new session);
  // the injected getter is only a fallback for hosts without the service.
  const sessionsList = useSessionsList(sessions)
  const now = useNow(30000)
  const resolved = typeof sessionId === 'string' && sessionId !== ''
    ? sessionId
    : (activeSessionIdFromSnapshot(sessionsList) ?? readCurrentSessionId(getSessionId))
  if (typeof resolved !== 'string' || resolved === '') return null
  const view = sessionChipView(snapshot?.sessions, resolved, now, t)
  if (view === null) return null
  const title = `${view.title} · ${resolved}`
  return (
    <button
      type="button"
      className={`dsh-trigger-session-chip${view.idle ? ' is-idle' : ''}`}
      data-trigger-session-chip=""
      title={title}
      aria-label={`${view.label} ${resolved}`}
      onClick={() => {
        if (typeof open === 'function') open(resolved)
      }}
    >
      <span className="dsh-trigger-session-chip-glyph" aria-hidden="true">⏱</span>
      <span className="dsh-trigger-session-chip-text">{view.label}</span>
      <span className="dsh-trigger-session-chip-id" aria-hidden="true">{resolved.slice(0, 8)}</span>
    </button>
  )
}
