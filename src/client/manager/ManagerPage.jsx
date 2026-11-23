/**
 * Manager page (`main` slot, key `triggers`).
 *
 * Header: title, scope switch, refresh, "~" legend.
 * Tabs: dashboard (default), tasks (P4), records (P5), variables/pools/security
 * (P6). The `PlaceholderTab` branch is kept as a defensive fallback for any
 * future tab key that has no component yet.
 */

import { useEffect, useState } from 'react'

import { formatDateTime } from '../shared/format.js'
import { useCatalog, useLocale } from '../shared/hooks.js'
import { Button, Card, Chip, RefreshIcon, Tabs } from '../shared/ui.jsx'
import { Dashboard } from '../dashboard/Dashboard.jsx'
import { PoolsTab } from '../pools/PoolsTab.jsx'
import { RecordsTab } from '../records/RecordsTab.jsx'
import { SecurityTab } from '../security/SecurityTab.jsx'
import { TaskForm } from '../tasks/TaskForm.jsx'
import { TasksTab } from '../tasks/TasksTab.jsx'
import { VariablesTab } from '../variables/VariablesTab.jsx'
import { readCurrentSessionId } from './scope.js'
import {
  DEFAULT_TAB,
  TABS,
  placeholderBatchFor,
  placeholderKeyFor,
} from './tabs.js'

/**
 * @param {{ key: string, t: Function }} props
 */
function PlaceholderTab({ tabKey, t }) {
  const batch = placeholderBatchFor(tabKey)
  const descriptionKey = placeholderKeyFor(tabKey)
  return (
    <Card
      title={t(`placeholder.batch`, { batch })}
      subtitle={t(tabKey === 'dashboard' ? 'tabs.dashboard' : `tabs.${tabKey}`)}
    >
      <div className="dsh-trigger-placeholder">
        <p className="dsh-trigger-placeholder-desc">
          {descriptionKey === null ? '' : t(descriptionKey)}
        </p>
      </div>
    </Card>
  )
}

/**
 * @param {{
 *   store: any,
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   t: Function,
 *   getCurrentSessionId?: () => string | null | undefined,
 *   getSessionLabel?: (sessionId: string) => string | null | undefined,
 *   localeService?: { subscribe: Function, getSnapshot: Function },
 *   openTaskDetail?: (options: { scope: string, sessionId: string | null, taskId: string }) => void,
 * }} props
 */
