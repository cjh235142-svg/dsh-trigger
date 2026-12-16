/**
 * P9 session trigger panel — right-sidebar page with four internal pages.
 *
 * 设计见《P9-全局与会话分离重构详细设计》§2.2/§4.4：
 * - 自建固定 session scope 的 store（`createTriggerStore({initialScope, polling:false})`），
 *   `start()` + `refreshNow()`，卸载 `dispose()`；不与全局 store 共享数据。
 * - 页内 segmented 导航：calendar（默认）/ list / variables / records；
 *   calendar 页渲染共享 `CalendarPage`，variables 页给 global 变量加只读标记。
 * - header：会话名 + sessionId、基础统计、「全局触发器」、「新建」。
 * - 配置弹窗是本地 state，写操作后刷新自身 store 并通知装饰 store（`onWrote`）。
 *
 * @module dsh-trigger/client/session/SessionTriggerPanel
 */

import { useEffect, useMemo, useState } from 'react'

import { CalendarPage } from '../calendar/CalendarPage.jsx'
import { RecordsTab } from '../records/RecordsTab.jsx'
import { useCatalog, useLocale } from '../shared/hooks.js'
import { createTriggerStore } from '../shared/store.js'
import { Button, Chip, Empty, Tabs } from '../shared/ui.jsx'
import { TriggerConfigDialog } from '../tasks/TriggerConfigDialog.jsx'
import { TasksTab } from '../tasks/TasksTab.jsx'
import { VariablesTab } from '../variables/VariablesTab.jsx'
import { KvTab } from '../kv/KvTab.jsx'
import {
  SESSION_PAGES,
  buildSessionStoreOptions,
  resolveFocusTaskId,
  resolveSessionPage,
  sessionStats,
} from './session-model.js'

/** Fallback used when the panel is rendered outside the Sidebar slot. */
const NO_TAB_INFO = () => undefined

/** Stable fallback so hooks can run before/without a remote (preview renders). */
const NO_STORE = Object.freeze({
  subscribe: () => () => {},
  getSnapshot: () => null,
})

/**
 * @param {{
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale?: 'zh' | 'en',
 *   localeService?: { subscribe: Function, getSnapshot: Function } | null,
 *   sessionId: string,
 *   sessionLabel?: string | null,
 *   initialPage?: string,
 *   focusTaskId?: string | null,
 *   onOpenGlobal?: () => void,
 *   getSessionLabel?: (sessionId: string) => string | null | undefined,
 *   onWrote?: () => void,
 *   visibility?: object | null,
 *   useTabInfo?: () => any,
 * }} props
 */
