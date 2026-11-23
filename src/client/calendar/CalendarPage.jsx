/**
 * P9 calendar page — shared by the global page (`scopeKind='global'`) and the
 * session right-sidebar panel (`scopeKind='session'`).
 *
 * 设计见《P9-全局与会话分离重构详细设计》§4.1/§6：
 * - 顶部：基础信息 + 创建按钮 + 刷新；主体：左列（日历 + delay/探针/时间触发器
 *   三块摘要）、右列（选中日期的触发器清单，内联，不再弹 Dialog）。
 * - 取数：`remote.catalog({ scope, sessionId, includeGlobal:false })` 供列表与三块
 *   摘要；delay 摘要另用 `snapshot.dashboard.delays`，日历数据用
 *   `snapshot.dashboard.occurrences`（可见范围通过 `store.setRange` 设置）。
 * - 点击日历条目/摘要/选中日条目 → `onOpenConfig({ taskId, scope, sessionId })`
 *   （原地配置弹窗，不导航）。
 * - 窄容器（<720px）降级为单列：日历 → 三块摘要 → 选中日清单。容器宽度用
 *   ResizeObserver 测量，因此侧边栏与全局页共用同一套逻辑。
 *
 * @module dsh-trigger/client/calendar
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { dayKey, occurrencesToCells } from '../shared/calendar.js'
import { errorLabel, formatDateTime } from '../shared/format.js'
import { useAsync, useNow } from '../shared/hooks.js'
import {
  Button,
  CalendarIcon,
  Card,
  Chip,
  Empty,
  ErrorBar,
  Loading,
  RefreshIcon,
} from '../shared/ui.jsx'
import { CalendarView } from '../dashboard/CalendarView.jsx'
import { DelayCard, NextRunsCard } from '../dashboard/widgets.jsx'
import {
  buildCalendarRequest,
  buildCalendarSummaries,
  calendarLayoutFor,
  calendarRequestKey,
  dayRangeFor,
  filterCalendarOccurrences,
  initialSelectedDay,
  selectedBucket,
  selectedDayItems,
} from './calendar-page-model.js'

/**
 * @param {{
 *   store: any,
 *   remote?: Record<string, (request?: any) => Promise<any>> | undefined,
 *   snapshot: any,
 *   t: (key: string, params?: Record<string, unknown>) => string,
 *   locale: 'zh' | 'en',
 *   scopeKind: 'global' | 'session',
 *   sessionId?: string | null,
 *   onOpenConfig?: (target: { taskId: string, scope: 'global' | 'session', sessionId: string | null }) => void,
 *   onCreateTask?: () => void,
 *   onOpenRecords?: (taskId?: string | null) => void,
 *   embedded?: boolean,
 * }} props
 */
