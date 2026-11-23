/**
 * Tasks tab: scope follows the manager's store, local filtering/sorting, row
 * actions and the "new task" entry point.
 *
 * The catalog read is a pure Remote read with no store mutation; `snapshot`
 * comes from the manager page's `useCatalog` and supplies the scope plus two
 * re-read triggers: the Host `revision` (2s changes poll) and the local
 * `refreshEpoch` (bumped synchronously by `store.refreshNow()` after any write).
 * Depending on the epoch is what makes a just-created task appear immediately
 * instead of after up to one poll interval.
 */

import { useEffect, useMemo, useState } from 'react'

import { errorLabel, formatDateTime, nextRunView, taskLabel } from '../shared/format.js'
import { useAsync, useConfirm, useNow } from '../shared/hooks.js'
import { Button, Chip, ConfirmDialog, Empty, ErrorBar, Loading, Select, Table } from '../shared/ui.jsx'
import { runTaskWrite, hasRemoteMethod } from './actions.js'
import {
  SORT_KEYS,
  STATUS_VALUES,
  TRIGGER_TYPES,
  confirmKeyForAction,
  confirmTarget,
  filterSortTasks,
  openFailureKey,
} from './model.js'

/**
 * @param {{
 *   store: any,
 *   remote: Record<string, (request?: any) => Promise<any>>,
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale: 'zh' | 'en',
 *   sessionId?: string | null,
 *   sessionLabel?: string | null,
 *   includeGlobal?: boolean,
 *   hideToolbarCreate?: boolean,
 *   onCreateTask?: () => void,
 *   openTaskDetail?: (options: { scope: string, sessionId: string | null, taskId: string }) => void,
 * }} props
 */
