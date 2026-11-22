/**
 * Right-sidebar task detail tab (page kind `trigger-task`).
 *
 * The tab reads its target from the Sidebar navigation parameters, so opening
 * the same tab type with a different `{scope, sessionId, taskId}` re-reads
 * `remote.task` through `useAsync` dependency changes. Every mutating action
 * uses the same confirmed-write helper as the task list.
 */

import { useEffect, useMemo, useState } from 'react'

import { errorLabel, formatCron, formatDateTime, formatDuration, nextRunLabel, taskLabel } from '../shared/format.js'

import { useAsync, useCatalog, useConfirm, useLocale, useNow } from '../shared/hooks.js'
import {
  Button,
  Chip,
  ConfirmDialog,
  Empty,
  ErrorBar,
  Loading,
} from '../shared/ui.jsx'
import { runTaskWrite } from './actions.js'
import { TaskForm } from './TaskForm.jsx'
import {
  actionSummary,
  confirmKeyForAction,
  confirmTarget,
  formFromDetail,
  stateCounts,
  triggerSummary,
} from './model.js'

/** Fallback used when the component is rendered outside the Sidebar slot. */
const NO_TAB_INFO = () => null

/**
 * @param {{
 *   store: any,
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale?: 'zh' | 'en',
 *   localeService?: { subscribe: Function, getSnapshot: Function } | null,
 *   useTabInfo?: () => any,
 * }} props
 */