export function CalendarPage({
  store,
  remote = undefined,
  snapshot,
  t,
  locale,
  scopeKind,
  sessionId = null,
  onOpenConfig = undefined,
  onCreateTask = undefined,
  onOpenRecords = undefined,
  embedded = false,
}) {
  const scope = scopeKind === 'session' ? 'session' : 'global'
  const scopeSessionId = scope === 'session' && typeof sessionId === 'string' && sessionId !== ''
    ? sessionId
    : null
  const request = useMemo(
    () => buildCalendarRequest({ scopeKind: scope, sessionId: scopeSessionId }),
    [scope, scopeSessionId],
  )
  const requestKey = calendarRequestKey(request)
  const now = useNow(30000)
  const [view, setView] = useState('month')
  const [cursor, setCursor] = useState(() => new Date(now))
  const [selected, setSelected] = useState(() => initialSelectedDay(now))
  const [reload, setReload] = useState(0)
  const [containerWidth, setContainerWidth] = useState(0)
  const rootRef = useRef(null)

  const revision = typeof snapshot?.revision === 'number' ? snapshot.revision : 0
  const refreshEpoch = typeof snapshot?.refreshEpoch === 'number' ? snapshot.refreshEpoch : 0

  // The calendar data comes from the store dashboard, which is range-bound; the
  // page owns the visible month/week range (design §4.1).
  const range = useMemo(() => dayRangeFor(view, cursor), [view, cursor])
  useEffect(() => {
    store?.setRange?.(range)
  }, [store, range.from, range.to])

  // Measure the page container instead of window.innerWidth: the same page
  // renders inside the (narrow) right sidebar and inside the global panel.
  useEffect(() => {
    const element = rootRef.current
    if (element === null || element === undefined || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 0
      setContainerWidth(width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Catalog rows back the three summaries and give list rows a display name;
  // the read is a pure Remote call, re-run when the Host revision or this
  // page's local refresh epoch changes (design §6).
  const catalogState = useAsync(
    async () => {
      if (typeof remote?.catalog !== 'function') return null
      return remote.catalog(request)
    },
    [remote, request, requestKey, revision, refreshEpoch, reload],
    { initial: null },
  )

  const dashboard = snapshot?.dashboard
  // P9: the Host dashboard reads only the requested scope (backend exact), so
  // the page renders the rows as-is; no client-side cross-scope filtering.
  const occurrences = Array.isArray(dashboard?.occurrences) ? dashboard.occurrences : []
  const delays = Array.isArray(dashboard?.delays) ? dashboard.delays : []
  const tasks = Array.isArray(catalogState.data?.items) ? catalogState.data.items : []
  // Day cells only show scheduled trigger points (`at/periodic/random/cron`);
  // probes, delays (`after`) and event triggers stay in the summary cards.
  const cellOccurrences = useMemo(() => filterCalendarOccurrences(occurrences), [occurrences])
  const buckets = useMemo(
    () => occurrencesToCells(cellOccurrences, null, { maxPerCell: view === 'month' ? 3 : 50 }),
    [cellOccurrences, view],
  )
  const summaries = useMemo(
    () => buildCalendarSummaries({ delays, tasks, stats: dashboard?.stats }),
    [delays, tasks, dashboard],
  )
  const selectedItems = selectedDayItems(selectedBucket(buckets, selected.key))
  const layout = calendarLayoutFor(containerWidth)
  // Summary cards: three per row when there is room, otherwise one per row —
  // never an orphan 2+1 row (P9 UX fix).
  const summaryColumns = containerWidth >= 480 ? 'is-three-cols' : 'is-one-col'
  const loading = dashboard === null || dashboard === undefined

  /** Open the in-place config dialog for one trigger row. */
  const openTask = (row) => {
    const taskId = typeof row?.taskId === 'string' ? row.taskId : ''
    if (taskId === '') return
    onOpenConfig?.({ taskId, scope, sessionId: scopeSessionId })
  }

  const refresh = () => {
    store?.refreshNow?.()
    setReload((value) => value + 1)
  }

  const selectDay = (day) => {
    setSelected({ date: day.date, key: typeof day.key === 'string' && day.key !== '' ? day.key : dayKey(day.date) })
  }

  const counters = summaries.counters
  const updatedAt = snapshot?.lastUpdated
  const catalogError = catalogState.status === 'error' ? catalogState.error : null

  return (
    <div
      ref={rootRef}
      className={`dsh-trigger-calendar-page is-${layout}`}
      data-trigger-calendar-page={scope}
      data-trigger-calendar-layout={layout}
    >
{embedded ? null : (
          <header className="dsh-trigger-calendar-header">
          <div className="dsh-trigger-calendar-heading">
            <h2 className="dsh-trigger-calendar-title">{t('tabs.calendar')}</h2>
            <div className="dsh-trigger-calendar-counters">
              <Chip>{`${t('stats.total')} ${counters.total}`}</Chip>
              <Chip>{`${t('stats.active')} ${counters.active}`}</Chip>
              <Chip>{`${t('stats.paused')} ${counters.paused}`}</Chip>
              {updatedAt === null || updatedAt === undefined ? null : (
                <span className="dsh-trigger-footnote">
                  {t('common.updatedAt', { time: formatDateTime(updatedAt, locale) })}
                </span>
              )}
            </div>
          </div>
          <div className="dsh-trigger-calendar-header-actions">
            {onOpenRecords === undefined ? null : (
              <Button variant="quiet" onClick={() => onOpenRecords?.(null)}>
                {t('sessionPanel.page.records')}
              </Button>
            )}
            <Button
              variant="default"
              aria-label={t('common.refresh')}
              title={t('common.refresh')}
              onClick={refresh}
            >
              <RefreshIcon />
              <span className="dsh-trigger-refresh-label">{t('common.refresh')}</span>
            </Button>
            {onCreateTask === undefined ? null : (
              <Button variant="primary" onClick={onCreateTask}>
                {t('tasks.new')}
              </Button>
            )}
          </div>
        </header>
      )}


      {snapshot?.status === 'error' && snapshot?.error !== null && snapshot?.error !== undefined ? (
        <ErrorBar
          error={snapshot.error}
          label={errorLabel(t, snapshot.error.code)}
          onRetry={refresh}
          retryLabel={t('common.retry')}
        />
      ) : null}
      {catalogError === null ? null : (
        <ErrorBar
          error={catalogError}
          label={errorLabel(t, catalogError.code)}
          onRetry={refresh}
          retryLabel={t('common.retry')}
        />
      )}

      {loading ? (
        <Card>
          <Loading label={t('loading.dashboard')} lines={5} />
        </Card>
      ) : (
        <div className="dsh-trigger-calendar-body">
          <div className="dsh-trigger-calendar-main">
            <Card>
              <CalendarView
                view={view}
                cursor={cursor}
                buckets={buckets}
                now={now}
                t={t}
                locale={locale}
                selectedKey={selected.key}
                onViewChange={setView}
                onCursorChange={setCursor}
                onSelectDay={selectDay}
              />
            </Card>
            <div className={`dsh-trigger-calendar-summaries ${summaryColumns}`}>
              <DelayCard
                items={summaries.delays.items}
                now={now}
                t={t}
                locale={locale}
                titleKey="calendar.delaySection"
                onSelect={openTask}
                footer={summaries.delays.total === 0 ? null : t('tasks.count', { count: summaries.delays.total })}
              />
              <NextRunsCard
                items={summaries.probes.items}
                now={now}
                t={t}
                locale={locale}
                titleKey="calendar.probesSection"
                onSelect={openTask}
                footer={summaries.probes.total === 0 ? null : t('calendar.probeCount', { count: summaries.probes.total })}
              />
              <NextRunsCard
                items={summaries.timeTriggers.items}
                now={now}
                t={t}
                locale={locale}
                titleKey="calendar.recentSection"
                onSelect={openTask}
              />
            </div>
          </div>
          <aside className="dsh-trigger-calendar-selected" data-trigger-selected-day={selected.key}>
            <Card title={t('calendar.selectedDayTitle', { date: selected.key })}>
              {selectedItems.length === 0 ? (
                <Empty icon={<CalendarIcon size={28} />} title={t('calendar.dayEmpty')} />
              ) : (
                <ul className="dsh-trigger-list">
                  {selectedItems.map((item) => (
                    <li key={`${item.taskId}:${item.at}`}>
                      <div
                        className="dsh-trigger-list-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => openTask(item)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') openTask(item)
                        }}
                      >
                        <span className="dsh-trigger-row-main">
                          <span className="dsh-trigger-row-name">
                            {item.approximate === true ? '~' : ''}
                            {typeof item.name === 'string' && item.name !== ''
                              ? item.name
                              : String(item.taskId ?? '').slice(0, 8)}
                          </span>
                          <span className="dsh-trigger-row-meta">
                            <Chip tone="muted">{t(`triggerType.${item.triggerType}`)}</Chip>
                            {item.approximate === true ? (
                              <Chip title={t('common.approximateHint')}>{t('common.approximate')}</Chip>
                            ) : null}
                          </span>
                        </span>
                        <span className="dsh-trigger-row-time">{formatDateTime(item.at, locale)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </aside>
        </div>
      )}
    </div>
  )
}