export function TasksTab({
  store,
  remote,
  snapshot,
  t,
  locale,
  sessionId = null,
  sessionLabel = null,
  includeGlobal = true,
  hideToolbarCreate = false,
  onCreateTask = undefined,
  openTaskDetail = undefined,
}) {
  const now = useNow(30000)
  const confirmation = useConfirm()
  const [filters, setFilters] = useState({ types: [], status: 'all', query: '', sort: 'nextAt' })
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const scope = snapshot?.scope === 'session' ? 'session' : 'global'
  const remoteReady = hasRemoteMethod(remote, 'catalog')
  const scopeSessionId = scope === 'session'
    ? (snapshot?.sessionId ?? sessionId ?? null)
    : null
  const canUseSessionScope = scope === 'session' && typeof scopeSessionId === 'string' && scopeSessionId !== ''

  const request = useMemo(() => {
    if (canUseSessionScope) {
      return { scope: 'session', sessionId: scopeSessionId, includeGlobal }
    }
    return { scope: 'global' }
  }, [canUseSessionScope, scopeSessionId, includeGlobal])

  const requestKey = `${scope}:${scopeSessionId ?? ''}:${includeGlobal === false ? 'own' : 'all'}`
  const revision = typeof snapshot?.revision === 'number' ? snapshot.revision : 0
  const refreshEpoch = typeof snapshot?.refreshEpoch === 'number' ? snapshot.refreshEpoch : 0
  const catalogState = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, 'catalog')) return null
      return { key: requestKey, value: await remote.catalog(request) }
    },
    [remote, request, requestKey, revision, refreshEpoch, reload],
    { initial: null },
  )

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  // `remote` is optional on the manager page (preview/standalone rendering):
  // render a placeholder instead of crashing on `undefined.catalog`. All hooks
  // above run unconditionally, so the early return is safe.
  if (!remoteReady) {
    return (
      <Empty
        title={t('tasks.unavailableTitle')}
        description={t('tasks.unavailableDescription')}
      />
    )
  }

  // `useAsync` keeps the previous payload while a new request is in flight;
  // only accept a payload produced for the current scope/session key.
  const catalog = catalogState.data !== null && catalogState.data?.key === requestKey
    ? catalogState.data.value
    : null
  const items = Array.isArray(catalog?.items) ? catalog.items : []
  const visible = filterSortTasks(items, filters)
  const loading = catalog === null && catalogState.status !== 'error'

  /** @param {Record<string, any>} task @returns {{ scope: 'session' | 'global', sessionId: string | null, taskId: string }} */
  function targetOf(task) {
    if (typeof task.sessionId !== 'string' || task.sessionId === '') {
      return { scope: 'global', sessionId: null, taskId: task.taskId }
    }
    return { scope: 'session', sessionId: task.sessionId, taskId: task.taskId }
  }

  /** @param {Record<string, any>} task @param {string} key */
  async function perform(task, key) {
    if (busyId !== null) return
    setBusyId(task.taskId)
    setError(null)
    try {
      const target = targetOf(task)
      const confirmParams = {
        name: taskLabel(task),
        target: confirmTarget(target.scope, target.sessionId, t, sessionLabel),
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
              request: { ...target, available: task.available !== true },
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
        setNotice(t(key === 'delete' ? 'tasks.deleted' : key === 'toggle' ? 'tasks.toggled' : 'tasks.runQueued'))
        // `runTaskWrite` already bumped `refreshEpoch`; `reload` is kept as a
        // local fallback for a store-less render (the useAsync request
        // sequence discards whichever response is stale).
        setReload((value) => value + 1)
      } else if (outcome.cancelled !== true) {
        setError(outcome.error)
      }
    } finally {
      setBusyId(null)
    }
  }

  function toggleType(type) {
    setFilters((previous) => {
      const types = previous.types.includes(type)
        ? previous.types.filter((candidate) => candidate !== type)
        : [...previous.types, type]
      return { ...previous, types }
    })
  }

  function clearFilters() {
    setFilters({ types: [], status: 'all', query: '', sort: 'nextAt' })
  }

  function openDetail(task) {
    const target = targetOf(task)
    const failure = openFailureKey(openTaskDetail?.(target))
    if (failure !== null) setNotice(t(failure))
  }

  const statusOptions = STATUS_VALUES.map((value) => ({
    value,
    label: t(`tasks.status.${value}`),
  }))
  const sortOptions = SORT_KEYS.map((value) => ({
    value,
    label: t(`tasks.sort.${value}`),
  }))

  const columns = [
    {
      key: 'status',
      title: t('tasks.col.status'),
      width: '84px',
      render: (task) => (
        <span className="dsh-trigger-status-cell">
          <span
            className={`dsh-trigger-dot${task.available === true ? ' is-on' : ''}`}
            aria-hidden="true"
          />
          <Chip tone={task.available === true ? 'default' : 'muted'}>
            {t(task.available === true ? 'tasks.status.available' : 'tasks.status.paused')}
          </Chip>
        </span>
      ),
    },
    {
      key: 'name',
      title: t('tasks.col.name'),
      render: (task) => (
        <span className="dsh-trigger-task-name">
          {openTaskDetail === undefined ? (
            <span className="dsh-trigger-task-name-text">{taskLabel(task)}</span>
          ) : (
            <button
              type="button"
              className="dsh-trigger-link dsh-trigger-task-name-text"
              onClick={(event) => {
                event.stopPropagation()
                openDetail(task)
              }}
            >
              {taskLabel(task)}
            </button>
          )}
          {typeof task.sessionId === 'string' && task.sessionId !== '' ? null : (
            <Chip tone="muted">{t('tasks.globalBadge')}</Chip>
          )}
        </span>
      ),
    },
    {
      key: 'type',
      title: t('tasks.col.type'),
      width: '110px',
      render: (task) => <Chip>{t(`triggerType.${task.triggerType}`)}</Chip>,
    },
    {
      key: 'next',
      title: t('tasks.col.next'),
      width: '140px',
      render: (task) => {
        const view = nextRunView(task, now, t)
        return (
          <span
            className={`dsh-trigger-row-time${view.expired ? ' is-expired' : ''}`}
            title={view.title ?? (task.nextApproximate === true ? t('tasks.approxHint') : undefined)}
          >
            {view.label}
          </span>
        )
      },
    },
    {
      key: 'version',
      title: t('tasks.col.version'),
      width: '64px',
      render: (task) => <span className="dsh-trigger-row-meta">{`v${task.version ?? 0}`}</span>,
    },
    {
      key: 'lastRun',
      title: t('tasks.col.lastRun'),
      width: '150px',
      render: (task) => (
        <span className="dsh-trigger-row-meta">
          {typeof task.state?.lastActionTime === 'number'
            ? formatDateTime(task.state.lastActionTime, locale)
            : t('common.none')}
        </span>
      ),
    },
    {
      key: 'actions',
      title: t('tasks.col.actions'),
      width: '220px',
      render: (task) => (
        <span
          className="dsh-trigger-task-actions"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            variant="quiet"
            disabled={busyId !== null}
            onClick={() => { void perform(task, 'toggle') }}
          >
            {t(task.available === true ? 'tasks.action.pause' : 'tasks.action.enable')}
          </Button>
          <Button
            variant="quiet"
            disabled={busyId !== null || task.available !== true}
            onClick={() => { void perform(task, 'run') }}
          >
            {t('tasks.action.run')}
          </Button>
          <Button
            variant="quiet"
            className="dsh-trigger-btn-danger"
            disabled={busyId !== null}
            onClick={() => { void perform(task, 'delete') }}
          >
            {t('tasks.action.delete')}
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div className="dsh-trigger-tasks">
      <div className="dsh-trigger-toolbar">
        <div className="dsh-trigger-toolbar-group">
          <div className="dsh-trigger-type-filter" role="group" aria-label={t('tasks.typeFilter')}>
            {TRIGGER_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                className="dsh-trigger-filter-btn"
                aria-pressed={filters.types.includes(type)}
                onClick={() => toggleType(type)}
              >
                {t(`triggerType.${type}`)}
              </button>
            ))}
          </div>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('tasks.statusFilter')}</span>
            <Select
              aria-label={t('tasks.statusFilter')}
              value={filters.status}
              options={statusOptions}
              onChange={(event) => setFilters((previous) => ({ ...previous, status: event.target.value }))}
            />
          </label>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('tasks.sort')}</span>
            <Select
              aria-label={t('tasks.sort')}
              value={filters.sort}
              options={sortOptions}
              onChange={(event) => setFilters((previous) => ({ ...previous, sort: event.target.value }))}
            />
          </label>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('tasks.search')}</span>
            <input
              type="search"
              className="dsh-trigger-input dsh-trigger-search"
              aria-label={t('tasks.search')}
              placeholder={t('tasks.searchPlaceholder')}
              value={filters.query}
              onChange={(event) => setFilters((previous) => ({ ...previous, query: event.target.value }))}
            />
          </label>
        </div>
        <div className="dsh-trigger-toolbar-group">
          <span className="dsh-trigger-footnote">{t('tasks.count', { count: visible.length })}</span>
          {onCreateTask === undefined || hideToolbarCreate ? null : (
            <Button variant="primary" onClick={onCreateTask}>{t('tasks.new')}</Button>
          )}
        </div>
      </div>

      {error === null ? null : (
        <ErrorBar
          error={error}
          label={errorLabel(t, error.code)}
          onRetry={() => setReload((value) => value + 1)}
          retryLabel={t('common.retry')}
        />
      )}
      {notice === null ? null : <p className="dsh-trigger-notice" role="status">{notice}</p>}
      {catalogState.status === 'error' ? (
        <ErrorBar
          error={catalogState.error}
          label={errorLabel(t, catalogState.error?.code)}
          onRetry={() => { void catalogState.reload() }}
          retryLabel={t('common.retry')}
        />
      ) : null}

      {loading ? (
        <Loading label={t('tasks.loading')} lines={4} />
      ) : catalogState.status === 'error' && catalog === null ? null : (
        <div className="dsh-trigger-table-wrap">
          <Table
            columns={columns}
            rows={visible}
            rowKey={(task) => task.taskId}
            onRowClick={openTaskDetail === undefined ? undefined : openDetail}
            empty={(
              <Empty
                title={items.length === 0 ? t('tasks.emptyTitle') : t('tasks.emptyFilteredTitle')}
                description={items.length === 0 ? t('tasks.emptyDescription') : t('tasks.emptyFilteredDescription')}
                action={items.length === 0
                  ? (onCreateTask === undefined ? null : (
                      <Button variant="primary" onClick={onCreateTask}>{t('tasks.emptyAction')}</Button>
                    ))
                  : (
                      <Button onClick={clearFilters}>{t('tasks.emptyFilteredAction')}</Button>
                    )}
              />
            )}
          />
        </div>
      )}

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