export function ManagerPage({
  store,
  remote = undefined,
  t,
  getCurrentSessionId = undefined,
  getSessionLabel = undefined,
  localeService = undefined,
  openTaskDetail = undefined,
}) {
  const snapshot = useCatalog(store)
  const [tab, setTab] = useState(DEFAULT_TAB)
  const [createOpen, setCreateOpen] = useState(false)
  const [sessionId, setSessionId] = useState(() => readCurrentSessionId(getCurrentSessionId))
  const [notice, setNotice] = useState(null)

  // The Shell has no session event for "main view switched", so re-read the
  // current session whenever the page mounts / becomes visible / is focused.
  // This keeps the scope from pointing at the session that was open when the
  // page first rendered. Unknown session → global (design §8).
  useEffect(() => {
    const sync = () => setSessionId(readCurrentSessionId(getCurrentSessionId))
    sync()
    const windowObject = typeof window === 'undefined' ? null : window
    const documentObject = typeof document === 'undefined' ? null : document
    const onFocus = () => sync()
    const onVisibilityChange = () => {
      if (documentObject === null || documentObject.visibilityState !== 'hidden') sync()
    }
    windowObject?.addEventListener?.('focus', onFocus)
    documentObject?.addEventListener?.('visibilitychange', onVisibilityChange)
    return () => {
      windowObject?.removeEventListener?.('focus', onFocus)
      documentObject?.removeEventListener?.('visibilitychange', onVisibilityChange)
    }
  }, [getCurrentSessionId])

  useEffect(() => {
    // First entry into the manager: load fresh data. The store is started by
    // `apply` (decorations need it), and it does NOT auto-refresh on remote
    // changes (v1.2 refresh policy); UI writes call `store.refreshNow()`.
    store.start()
    store.refreshNow()
  }, [store])

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const locale = useLocale(localeService)
  const tabs = TABS.map((definition) => ({
    key: definition.key,
    label: t(definition.labelKey),
  }))
  const scope = snapshot.scope
  let sessionLabel = null
  if (typeof sessionId === 'string' && sessionId !== '') {
    let resolved = null
    try {
      resolved = getSessionLabel?.(sessionId)
    } catch {
      resolved = null
    }
    const title = typeof resolved === 'string' && resolved.trim() !== ''
      ? resolved.trim()
      : null
    // The user asked to see the session id: always include it, with the title
    // as a prefix when the client sessions store knows one.
    sessionLabel = title === null ? sessionId : `${title} (${sessionId})`
  }
  const scopeLabel = scope === 'global'
    ? t('scope.showingGlobal')
    : t('scope.showingSession', { label: sessionLabel ?? t('scope.unknownSession') })

  return (
    <div className="dsh-trigger-page">
      <header className="dsh-trigger-header">
        <div className="dsh-trigger-title-group">
          <h1 className="dsh-trigger-title">{t('manager.title')}</h1>
          <span className="dsh-trigger-subtitle">{t('manager.subtitle')}</span>
          <span
            className="dsh-trigger-scope-summary"
            data-trigger-scope-summary={scope}
            title={scopeLabel}
          >
            {scopeLabel}
          </span>
        </div>
        <div className="dsh-trigger-actions">
          <div className="dsh-trigger-scope" role="group" aria-label={t('scope.label')}>
            <button
              type="button"
              className="dsh-trigger-scope-btn"
              aria-pressed={scope === 'session'}
              disabled={sessionId === null}
              title={sessionId === null ? t('scope.noSession') : undefined}
              onClick={() => {
                if (sessionId !== null) store.setScope({ kind: 'session', sessionId })
              }}
            >
              {t('scope.currentShort')}
            </button>
            <button
              type="button"
              className="dsh-trigger-scope-btn"
              aria-pressed={scope === 'global'}
              onClick={() => store.setScope({ kind: 'global' })}
            >
              {t('scope.globalShort')}
            </button>
          </div>
          <span className="dsh-trigger-legend" title={t('common.approximateHint')}>
            <Chip tone="accent">{t('common.approximate')}</Chip>
            <span>{t('dashboard.legend')}</span>
          </span>
          <Button
            variant="default"
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            onClick={() => store.refreshNow()}
          >
            <RefreshIcon />
            <span className="dsh-trigger-refresh-label">{t('common.refresh')}</span>
          </Button>
          {snapshot.lastUpdated === null ? null : (
            <span className="dsh-trigger-footnote">
              {t('common.updatedAt', { time: formatDateTime(snapshot.lastUpdated, locale) })}
            </span>
          )}
        </div>
      </header>

      <Tabs tabs={tabs} value={tab} onChange={setTab} ariaLabel={t('tabs.aria')} />
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}

      <div
        className="dsh-trigger-tabpanel"
        role="tabpanel"
        id={`dsh-trigger-panel-${tab}`}
        aria-labelledby={`dsh-trigger-tab-${tab}`}
      >
        {tab === 'dashboard' ? (
          <Dashboard
            store={store}
            snapshot={snapshot}
            t={t}
            locale={locale}
            scopeLabel={scopeLabel}
            onShowGlobal={() => store.setScope({ kind: 'global' })}
            onCreateTask={remote === undefined ? undefined : () => setCreateOpen(true)}
          />
        ) : tab === 'tasks' ? (
          <TasksTab
            store={store}
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            sessionId={sessionId}
            onCreateTask={remote === undefined ? undefined : () => setCreateOpen(true)}
            openTaskDetail={openTaskDetail}
          />
        ) : tab === 'records' ? (
          <RecordsTab
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            sessionId={sessionId}
            openTaskDetail={openTaskDetail}
          />
        ) : tab === 'variables' ? (
          <VariablesTab
            remote={remote}
            snapshot={snapshot}
            t={t}
            sessionId={sessionId}
          />
        ) : tab === 'pools' ? (
          <PoolsTab remote={remote} t={t} />
        ) : tab === 'security' ? (
          <SecurityTab remote={remote} t={t} />
        ) : (
          <PlaceholderTab tabKey={tab} t={t} />
        )}
      </div>

      {createOpen && remote !== undefined ? (
        <TaskForm
          mode="create"
          scope={snapshot.scope}
          sessionId={snapshot.scope === 'session' ? snapshot.sessionId : null}
          remote={remote}
          store={store}
          t={t}
          onClose={() => setCreateOpen(false)}
          onSaved={(task) => {
            setCreateOpen(false)
            if (task === null || task === undefined) return
            const target = {
              scope: task.sessionId === null || task.sessionId === undefined ? 'global' : 'session',
              sessionId: task.sessionId ?? null,
              taskId: task.taskId,
            }
            // Land on the task list so the created task is visible. The detail
            // tab lives in the conversation's right sidebar, which is not
            // mounted while the global manager page is showing — attempting it
            // is best-effort and must not produce a "no session" error notice.
            setTab('tasks')
            openTaskDetail?.(target)
            setNotice(t('tasks.created'))
          }}
        />
      ) : null}
    </div>
  )
}
