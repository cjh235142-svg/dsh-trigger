/**
 * `sidebar.session.row.hover` seat — up to three task summaries for the hovered
 * session (P7 §1.1).
 *
 * The names are fetched on demand through the 60s cache and each row opens the
 * P4 detail tab. The card renders nothing for sessions without active tasks,
 * mirroring the leading dot: paused-only sessions (`active === 0`) get neither
 * the dot nor the card. The header chip still shows their total count, so this
 * is an intentional active-only presentation, not a data loss.
 */

import { useEffect } from 'react'

import { nextRunView } from '../shared/format.js'
import { useCatalog, useNow, useSessionTasks } from '../shared/hooks.js'
import { hoverItems, sessionEntry, sessionSummary, taskTarget, triggerTypeLabel } from './model.js'

/** An empty footer/title fallback; `t` always supplies real copy. */
const HOVER_LIMIT = 3

/**
 * @param {{
 *   sessionId?: string | null,
 *   store: any,
 *   cache: { ensure: Function, subscribe: Function, get: Function, load: Function },
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   openTaskDetail?: (options: { scope: string, sessionId: string | null, taskId: string }) => unknown,
 * }} props
 */
export function SessionHoverCard({
  sessionId,
  store,
  cache,
  t,
  openTaskDetail = undefined,
}) {
  const snapshot = useCatalog(store)
  const summary = sessionSummary(sessionEntry(snapshot?.sessions, sessionId))
  const state = useSessionTasks(cache, sessionId)
  const now = useNow(30000)

  useEffect(() => {
    if (!summary.hasActive || cache === null || cache === undefined) return
    cache.ensure(sessionId)
  }, [cache, sessionId, summary.hasActive])

  if (!summary.hasActive) return null

  const items = Array.isArray(state?.items) ? state.items : []
  const shown = hoverItems(items, HOVER_LIMIT)
  const loading = (state === null || state.status === 'idle' || state.status === 'loading') && items.length === 0
  const failed = state?.status === 'error' && items.length === 0
  const omitted = Math.max(0, items.length - shown.length)

  return (
    <div className="dsh-trigger-session-hover" data-trigger-session-hover="">
      <div className="dsh-trigger-session-hover-title">{t('decorations.hoverTitle')}</div>
      {loading ? (
        <div className="dsh-trigger-session-hover-note" role="status">
          {t('decorations.hoverLoading')}
        </div>
      ) : failed ? (
        <div className="dsh-trigger-session-hover-error" role="alert">
          <span>{t('decorations.hoverError')}</span>
          <button
            type="button"
            className="dsh-trigger-session-hover-retry"
            onClick={() => {
              void cache.load(sessionId)
            }}
          >
            {t('decorations.hoverRetry')}
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="dsh-trigger-session-hover-note">{t('decorations.hoverEmpty')}</div>
      ) : (
        shown.map((item) => {
          const nextView = nextRunView(item, now, t)
          const next = nextView.label === '—' ? null : nextView.label
          const meta = [triggerTypeLabel(t, item.triggerType), next]
            .filter((part) => typeof part === 'string' && part !== '')
            .join(' · ')
          return (
            <button
              key={item.taskId}
              type="button"
              className="dsh-trigger-session-hover-row"
              title={nextView.expired
                ? nextView.title
                : next === null
                  ? item.label
                  : t('decorations.hoverNext', { time: next })}
              onClick={() => {
                if (typeof openTaskDetail === 'function') {
                  openTaskDetail(taskTarget(item, sessionId))
                }
              }}
            >
              <span className="dsh-trigger-session-hover-name">{item.label}</span>
              <span className="dsh-trigger-session-hover-meta">{meta}</span>
            </button>
          )
        })
      )}
      {omitted > 0 ? (
        <div className="dsh-trigger-session-hover-more">
          {t('decorations.hoverMore', { count: omitted })}
        </div>
      ) : null}
    </div>
  )
}