export function SessionTriggerPanel({
  remote,
  t,
  locale: localeProp = undefined,
  localeService = null,
  sessionId,
  sessionLabel = null,
  initialPage = undefined,
  focusTaskId = undefined,
  onOpenGlobal = undefined,
  getSessionLabel = undefined,
  onWrote = undefined,
  visibility = undefined,
  useTabInfo = undefined,
}) {
  const activeLocale = useLocale(localeService)
  const locale = localeProp === 'en' || localeProp === 'zh' ? localeProp : activeLocale

  const readTabInfo = typeof useTabInfo === 'function' ? useTabInfo : NO_TAB_INFO
  const tabInfo = readTabInfo()
  const params = tabInfo?.tab?.navigation?.params
  const resolvedPage = resolveSessionPage({ paramsPage: params?.page, initialPage })
  const focusedTaskId = resolveFocusTaskId({ paramsTaskId: params?.taskId, focusTaskId })
  const resolvedSessionId = typeof sessionId === 'string' && sessionId !== ''
    ? sessionId
    : (typeof params?.sessionId === 'string' && params.sessionId !== '' ? params.sessionId : '')
  // P9 UX: show the human-readable session title instead of the raw session id.
  let resolvedSessionLabel = typeof sessionLabel === 'string' && sessionLabel.trim() !== ''
    ? sessionLabel.trim()
    : ''
  if (resolvedSessionLabel === '' && typeof getSessionLabel === 'function' && resolvedSessionId !== '') {
    try {
      const label = getSessionLabel(resolvedSessionId)
      if (typeof label === 'string' && label.trim() !== '') resolvedSessionLabel = label.trim()
    } catch {
      // A missing session store keeps the fallback title.
    }
  }
  const [page, setPage] = useState(resolvedPage)
  const [dialog, setDialog] = useState(null)
  const [recordTaskId, setRecordTaskId] = useState(null)
  const [variableCreateSignal, setVariableCreateSignal] = useState(0)

  // Entry navigation (openTab params) can switch the visible page/task later.
  useEffect(() => {
    setPage(resolvedPage)
  }, [resolvedPage])

  const storeOptions = useMemo(
    () => buildSessionStoreOptions({ remote, sessionId: resolvedSessionId, visibility }),
    [remote, resolvedSessionId, visibility],
  )
  const store = useMemo(() => {
    if (storeOptions === null) return null
    try {
      return createTriggerStore(storeOptions)
    } catch {
      // Preview / incomplete remote injection: render the unavailable state.
      return null
    }
  }, [storeOptions])
  const snapshot = useCatalog(store ?? NO_STORE)
  const stats = sessionStats(snapshot)

  useEffect(() => {
    if (store === null) return undefined
    store.start()
    store.refreshNow()
    return () => {
      store.dispose()
    }
  }, [store])

  // A deep link to one task opens its config dialog (the list page has no
  // row-focus primitive; the dialog is the contract's task locator).
  useEffect(() => {
    if (focusedTaskId === null) return
    setDialog({ mode: 'view', taskId: focusedTaskId })
  }, [focusedTaskId])

  if (store === null) {
    return (
      <div className="dsh-trigger-session-panel" data-trigger-session-panel="">
        <Empty title={t('tasks.unavailableTitle')} description={t('tasks.unavailableDescription')} />
      </div>
    )
  }

  const tabs = SESSION_PAGES.map((entry) => ({
    key: entry,
    label: t(`sessionPanel.page.${entry}`),
  }))

  function openCreate() {
    setDialog({ mode: 'create' })
  }

  /** @param {any} target - `{ taskId, scope, sessionId }` or a bare task id. */
  function openConfig(target) {
    const taskId = typeof target === 'string' ? target : target?.taskId
    if (typeof taskId !== 'string' || taskId === '') return
    const scope = target?.scope === 'global' ? 'global' : 'session'
    const targetSessionId = scope === 'session'
      ? (typeof target?.sessionId === 'string' && target.sessionId !== '' ? target.sessionId : resolvedSessionId)
      : null
    if (scope === 'session' && (typeof targetSessionId !== 'string' || targetSessionId === '')) return
    setDialog({ mode: 'view', taskId, scope, sessionId: targetSessionId })
  }

  /** @param {string | null | undefined} taskId */
  function openRecords(taskId = null) {
    setDialog(null)
    setRecordTaskId(typeof taskId === 'string' && taskId !== '' ? taskId : null)
    setPage('records')
  }

  /**
   * Manual page switch: clear the one-shot task filter intent so a later
   * Records visit is not stuck on the previous 「触发记录」 task (#20).
   *
   * @param {string} next
   */
  function changePage(next) {
    setRecordTaskId(null)
    setPage(next)
  }

  function handleSaved() {
    try {
      store.refreshNow()
    } catch {
      // Best effort: the dialog already refreshed the store on success.
    }
    onWrote?.()
  }

  return (
    <div className="dsh-trigger-session-panel" data-trigger-session-panel="">
      <header className="dsh-trigger-session-head">
        <div className="dsh-trigger-session-head-main">
          <h2 className="dsh-trigger-session-title" title={resolvedSessionId}>
            {resolvedSessionLabel !== ''
              ? resolvedSessionLabel
              : t('sessionPanel.untitled')}
          </h2>
          <span className="dsh-trigger-session-stats">
            <Chip tone="muted">{`${t('stats.total')} ${stats.total}`}</Chip>
            <Chip tone="accent">{`${t('stats.active')} ${stats.active}`}</Chip>
            <Chip>{`${t('stats.paused')} ${stats.paused}`}</Chip>
          </span>
        </div>
      </header>

      <Tabs tabs={tabs} value={page} onChange={changePage} ariaLabel={t('sessionPanel.title')} />

      <div className="dsh-trigger-session-toolbar">
        <Button variant="quiet" onClick={() => onOpenGlobal?.()}>{t('sessionPanel.openGlobal')}</Button>
        <span className="dsh-trigger-session-toolbar-actions">
          <Button
            variant="default"
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            onClick={() => {
              try {
                store?.refreshNow?.()
              } catch {
                // Best effort; the page-level error bar offers a retry.
              }
            }}
          >
            {t('common.refresh')}
          </Button>
          {page === 'calendar' || page === 'list' ? (
            <Button variant="primary" onClick={openCreate}>{t('tasks.new')}</Button>
          ) : null}
          {page === 'variables' ? (
            <Button
              variant="primary"
              onClick={() => setVariableCreateSignal((value) => value + 1)}
            >
              {t('variables.new')}
            </Button>
          ) : null}
        </span>
      </div>

      <div className="dsh-trigger-session-body">
        {page === 'calendar' ? (
          <CalendarPage
            store={store}
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            scopeKind="session"
            sessionId={resolvedSessionId}
            embedded
            onOpenConfig={openConfig}
            onCreateTask={openCreate}
            onOpenRecords={openRecords}
          />
        ) : null}
        {page === 'list' ? (
          <TasksTab
            store={store}
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            sessionId={resolvedSessionId}
            sessionLabel={resolvedSessionLabel !== '' ? resolvedSessionLabel : null}
            includeGlobal={false}
            hideToolbarCreate
            onCreateTask={openCreate}
            openTaskDetail={openConfig}
          />
        ) : null}
        {page === 'variables' ? (
          <VariablesTab
            remote={remote}
            snapshot={snapshot}
            t={t}
            sessionId={resolvedSessionId}
            sessionLabel={resolvedSessionLabel !== '' ? resolvedSessionLabel : null}
            markGlobalScope
            hideToolbarCreate
            createSignal={variableCreateSignal}
          />
        ) : null}
        {page === 'kv' ? (
          <KvTab
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            sessionId={resolvedSessionId}
            sessionLabel={resolvedSessionLabel !== '' ? resolvedSessionLabel : null}
            markGlobalScope
          />
        ) : null}
        {page === 'records' ? (
          <RecordsTab
            remote={remote}
            snapshot={snapshot}
            t={t}
            locale={locale}
            sessionId={resolvedSessionId}
            openTaskDetail={openConfig}
            initialTaskId={recordTaskId}
          />
        ) : null}
      </div>

      {dialog === null ? null : (
        <TriggerConfigDialog
          key={`${dialog.mode}:${dialog.taskId ?? 'new'}`}
          mode={dialog.mode}
          scope={dialog.scope ?? 'session'}
          sessionId={dialog.scope === 'global' ? null : (dialog.sessionId ?? resolvedSessionId)}
          sessionLabel={resolvedSessionLabel !== '' ? resolvedSessionLabel : null}
          taskId={dialog.taskId ?? null}
          remote={remote}
          store={store}
          t={t}
          onClose={() => setDialog(null)}
          onSaved={handleSaved}
          onOpenRecords={openRecords}
        />
      )}
    </div>
  )
}