export function TaskDetailTab({ store, remote, t, locale: localeProp = undefined, localeService = null, useTabInfo = undefined }) {
  const readTabInfo = typeof useTabInfo === 'function' ? useTabInfo : NO_TAB_INFO
  const tabInfo = readTabInfo()
  const navigation = tabInfo?.tab?.navigation
  const params = navigation?.params
  const taskId = typeof params?.taskId === 'string' ? params.taskId : ''
  const scope = params?.scope === 'session' || (params?.scope !== 'global' && typeof params?.sessionId === 'string')
    ? 'session'
    : 'global'
  const sessionId = scope === 'session' && typeof params?.sessionId === 'string' ? params.sessionId : null
  const closeTab = tabInfo?.tab?.actions?.close
  const activeLocale = useLocale(localeService)
  const locale = localeProp === 'en' || localeProp === 'zh' ? localeProp : activeLocale

  const now = useNow(30000)
  const snapshot = useCatalog(store)
  const confirmation = useConfirm()
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState(false)
  const [deletedTaskId, setDeletedTaskId] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const revision = typeof snapshot?.revision === 'number' ? snapshot.revision : 0
  const hasTarget = taskId !== '' && (scope === 'global' || sessionId !== null)
  const detailState = useAsync(
    async () => {
      if (!hasTarget) return null
      return remote.task(scope === 'session' ? { scope, sessionId, taskId } : { scope: 'global', taskId })
    },
    [remote, scope, sessionId, taskId, revision, reload, hasTarget],
    { initial: null },
  )

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  // Navigating the same tab to another task starts from a clean slate.
  useEffect(() => {
    setEditing(false)
    setError(null)
    setNotice(null)
  }, [taskId, scope, sessionId])

  const detail = detailState.data !== null && detailState.data !== undefined && detailState.data.taskId === taskId
    ? detailState.data
    : null
  const formInitial = useMemo(() => (detail === null || detail === undefined ? null : formFromDetail(detail)), [detail])
  const counts = stateCounts(detail?.state)

  async function perform(key) {
    if (detail === null || detail === undefined || busy) return
    setBusy(true)
    setError(null)
    try {
      const target = detail.sessionId === null || detail.sessionId === undefined
        ? { scope: 'global', sessionId: null, taskId: detail.taskId }
        : { scope: 'session', sessionId: detail.sessionId, taskId: detail.taskId }
      const confirmParams = {
        name: taskLabel(detail),
        target: confirmTarget(target.scope, target.sessionId, t),
      }
      const outcome = key === 'delete'
        ? await runTaskWrite({
            remote,
            store,
            confirm: confirmation.confirm,
            method: 'deleteTask',
            request: target,
            confirmParams,
          })
        : key === 'toggle'
          ? await runTaskWrite({
              remote,
              store,
              confirm: confirmation.confirm,
              method: 'setTaskAvailable',
              request: { ...target, available: detail.available !== true },
              confirmParams,
            })
          : await runTaskWrite({
              remote,
              store,
              confirm: confirmation.confirm,
              method: 'runTaskNow',
              request: target,
              confirmParams,
            })

      if (outcome.ok === true) {
        if (key === 'delete') {
          setDeletedTaskId(detail.taskId)
          setNotice(t('detail.deleted'))
          try {
            closeTab?.()
          } catch {
            // The tab may already be gone; the deleted state still renders.
          }
        } else {
          setNotice(t(key === 'toggle' ? 'tasks.toggled' : 'tasks.runQueued'))
          setReload((value) => value + 1)
        }
      } else if (outcome.cancelled !== true) {
        setError(outcome.error)
      }
    } finally {
      setBusy(false)
    }
  }

  if (deletedTaskId !== null && deletedTaskId === taskId) {
    return <Empty title={t('detail.deletedTitle')} description={t('detail.emptyDescription')} />
  }

  if (!hasTarget) {
    return <Empty title={t('detail.emptyTitle')} description={t('detail.emptyDescription')} />
  }

  if (detail === null && detailState.status !== 'error') {
    return <Loading label={t('detail.loading')} lines={5} />
  }

  if (detailState.status === 'error') {
    if (detailState.error?.code === 'trigger/not-found') {
      return <Empty title={t('detail.notFound')} description={t('detail.emptyDescription')} />
    }
    return (
      <ErrorBar
        error={detailState.error}
        label={errorLabel(t, detailState.error?.code)}
        onRetry={() => { void detailState.reload() }}
        retryLabel={t('common.retry')}
      />
    )
  }

  if (detail === null || detail === undefined) {
    return <Empty title={t('detail.emptyTitle')} description={t('detail.emptyDescription')} />
  }

  const triggerEvents = Array.isArray(detail.triggerEvents) ? detail.triggerEvents : []
  const delayMs = detail.delayConfig?.delayMs
  const maxPerDay = detail.limitConfig?.maxPerDay
  const maxTotal = detail.limitConfig?.maxTotal

  return (
    <div className="dsh-trigger-detail">
      <header className="dsh-trigger-detail-head">
        <div className="dsh-trigger-detail-title">
          <h3>{taskLabel(detail)}</h3>
          <div className="dsh-trigger-detail-badges">
            <Chip tone={detail.available === true ? 'default' : 'muted'}>
              {t(detail.available === true ? 'detail.available' : 'detail.paused')}
            </Chip>
            <Chip>{t(`triggerType.${detail.triggerType}`)}</Chip>
            <Chip tone="muted">
              {detail.sessionId === null || detail.sessionId === undefined
                ? t('detail.global')
                : t('tasks.sessionBadge', { id: detail.sessionId.slice(0, 8) })}
            </Chip>
          </div>
        </div>
        <div className="dsh-trigger-detail-actions">
          <Button onClick={() => setEditing(true)} disabled={busy}>{t('detail.edit')}</Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => { void perform('toggle') }}
          >
            {t(detail.available === true ? 'tasks.action.pause' : 'tasks.action.enable')}
          </Button>
          <Button
            variant="quiet"
            disabled={busy || detail.available !== true}
            onClick={() => { void perform('run') }}
          >
            {t('detail.run')}
          </Button>
          <Button
            variant="quiet"
            className="dsh-trigger-btn-danger"
            disabled={busy}
            onClick={() => { void perform('delete') }}
          >
            {t('detail.delete')}
          </Button>
        </div>
      </header>

      {error === null ? null : (
        <ErrorBar
          error={error}
          label={errorLabel(t, error.code)}
          onRetry={() => { void detailState.reload() }}
          retryLabel={t('common.retry')}
        />
      )}
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.state')}</h4>
        <div className="dsh-trigger-detail-stats">
          <div className="dsh-trigger-stat">
            <div className="dsh-trigger-stat-value">{counts.executedToday}</div>
            <div className="dsh-trigger-stat-label">{t('detail.today')}</div>
          </div>
          <div className="dsh-trigger-stat">
            <div className="dsh-trigger-stat-value">{counts.executedTotal}</div>
            <div className="dsh-trigger-stat-label">{t('detail.total')}</div>
          </div>
          <div className="dsh-trigger-stat">
            <div className="dsh-trigger-stat-value dsh-trigger-stat-value-small">
              {counts.lastActionTime === null ? t('common.none') : formatDateTime(counts.lastActionTime, locale)}
            </div>
            <div className="dsh-trigger-stat-label">{t('detail.lastRun')}</div>
          </div>
        </div>
      </section>

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.trigger')}</h4>
        <p className="dsh-trigger-detail-summary">{triggerSummary(detail, t)}</p>
        {detail.triggerType === 'cron' && typeof detail.triggerConfig?.expression === 'string'
          && formatCron(detail.triggerConfig.expression, locale) !== detail.triggerConfig.expression ? (
            <p className="dsh-trigger-footnote">{formatCron(detail.triggerConfig.expression, locale)}</p>
          ) : null}
        {triggerEvents.length === 0 ? null : (
          <div className="dsh-trigger-type-chips">
            {triggerEvents.map((event) => <Chip key={event} tone="muted">{event}</Chip>)}
          </div>
        )}
        <pre className="dsh-trigger-code">{JSON.stringify(detail.triggerConfig ?? {}, null, 2)}</pre>
      </section>

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.filter')}</h4>
        <pre className="dsh-trigger-code">
          {typeof detail.filterConfig === 'string' && detail.filterConfig !== ''
            ? detail.filterConfig
            : t('common.none')}
        </pre>
      </section>

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.actions')}</h4>
        <pre className="dsh-trigger-code">
          {actionSummary(detail.actionConfig) === '' ? t('detail.actionEmpty') : actionSummary(detail.actionConfig)}
        </pre>
      </section>

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.delay')}</h4>
        <p className="dsh-trigger-detail-summary">
          {typeof delayMs === 'number' ? formatDuration(delayMs) : t('common.none')}
        </p>
      </section>

      <section className="dsh-trigger-detail-section">
        <h4>{t('detail.limits')}</h4>
        <dl className="dsh-trigger-kv">
          <div className="dsh-trigger-kv-row">
            <dt>{t('detail.maxPerDay')}</dt>
            <dd>{typeof maxPerDay === 'number' ? String(maxPerDay) : t('common.none')}</dd>
          </div>
          <div className="dsh-trigger-kv-row">
            <dt>{t('detail.maxTotal')}</dt>
            <dd>{typeof maxTotal === 'number' ? String(maxTotal) : t('common.none')}</dd>
          </div>
          <div className="dsh-trigger-kv-row">
            <dt>{t('detail.version')}</dt>
            <dd>{String(detail.version ?? 0)}</dd>
          </div>
          <div className="dsh-trigger-kv-row">
            <dt>{t('detail.next')}</dt>
            <dd>{nextRunLabel(detail, now, t)}</dd>
          </div>
        </dl>
      </section>

      {editing && formInitial !== null ? (
        <TaskForm
          mode="edit"
          initial={formInitial}
          scope={detail.sessionId === null || detail.sessionId === undefined ? 'global' : 'session'}
          sessionId={detail.sessionId ?? null}
          taskId={detail.taskId}
          remote={remote}
          store={store}
          t={t}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            setNotice(t('detail.updated'))
            setReload((value) => value + 1)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmation.pending !== null}
        title={t('confirm.title')}
        message={t(confirmKeyForAction(confirmation.pending?.action), confirmation.pending?.params ?? {})}
        confirmLabel={t('confirm.confirm')}
        cancelLabel={t('confirm.cancel')}
        closeLabel={t('common.close')}
        onConfirm={() => confirmation.resolve(true)}
        onCancel={() => confirmation.resolve(false)}
        tone="danger"
      />
    </div>
  )
}

/**
 * Live chip title for the task tab (the slot runtime injects `t`).
 *
 * @param {{ t: (key: string) => string }} props
 */
export function TaskDetailTitle({ t }) {
  return <span>{t('detail.title')}</span>
}
