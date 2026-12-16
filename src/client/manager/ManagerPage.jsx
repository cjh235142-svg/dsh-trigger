/**
 * P9 global manager page (`main` slot, key `triggers`).
 *
 * Design §2.1: the global page is **fixed to the global scope**. It no longer
 * shows a session/global switch, a "current scope" banner, or a click-a-day
 * dialog; the calendar tab is the shared inline `CalendarPage` and the config
 * dialog opens in place.
 *
 * Tabs: calendar (default) / tasks / sessions / records / variables / pools /
 * security.
 * Mount policy lives in `mount.js` (pure, tested): hide the plugin's session
 * panels, start/refresh the reader store and consume the tab requested by the
 * navigation service.
 *
 * @module dsh-trigger/client/manager
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { errorLabel, formatDateTime } from '../shared/format.js'
import { useCatalog, useLocale } from '../shared/hooks.js'
import { Button, Chip, ErrorBar, RefreshIcon, Tabs } from '../shared/ui.jsx'
import { CalendarPage } from '../calendar/CalendarPage.jsx'
import { PoolsTab } from '../pools/PoolsTab.jsx'
import { RecordsTab } from '../records/RecordsTab.jsx'
import { SecurityTab } from '../security/SecurityTab.jsx'
import { SessionsTab } from './SessionsTab.jsx'
import { TriggerConfigDialog } from '../tasks/TriggerConfigDialog.jsx'
import { TasksTab } from '../tasks/TasksTab.jsx'
import { VariablesTab } from '../variables/VariablesTab.jsx'
import { KvTab } from '../kv/KvTab.jsx'
import { mountManagerPage, takePendingTab } from './mount.js'
import { DEFAULT_TAB, TABS, resolveTabKey } from './tabs.js'

/** No-op subscribe fallback for a manager page mounted without a nav service. */
const NOOP_SUBSCRIBE = () => () => {}
/** Stable null snapshot fallback (no pending global tab). */
const NULL_SNAPSHOT = () => null

/**
 * @param {{
 *   store: any,
 *   remote?: Record<string, (request?: any) => Promise<any>> | undefined,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale?: 'zh' | 'en',
 *   localeService?: { subscribe: Function, getSnapshot: Function } | undefined,
 *   pageNav?: {
 *     takeGlobalTab?: () => unknown,
 *     subscribe?: (listener: () => void) => () => void,
 *     getSnapshot?: () => unknown,
 *     hideSessionPanels?: () => unknown,
 *     openSessionPanel?: (sessionId: string, options?: { page?: string }) => unknown,
 *   } | undefined,
 *   onHideSessionPanels?: (() => unknown) | undefined,
 *   getSessionLabel?: ((sessionId: string) => string | null | undefined) | undefined,
 *   isSessionArchived?: ((sessionId: string) => boolean) | undefined,
 *   openConfig?: ((target: { mode?: string, taskId?: string | null, scope?: string, sessionId?: string | null }) => void) | undefined,
 * }} props
 */
