/**
 * P5 records tab — execution history for the current scope.
 *
 * Scope follows the manager store snapshot. The first read is a pure Remote
 * `history` call (contract §4) and the Host owns ordering (`new → old`); the
 * tab only filters, pages with offset/limit and renders details. Every page
 * belongs to a "generation" whose `from`/`to` are frozen at creation, so
 * "load more" never drifts the time window (design D-P5-6). `revision` changes
 * open a new generation, refresh the first page and announce it instead of
 * silently inserting rows, because offset pagination cannot safely patch a
 * loaded page (design D-P5-9).
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import {
  errorLabel,
  formatDateTime,
  formatDuration,
  formatRelative,
  taskLabel,
} from '../shared/format.js'
import { useAsync, useNow } from '../shared/hooks.js'
import { normalizeRemoteError } from '../shared/remote.js'
import {
  Button,
  Chip,
  Dialog,
  Empty,
  ErrorBar,
  Input,
  Loading,
  Select,
  Table,
} from '../shared/ui.jsx'
import { hasRemoteMethod } from '../tasks/actions.js'
import { openFailureKey } from '../tasks/model.js'
import {
  DEFAULT_RECORD_FILTERS,
  RECORD_SOURCES,
  RECORD_SOURCE_KEYS,
  RUN_RESULTS,
  TIME_RANGES,
  TIME_RANGE_KEYS,
  basicRows,
  canApplyHistoryPage,
  createHistoryGeneration,
  createHistoryState,
  detailRows,
  formatDetailJson,
  hasActiveFilters,
  nextPage,
  recordIsSimulated,
  recordSummary,
  recordTaskTarget,
  reduceHistory,
  resultMeta,
} from './model.js'

/**
 * One grouped detail row's display value.
 *
 * @param {{ key: string, labelKey: string, value: any, kind: string }} row
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {'zh' | 'en'} locale
 * @returns {any}
 */
function detailValue(row, t, locale) {
  if (row.kind === 'time') return formatDateTime(row.value, locale)
  if (row.kind === 'duration') return formatDuration(row.value)
  if (row.kind === 'boolean') return t(row.value === true ? 'common.yes' : 'common.no')
  if (row.kind === 'source') return t(`records.source.${row.value}`)
  if (row.kind === 'reason') {
    const key = `records.reason.${row.value}`
    const text = t(key)
    return text === key ? row.value : text
  }
  if (row.kind === 'list') {
    return (
      <span className="dsh-trigger-records-list">
        {row.value.map((value, index) => (
          <Chip key={`${value}:${index}`} tone="muted">{value}</Chip>
        ))}
      </span>
    )
  }
  return String(row.value)
}

/**
 * @param {{
 *   remote?: Record<string, (request?: any) => Promise<any>>,
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale: 'zh' | 'en',
 *   sessionId?: string | null,
 *   openTaskDetail?: (options: { scope: string, sessionId: string | null, taskId: string }) => boolean | void,
 * }} props
 */
