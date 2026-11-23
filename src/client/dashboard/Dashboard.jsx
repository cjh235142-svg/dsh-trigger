/**
 * Dashboard tab: scope is owned by the manager page; this component renders the
 * month/week calendar plus the delayed/next-run/statistics widgets.
 */

import { useEffect, useMemo, useState } from 'react'

import { addDays, addMonths, monthRange, occurrencesToCells, weekRange } from '../shared/calendar.js'
import { errorLabel, formatDateTime } from '../shared/format.js'
import { useNow } from '../shared/hooks.js'
import {
  Button,
  CalendarIcon,
  Card,
  Chip,
  Dialog,
  Empty,
  ErrorBar,
  Loading,
} from '../shared/ui.jsx'
import { CalendarView } from './CalendarView.jsx'
import { DelayCard, NextRunsCard, StatsCard } from './widgets.jsx'

/**
 * @param {{
 *   store: any,
 *   snapshot: any,
 *   t: Function,
 *   locale: 'zh' | 'en',
 *   scopeLabel?: string,
 *   onShowGlobal?: () => void,
 *   onCreateTask?: () => void,
 * }} props
 */
export function Dashboard({
  store,
  snapshot,
  t,
  locale,
  scopeLabel = undefined,
  onShowGlobal = undefined,
  onCreateTask = undefined,
}) {
  const now = useNow(30000)
  const [view, setView] = useState('month')
  const [cursor, setCursor] = useState(() => new Date(now))
  const [selectedDay, setSelectedDay] = useState(null)

  const range = useMemo(
    () => (view === 'month'
      ? monthRange(cursor.getFullYear(), cursor.getMonth(), 1)
      : weekRange(cursor, 1)),
    [view, cursor],
  )

  useEffect(() => {
    store.setRange(range)
  }, [store, range.from, range.to])

  const dashboard = snapshot.dashboard
  const occurrences = dashboard?.occurrences ?? []
  const buckets = useMemo(
    () => occurrencesToCells(occurrences, null, { maxPerCell: view === 'month' ? 3 : 50 }),
    [occurrences, view],
  )

  if (dashboard === null || dashboard === undefined) {
    return (
      <>
        {snapshot.status === 'error' && snapshot.error !== null ? (
          <ErrorBar
            error={snapshot.error}
            label={errorLabel(t, snapshot.error.code)}
            onRetry={() => store.refreshNow()}
            retryLabel={t('common.retry')}
          />
        ) : null}
        <Card>
          <Loading label={t('loading.dashboard')} lines={5} />
        </Card>
      </>
    )
  }

  const stats = dashboard.stats
  const isEmpty = (stats?.total ?? 0) === 0
  const dayTitle = selectedDay === null ? '' : formatDateTime(selectedDay.date.getTime(), locale)

  return (
    <>
      <div className="dsh-trigger-scope-banner" data-trigger-scope-banner={snapshot.scope}>
        <Chip tone="muted">{scopeLabel ?? t('scope.label')}</Chip>
        {snapshot.scope === 'session' && onShowGlobal !== undefined ? (
          <Button variant="link" onClick={onShowGlobal}>{t('scope.openGlobal')}</Button>
        ) : null}
      </div>

      {snapshot.error === null ? null : (
        <ErrorBar
          error={snapshot.error}
          label={errorLabel(t, snapshot.error.code)}
          onRetry={() => store.refreshNow()}
          retryLabel={t('common.retry')}
        />
      )}

      {isEmpty ? (
        <Card>
          <Empty
            icon={<CalendarIcon size={40} />}
            title={t(snapshot.scope === 'session' ? 'dashboard.emptyTitleSession' : 'dashboard.emptyTitleGlobal')}
            description={t(snapshot.scope === 'session' ? 'dashboard.emptyDescriptionSession' : 'dashboard.emptyDescriptionGlobal')}
            action={onCreateTask === undefined ? null : (
              <Button variant="primary" onClick={onCreateTask}>{t('dashboard.emptyAction')}</Button>
            )}
          />
        </Card>
      ) : null}

      <div className="dsh-trigger-dashboard">
        <div className="dsh-trigger-dashboard-main">
          <Card>
            <CalendarView
              view={view}
              cursor={cursor}
              buckets={buckets}
              now={now}
              t={t}
              locale={locale}
              onViewChange={setView}
              onCursorChange={setCursor}
              onSelectDay={setSelectedDay}
            />
          </Card>
          <p className="dsh-trigger-footnote">{t('dashboard.hint')}</p>
          {snapshot.consecutiveErrors > 3 ? (
            <p className="dsh-trigger-footnote" role="status">{t('dashboard.pollDegraded')}</p>
          ) : null}
        </div>
        <div className="dsh-trigger-dashboard-side">
          <DelayCard items={dashboard.delays ?? []} now={now} t={t} locale={locale} />
          <NextRunsCard items={dashboard.nextRuns ?? []} now={now} t={t} locale={locale} />
          <StatsCard stats={stats} t={t} locale={locale} />
        </div>
      </div>

      <Dialog
        open={selectedDay !== null}
        title={t('calendar.dayTitle', { date: dayTitle })}
        onClose={() => setSelectedDay(null)}
        closeLabel={t('dialog.close')}
      >
        {selectedDay === null || selectedDay.bucket === null ? (
          <Empty icon={<CalendarIcon size={28} />} title={t('calendar.dayEmpty')} />
        ) : (
          <ul className="dsh-trigger-list">
            {selectedDay.bucket.items.map((item) => (
              <li key={`${item.taskId}:${item.at}`} className="dsh-trigger-list-row">
                <span className="dsh-trigger-row-main">
                  <span className="dsh-trigger-row-name">
                    {item.approximate === true ? '~' : ''}
                    {typeof item.name === 'string' && item.name !== '' ? item.name : String(item.taskId).slice(0, 8)}
                  </span>
                  <span className="dsh-trigger-row-meta">
                    <Chip tone="muted">{t(`triggerType.${item.triggerType}`)}</Chip>
                    {item.approximate === true ? (
                      <Chip title={t('common.approximateHint')}>{t('common.approximate')}</Chip>
                    ) : null}
                  </span>
                </span>
                <span className="dsh-trigger-row-time">{formatDateTime(item.at, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </>
  )
}

/** Re-exported for tests/future routing without importing the component tree. */
export { addDays, addMonths }