export function ManagerPage({
  store,
  remote = undefined,
  t,
  locale = undefined,
  localeService = undefined,
  pageNav = undefined,
  onHideSessionPanels = undefined,
  getSessionLabel = undefined,
  isSessionArchived = undefined,
  openConfig = undefined,
}) {
  const snapshot = useCatalog(store)
  const activeLocale = useLocale(localeService)
  // Tolerate a plain `locale` string too (smoke harnesses pass one); the
  // injected locale service stays the authoritative source in the Shell.
  const resolvedLocale = locale === 'en' || locale === 'zh' ? locale : activeLocale
  const [tab, setTab] = useState(DEFAULT_TAB)
  /** @type {[{ mode: 'create' | 'view', taskId: string | null } | null, Function]} */
  const [config, setConfig] = useState(null)
  const [recordTaskId, setRecordTaskId] = useState(null)
  const didMount = useRef(false)

  // Later navigation requests (the panel is already open) arrive through the
  // external store exposed by the nav service (design §3/§4.6).
  const subscribe = useMemo(
    () => (typeof pageNav?.subscribe === 'function' ? (listener) => pageNav.subscribe(listener) : NOOP_SUBSCRIBE),
    [pageNav],
  )
  const getNavSnapshot = useMemo(
    () => (typeof pageNav?.getSnapshot === 'function' ? () => pageNav.getSnapshot() : NULL_SNAPSHOT),
    [pageNav],
  )
  const navSnapshot = useSyncExternalStore(subscribe, getNavSnapshot, NULL_SNAPSHOT)

  useEffect(() => {
    // One mount pass only: a parent passing a fresh `onHideSessionPanels`
    // closure per render must not hide panels / refresh the store every time.
    if (didMount.current) return
    didMount.current = true
    const result = mountManagerPage({ store, pageNav, onHideSessionPanels })
    setTab(result.tab)
  }, [store, pageNav, onHideSessionPanels])

  useEffect(() => {
    if (!didMount.current || navSnapshot === null || navSnapshot === undefined) return
    // Mount already consumed the pending request; this only handles requests
    // that arrive while the page stays open.
    const requested = takePendingTab(pageNav)
    if (requested !== null) setTab(resolveTabKey(requested))
  }, [navSnapshot, pageNav])

  /** Open one trigger in the in-place config dialog (design §4.1/§5). */
  const requestConfig = (target) => {
    const taskId = typeof target?.taskId === 'string' && target.taskId !== '' ? target.taskId : null
    if (typeof openConfig === 'function') {
      openConfig({ ...target, scope: 'global', sessionId: null })
      return
    }
    if (remote === undefined) return
    if (taskId !== null) setConfig({ mode: 'view', taskId })
  }

  /**
   * Manual tab switch: drop the one-shot "open records for this task" intent.
   * Without this the filter from a previous 「触发记录」 click survived every
   * later Records-tab visit until a full page refresh (#20).
   */
  const changeTab = (next) => {
    setRecordTaskId(null)
    setTab(resolveTabKey(next))
  }

  /** Open the create dialog in place; global scope is fixed (design §2.1/§5). */
  const requestCreate = () => {
    if (typeof openConfig === 'function') {
      openConfig({ mode: 'create', scope: 'global', sessionId: null })
      return
    }
    if (remote === undefined) return
    setConfig({ mode: 'create', taskId: null })
  }

  const tabs = TABS.map((definition) => ({ key: definition.key, label: t(definition.labelKey) }))
  const updatedAt = snapshot?.lastUpdated
  const storeError = snapshot?.status === 'error' && snapshot?.error !== null && snapshot?.error !== undefined
    ? snapshot.error
    : null

  const content = (() => {
    if (tab === 'calendar') {
      return (
        <CalendarPage
          store={store}
          remote={remote}
          snapshot={snapshot}
          t={t}
          locale={resolvedLocale}
          scopeKind="global"
          sessionId={null}
          onOpenConfig={requestConfig}
          onCreateTask={requestCreate}
          onOpenRecords={() => setTab('records')}
        />
      )
    }
    if (tab === 'tasks') {
      return (
        <TasksTab
          store={store}
          remote={remote}
          snapshot={snapshot}
          t={t}
          locale={resolvedLocale}
          sessionId={null}
          onCreateTask={requestCreate}
          openTaskDetail={requestConfig}
        />
      )
    }
    if (tab === 'sessions') {
      return (
        <SessionsTab
          snapshot={snapshot}
          t={t}
          locale={resolvedLocale}
          pageNav={pageNav}
          getSessionLabel={getSessionLabel}
          isSessionArchived={isSessionArchived}
        />
      )
    }
    if (tab === 'records') {
      return (
        <RecordsTab
          remote={remote}
          snapshot={snapshot}
          t={t}
          locale={resolvedLocale}
          sessionId={null}
          openTaskDetail={requestConfig}
          initialTaskId={recordTaskId}
        />
      )
    }
    if (tab === 'variables') return <VariablesTab remote={remote} snapshot={snapshot} t={t} sessionId={null} />
    if (tab === 'kv') return <KvTab remote={remote} snapshot={snapshot} t={t} locale={resolvedLocale} sessionId={null} />
    if (tab === 'pools') return <PoolsTab remote={remote} t={t} />
    if (tab === 'security') return <SecurityTab remote={remote} t={t} />
    return null
  })()

  return (
    <div className="dsh-trigger-page" data-trigger-manager-scope="global">
      {/* P10b #14/#15: one shared content width for every tab; wide windows
          center it instead of stretching the calendar into wide rectangles. */}
      <div className="dsh-trigger-page-inner">
      <header className="dsh-trigger-header">
        <div className="dsh-trigger-title-group">
          <h1 className="dsh-trigger-title">{t('manager.title')}</h1>
          <span className="dsh-trigger-scope-summary" data-trigger-scope-summary="global">
            <Chip tone="muted">{t('scope.globalFixed')}</Chip>
          </span>
        </div>
        <div className="dsh-trigger-actions">
          {updatedAt === null || updatedAt === undefined ? null : (
            <span className="dsh-trigger-footnote">
              {t('common.updatedAt', { time: formatDateTime(updatedAt, resolvedLocale) })}
            </span>
          )}
          <Button
            variant="default"
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            onClick={() => store?.refreshNow?.()}
          >
            <RefreshIcon />
            <span className="dsh-trigger-refresh-label">{t('common.refresh')}</span>
          </Button>
        </div>
      </header>

      <Tabs tabs={tabs} value={tab} onChange={changeTab} ariaLabel={t('tabs.aria')} />
      {storeError === null ? null : (
        <ErrorBar
          error={storeError}
          label={errorLabel(t, storeError.code)}
          onRetry={() => store?.refreshNow?.()}
          retryLabel={t('common.retry')}
        />
      )}

      <div
        className="dsh-trigger-tabpanel"
        role="tabpanel"
        id={`dsh-trigger-panel-${tab}`}
        aria-labelledby={`dsh-trigger-tab-${tab}`}
      >
        {content}
      </div>
      </div>

      {config !== null && remote !== undefined ? (
        <TriggerConfigDialog
          key={`${config.mode}:${config.taskId ?? 'new'}`}
          mode={config.mode}
          scope="global"
          sessionId={null}
          sessionLabel={null}
          taskId={config.taskId}
          remote={remote}
          store={store}
          t={t}
          onClose={() => setConfig(null)}
          onSaved={() => {
            setConfig(null)
            store?.refreshNow?.()
          }}
          onOpenRecords={(taskId) => {
            setConfig(null)
            setRecordTaskId(typeof taskId === 'string' && taskId !== '' ? taskId : null)
            setTab('records')
          }}
        />
      ) : null}
    </div>
  )
}