export function RecordsTab({
  remote = undefined,
  snapshot = undefined,
  t,
  locale,
  sessionId = null,
  openTaskDetail = undefined,
  initialTaskId = null,
}) {
  const now = useNow(30000)
  const remoteReady = hasRemoteMethod(remote, 'history')
  const scope = snapshot?.scope === 'session' ? 'session' : 'global'
  const scopeSessionId = scope === 'session'
    ? (snapshot?.sessionId ?? sessionId ?? null)
    : null
  const scopeInfo = scope === 'session' && typeof scopeSessionId === 'string' && scopeSessionId !== ''
    ? { kind: 'session', sessionId: scopeSessionId }
    : { kind: 'global', sessionId: null }
  const scopeKey = `${scopeInfo.kind}:${scopeInfo.sessionId ?? ''}`
  const revision = typeof snapshot?.revision === 'number' ? snapshot.revision : 0

  // Task filters are scope-bound: a task selected in one scope must not leak
  // into another (design D-P5-8). Deriving `filters` here resets `taskId` in
  // the very render that changes scope; the effect below commits the reset so
  // returning to a previously visited scope cannot resurrect it.
  const [filterState, setFilterState] = useState(() => ({
    scopeKey,
    values: {
      ...DEFAULT_RECORD_FILTERS,
      ...(typeof initialTaskId === 'string' && initialTaskId !== ''
        ? { taskId: initialTaskId }
        : {}),
    },
  }))
  const filters = filterState.scopeKey === scopeKey
    ? filterState.values
    : { ...filterState.values, taskId: '' }

  // `initialTaskId` is a one-shot navigation intent. The manager unmounts the
  // tab on switch, but the session panel keeps it mounted: apply the intent when
  // the prop arrives so 「触发记录」 also filters while already on this page.
  const appliedInitialTaskRef = useRef(null)
  useEffect(() => {
    if (typeof initialTaskId !== 'string' || initialTaskId === '') return
    if (appliedInitialTaskRef.current === initialTaskId) return
    appliedInitialTaskRef.current = initialTaskId
    setFilterState((previous) => ({
      scopeKey,
      values: {
        ...(previous.scopeKey === scopeKey ? previous.values : DEFAULT_RECORD_FILTERS),
        taskId: initialTaskId,
      },
    }))
  }, [initialTaskId, scopeKey])

  const [page, setPage] = useState(createHistoryState)
  const [firstPage, setFirstPage] = useState({ token: null, status: 'idle', error: null })
  const [retryToken, setRetryToken] = useState(0)
  const [loadMoreError, setLoadMoreError] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [notice, setNotice] = useState(null)
  const [selected, setSelected] = useState(null)

  // Holds the generation whose "load more" is in flight, so a stale request's
  // `finally` can never unlock a newer generation (and vice versa).
  const busyMore = useRef(null)
  const pageRef = useRef(page)
  pageRef.current = page
  const revisionRef = useRef(null)
  const previousScopeRef = useRef(scopeKey)

  const catalogRequest = useMemo(
    () => (scopeInfo.kind === 'session'
      // Session records only cover session tasks, so only offer those in the
      // task filter; global tasks are queried under the global scope instead.
      ? { scope: 'session', sessionId: scopeInfo.sessionId, includeGlobal: false }
      : { scope: 'global' }),
    [scopeInfo.kind, scopeInfo.sessionId],
  )
  const catalogState = useAsync(
    async () => {
      if (!hasRemoteMethod(remote, 'catalog')) return null
      return { key: scopeKey, value: await remote.catalog(catalogRequest) }
    },
    [remote, catalogRequest, scopeKey, revision],
    { initial: null },
  )

  const todayKey = new Date(now).toDateString()
  const filterKey = `${scopeKey}|${filters.taskId}|${filters.result}|${filters.range}|${filters.fromDate}|${filters.toDate}`

  // One generation per filter/scope/revision/retry/day. `Date.now()` is read
  // only when the memo recomputes, i.e. when a new generation is created; the
  // first page and every "load more" then reuse the frozen request.
  const generation = useMemo(
    () => createHistoryGeneration(filters, scopeInfo, Date.now()),
    // `filterKey` covers every filter field and the scope; the day key rolls a
    // relative window over at local midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterKey, revision, retryToken, todayKey],
  )
  const generationRef = useRef(generation)
  generationRef.current = generation

  // Commit the scope-bound task filter reset (see the derived `filters` above).
  useEffect(() => {
    if (previousScopeRef.current === scopeKey) return
    previousScopeRef.current = scopeKey
    setFilterState((previous) => ({
      scopeKey,
      values: { ...previous.values, taskId: '' },
    }))
  }, [scopeKey])

  // Opening a generation always starts from an empty page and clears any
  // load-more state: filter/scope changes, revision refreshes and manual
  // first-page retries all take this path.
  useEffect(() => {
    if (!remoteReady) return undefined
    busyMore.current = null
    setPage(createHistoryState())
    setLoadMoreError(null)
    setLoadingMore(false)
    if (!generation.ok) {
      setFirstPage({ token: generation, status: 'invalid', error: null })
      return undefined
    }
    setFirstPage({ token: generation, status: 'loading', error: null })
    let cancelled = false
    remote.history(generation.request).then(
      (result) => {
        if (cancelled || !canApplyHistoryPage(generation, generationRef.current, 0, 0)) return
        setPage((previous) => reduceHistory(previous, { type: 'replace', page: result }))
        setFirstPage({ token: generation, status: 'ready', error: null })
      },
      (error) => {
        if (cancelled || !canApplyHistoryPage(generation, generationRef.current, 0, 0)) return
        setFirstPage({ token: generation, status: 'error', error })
      },
    )
    return () => {
      cancelled = true
    }
  }, [generation, remote, remoteReady])

  // New records arrive through the store's revision poll. The generation above
  // refreshes the first page (replacing the loaded rows); announce it instead
  // of silently splicing rows into an offset-based page.
  useEffect(() => {
    if (revisionRef.current === null) {
      revisionRef.current = revision
      return
    }
    if (revisionRef.current === revision) return
    revisionRef.current = revision
    if (pageRef.current.records.length > 0) setNotice(t('history.newRecords'))
  }, [revision, t])

  useEffect(() => {
    if (notice === null) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const catalog = catalogState.data !== null && catalogState.data?.key === scopeKey
    ? catalogState.data.value
    : null
  // Defensive client-side filter: even if the Host ignores `includeGlobal`,
  // a session-scope task filter never offers another scope's tasks.
  const catalogItems = useMemo(() => {
    const items = Array.isArray(catalog?.items) ? catalog.items : []
    if (scopeInfo.kind !== 'session') return items
    return items.filter((item) => item?.sessionId === scopeInfo.sessionId)
  }, [catalog, scopeInfo.kind, scopeInfo.sessionId])
  const taskById = useMemo(
    () => new Map(catalogItems.map((item) => [item.taskId, item])),
    [catalogItems],
  )

  // Preview/standalone rendering: all hooks above run unconditionally.
  if (!remoteReady) {
    return (
      <Empty
        title={t('records.unavailableTitle')}
        description={t('records.unavailableDescription')}
      />
    )
  }

  const firstPageCurrent = firstPage.token === generation
  const validPage = generation.ok && firstPageCurrent && firstPage.status === 'ready'
  const records = validPage ? page.records : []
  const hasMore = validPage && page.hasMore === true
  const firstPageError = generation.ok && firstPageCurrent && firstPage.status === 'error'
  const loading = generation.ok && (!firstPageCurrent || firstPage.status === 'loading')
  const queryError = firstPageError
    ? normalizeRemoteError(firstPage.error)
    : null
  const catalogError = catalogState.status === 'error'
    ? normalizeRemoteError(catalogState.error)
    : null
  const activeFilters = hasActiveFilters(filters)

  /** @param {any} record */
  function openRecord(record) {
    setNotice(null)
    setSelected(record)
  }

  /**
   * @param {any} record
   * @param {any} task - catalog item, or null when the task is gone/not loaded.
   * @returns {boolean} whether the detail tab opened.
   */
  function openRecordTask(record, task) {
    if (typeof openTaskDetail !== 'function') return false
    if (catalog !== null && task === null) {
      setNotice(t('history.taskMissing'))
      return false
    }
    const target = recordTaskTarget(record, task, scopeInfo)
    const failure = openFailureKey(openTaskDetail(target))
    if (failure !== null) {
      setNotice(t(failure))
      return false
    }
    return true
  }

  function openSelectedTask() {
    if (selected === null) return
    const task = taskById.get(selected.taskId) ?? null
    if (openRecordTask(selected, task)) setSelected(null)
  }

  async function loadMore() {
    // "Load more" needs a settled first page of the *current* generation; a
    // first-page request still in flight must never be undercut by an append.
    if (!generation.ok || !validPage || busyMore.current === generation || page.hasMore !== true) {
      return
    }
    const source = generation
    const offset = page.offset
    const query = nextPage(source, offset)
    if (!query.ok) {
      setLoadMoreError({ code: query.error, message: '' })
      return
    }
    busyMore.current = source
    setLoadingMore(true)
    setLoadMoreError(null)
    try {
      const result = await remote.history(query.request)
      // Drop stale generations and refuse to append unless the request offset
      // still equals the loaded row count (a replacement may have raced us).
      setPage((previous) => (
        canApplyHistoryPage(source, generationRef.current, offset, previous.offset)
          ? reduceHistory(previous, { type: 'append', page: result })
          : previous
      ))
    } catch (error) {
      if (source === generationRef.current) setLoadMoreError(normalizeRemoteError(error))
    } finally {
      if (busyMore.current === source) {
        busyMore.current = null
        setLoadingMore(false)
      }
    }
  }

  async function copyDetail() {
    const text = formatDetailJson(selected?.detail)
    try {
      const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard
      if (clipboard === null || typeof clipboard.writeText !== 'function') {
        throw new Error('clipboard unavailable')
      }
      await clipboard.writeText(text)
      setNotice(t('records.copied'))
    } catch {
      setNotice(t('records.copyFailed'))
    }
  }

  function patchFilters(patch) {
    setFilterState((previous) => {
      const base = previous.scopeKey === scopeKey
        ? previous.values
        : { ...previous.values, taskId: '' }
      return { scopeKey, values: { ...base, ...patch } }
    })
  }

  function clearFilters() {
    setFilterState({ scopeKey, values: { ...DEFAULT_RECORD_FILTERS } })
  }

  /** Manual first-page retry: a new generation, i.e. a new `now`. */
  function retryFirstPage() {
    setRetryToken((value) => value + 1)
  }

  const sortedTasks = [...catalogItems].sort(
    (left, right) => taskLabel(left).localeCompare(taskLabel(right), locale),
  )
  const taskOptions = [{ value: '', label: t('records.filter.allTasks') }]
  if (filters.taskId !== '' && !sortedTasks.some((task) => task.taskId === filters.taskId)) {
    taskOptions.push({
      value: filters.taskId,
      label: t('records.filter.unknownTask', { id: filters.taskId.slice(0, 8) }),
    })
  }
  for (const task of sortedTasks) {
    taskOptions.push({ value: task.taskId, label: taskLabel(task) })
  }
  const resultOptions = [
    { value: 'all', label: t('result.all') },
    ...RUN_RESULTS.map((value) => ({ value, label: t(resultMeta(value).labelKey) })),
  ]
  const sourceOptions = RECORD_SOURCES.map((value) => ({
    value,
    label: t(RECORD_SOURCE_KEYS[value]),
  }))
  const timeOptions = TIME_RANGES.map((value) => ({
    value,
    label: t(TIME_RANGE_KEYS[value]),
  }))

  const columns = [
    {
      key: 'time',
      title: t('records.col.time'),
      width: '150px',
      render: (record) => (
        <span className="dsh-trigger-records-time">
          <span>{formatDateTime(record.time, locale)}</span>
          <span className="dsh-trigger-footnote">{formatRelative(record.time, now, t)}</span>
        </span>
      ),
    },
    {
      key: 'task',
      title: t('records.col.task'),
      render: (record) => {
        const task = taskById.get(record.taskId) ?? null
        // 记录里带任务名快照（E2E 需求 2）：任务被删后仍显示名字，而不是只有 id 前缀。
        const detail = record.detail !== null && typeof record.detail === 'object' ? record.detail : {}
        const snapshotName = typeof detail.taskName === 'string' && detail.taskName.trim() !== ''
          ? detail.taskName.trim()
          : null
        const label = task !== null
          ? taskLabel(task)
          : (snapshotName ?? taskLabel({ taskId: record.taskId }))
        return (
          <span className="dsh-trigger-task-name">
            {typeof openTaskDetail !== 'function' ? (
              <span className="dsh-trigger-task-name-text">{label}</span>
            ) : (
              <button
                type="button"
                className="dsh-trigger-link dsh-trigger-task-name-text"
                title={record.taskId}
                onClick={(event) => {
                  event.stopPropagation()
                  openRecordTask(record, task)
                }}
              >
                {label}
              </button>
            )}
            {task !== null || snapshotName !== null ? (
              <span className="dsh-trigger-row-meta">{record.taskId.slice(0, 8)}</span>
            ) : null}
          </span>
        )
      },
    },
    {
      key: 'result',
      title: t('records.col.result'),
      width: '132px',
      render: (record) => {
        const meta = resultMeta(record.result)
        return (
          <span className="dsh-trigger-records-result">
            <Chip tone={meta.tone}>{t(meta.labelKey)}</Chip>
            {recordIsSimulated(record) ? (
              <Chip tone="accent">{t('records.badge.simulated')}</Chip>
            ) : null}
          </span>
        )
      },
    },
    {
      key: 'summary',
      title: t('records.col.summary'),
      render: (record) => {
        const summary = recordSummary(record)
        return (
          <span className="dsh-trigger-records-summary" title={t(summary.key, summary.params)}>
            {t(summary.key, summary.params)}
          </span>
        )
      },
    },
  ]

  const selectedMeta = resultMeta(selected?.result)
  const selectedTask = selected === null ? null : (taskById.get(selected.taskId) ?? null)
  const selectedDeleted = selected !== null && catalog !== null && selectedTask === null
  const selectedBasics = selected === null ? [] : basicRows(selected)
  const selectedGroups = selected === null ? [] : detailRows(selected)
  const selectedTime = selected === null ? t('common.none') : formatDateTime(selected.time, locale)

  return (
    <div className="dsh-trigger-records">
      <div className="dsh-trigger-toolbar">
        <div className="dsh-trigger-toolbar-group">
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('records.filter.task')}</span>
            <Select
              aria-label={t('records.filter.task')}
              value={filters.taskId}
              options={taskOptions}
              onChange={(event) => patchFilters({ taskId: event.target.value })}
            />
          </label>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('records.filter.result')}</span>
            <Select
              aria-label={t('records.filter.result')}
              value={filters.result}
              options={resultOptions}
              onChange={(event) => patchFilters({ result: event.target.value })}
            />
          </label>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('records.filter.source')}</span>
            <Select
              aria-label={t('records.filter.source')}
              value={filters.source}
              options={sourceOptions}
              onChange={(event) => patchFilters({ source: event.target.value })}
            />
          </label>
          <label className="dsh-trigger-filter-labeled">
            <span className="dsh-trigger-filter-label">{t('records.filter.time')}</span>
            <Select
              aria-label={t('records.filter.time')}
              value={filters.range}
              options={timeOptions}
              onChange={(event) => patchFilters({ range: event.target.value })}
            />
          </label>
          {filters.range === 'custom' ? (
            <span className="dsh-trigger-records-dates">
              <Input
                type="date"
                aria-label={t('records.filter.fromDate')}
                value={filters.fromDate}
                onChange={(event) => patchFilters({ fromDate: event.target.value })}
              />
              <span className="dsh-trigger-footnote">{t('common.none')}</span>
              <Input
                type="date"
                aria-label={t('records.filter.toDate')}
                value={filters.toDate}
                onChange={(event) => patchFilters({ toDate: event.target.value })}
              />
            </span>
          ) : null}
          {activeFilters ? (
            <Button variant="quiet" onClick={clearFilters}>{t('records.filter.clear')}</Button>
          ) : null}
        </div>
        <div className="dsh-trigger-toolbar-group">
          <span className="dsh-trigger-footnote">{t('history.loaded', { count: records.length })}</span>
          {hasMore ? <span className="dsh-trigger-footnote">{t('history.hasMore')}</span> : null}
        </div>
      </div>

      {notice !== null && selected === null ? (
        <p className="dsh-trigger-notice" role="status">{notice}</p>
      ) : null}
      {queryError === null ? null : (
        <ErrorBar
          error={queryError}
          label={errorLabel(t, queryError.code)}
          onRetry={retryFirstPage}
          retryLabel={t('common.retry')}
        />
      )}
      {catalogError === null ? null : (
        <ErrorBar
          error={catalogError}
          label={errorLabel(t, catalogError.code)}
          onRetry={() => { void catalogState.reload() }}
          retryLabel={t('common.retry')}
        />
      )}
      {loadMoreError === null ? null : (
        <ErrorBar
          error={loadMoreError}
          label={errorLabel(t, loadMoreError.code)}
          onRetry={() => { void loadMore() }}
          retryLabel={t('common.retry')}
        />
      )}

      {generation.ok ? null : (
        <p className="dsh-trigger-field-error" role="alert">{t(generation.error)}</p>
      )}

      {!generation.ok ? null : loading ? (
        <Loading label={t('history.loading')} lines={4} />
      ) : (
        <div className="dsh-trigger-table-wrap">
          <Table
            columns={columns}
            rows={records}
            rowKey={(record, index) => `${record.taskId}:${record.time}:${index}`}
            onRowClick={openRecord}
            empty={loading || queryError !== null ? null : (
              <Empty
                title={activeFilters ? t('history.emptyFilteredTitle') : t('history.emptyTitle')}
                description={activeFilters
                  ? t('history.emptyFilteredDescription')
                  : t('history.emptyDescription')}
                action={activeFilters ? (
                  <Button onClick={clearFilters}>{t('records.filter.clear')}</Button>
                ) : null}
              />
            )}
          />
        </div>
      )}

      {hasMore ? (
        <div className="dsh-trigger-records-loadmore">
          <Button onClick={() => { void loadMore() }} disabled={loadingMore || loading}>
            {t(loadingMore ? 'history.loadingMore' : 'history.loadMore')}
          </Button>
        </div>
      ) : null}

      <Dialog
        open={selected !== null}
        title={t('records.detailTitle')}
        onClose={() => setSelected(null)}
        closeLabel={t('common.close')}
        className="dsh-trigger-dialog-records"
        footer={selected === null ? null : (
          <>
            {typeof openTaskDetail !== 'function' || selectedDeleted ? null : (
              <Button onClick={openSelectedTask}>{t('records.openTask')}</Button>
            )}
            <Button variant="primary" onClick={() => setSelected(null)}>{t('common.close')}</Button>
          </>
        )}
      >
        {selected === null ? null : (
          <div className="dsh-trigger-records-detail">
            {notice !== null ? <p className="dsh-trigger-notice" role="status">{notice}</p> : null}
            {selectedDeleted ? (
              <p className="dsh-trigger-notice" role="status">{t('history.taskDeleted')}</p>
            ) : null}
            <header className="dsh-trigger-records-detail-head">
              <div className="dsh-trigger-records-detail-title">
                <h4>{taskLabel(selectedTask ?? { taskId: selected.taskId })}</h4>
                <p className="dsh-trigger-footnote">{selected.taskId}</p>
                <p className="dsh-trigger-footnote">{selectedTime}</p>
              </div>
              <Chip tone={selectedMeta.tone}>{t(selectedMeta.labelKey)}</Chip>
            </header>

            {selectedBasics.length === 0 ? null : (
              <dl className="dsh-trigger-kv">
                {selectedBasics.map((row) => (
                  <div key={row.key} className="dsh-trigger-kv-row">
                    <dt>{t(row.labelKey)}</dt>
                    <dd>{detailValue(row, t, locale)}</dd>
                  </div>
                ))}
              </dl>
            )}

            {selectedGroups.map((group) => (
              <section key={group.key} className="dsh-trigger-detail-section">
                <h4>{t(group.labelKey)}</h4>
                <dl className="dsh-trigger-kv">
                  {group.rows.map((row) => (
                    <div key={row.key} className="dsh-trigger-kv-row">
                      <dt>{t(row.labelKey)}</dt>
                      <dd>{detailValue(row, t, locale)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}

            <section className="dsh-trigger-detail-section">
              <div className="dsh-trigger-records-json-head">
                <h4>{t('records.detail.json')}</h4>
                <Button variant="quiet" onClick={() => { void copyDetail() }}>
                  {t('records.copyJson')}
                </Button>
              </div>
              <pre className="dsh-trigger-code dsh-trigger-records-json">
                {formatDetailJson(selected.detail)}
              </pre>
            </section>
          </div>
        )}
      </Dialog>
    </div>
  )
}
