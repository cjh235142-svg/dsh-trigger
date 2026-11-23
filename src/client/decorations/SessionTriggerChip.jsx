/**
 * `conversation.session.header.utilities` seat — the current session's trigger
 * chip: active task count plus the next run (P7 §1.2).
 *
 * It renders nothing when the session has no tasks; clicking switches the
 * manager page to this session's scope (design D-P7-2).
 */

import { useCatalog, useNow } from '../shared/hooks.js'
import { sessionChipText, sessionEntry } from './model.js'

/**
 * @param {{
 *   sessionId?: string | null,
 *   store: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   open?: (sessionId: string) => unknown,
 *   getSessionId?: () => string | null,
 * }} props
 */
export function SessionTriggerChip({
  sessionId,
  getSessionId = undefined,
  store,
  t,
  open = undefined,
}) {
  const snapshot = useCatalog(store)
  const now = useNow(30000)
  const resolved = typeof sessionId === 'string' && sessionId !== ''
    ? sessionId
    : (typeof getSessionId === 'function' ? getSessionId() : null)
  if (typeof resolved !== 'string' || resolved === '') return null
  const view = sessionChipText(sessionEntry(snapshot?.sessions, sessionId), now, t)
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
