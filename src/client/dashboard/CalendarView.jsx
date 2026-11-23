/**
 * Month / week calendar built from `occurrences` data.
 *
 * Grid math lives in `shared/calendar.js`; this component only renders and
 * reports the selected day (the dashboard opens the day dialog).
 */

import { addDays, addMonths, dayKey, isSameDay, monthGrid, weekGrid } from '../shared/calendar.js'
import { formatMonthTitle, formatTime } from '../shared/format.js'
import { Button, ChevronLeftIcon, ChevronRightIcon } from '../shared/ui.jsx'

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/**
 * @param {{
 *   view: 'month' | 'week',
 *   cursor: Date,
 *   buckets: Map<string, any>,
 *   now: number,
 *   t: Function,
 *   locale: 'zh' | 'en',
 *   onViewChange: (view: 'month' | 'week') => void,
 *   onCursorChange: (date: Date) => void,
 *   onSelectDay: (day: { date: Date, key: string, bucket: any }) => void,
 *   selectedKey?: string,
 * }} props
 */
export function CalendarView({
  view,
  cursor,
  buckets,
  now,
  t,
  locale,
  onViewChange,
  onCursorChange,
  onSelectDay,
  selectedKey = undefined,
}) {
  const today = new Date(now)
  const month = view === 'month'

  function shift(direction) {
    onCursorChange(month ? addMonths(cursor, direction) : addDays(cursor, direction * 7))
  }

  function select(date) {
    const key = dayKey(date)
    onSelectDay({ date, key, bucket: buckets.get(key) ?? null })
  }

  function renderChips(bucket) {
    if (bucket === null || bucket === undefined) return null
    return (
      <>
        {bucket.items.map((item) => (
          <span
            key={`${item.taskId}:${item.at}`}
            className={`dsh-trigger-cal-chip${item.approximate === true ? ' is-approx' : ''}`}
            title={item.approximate === true ? t('common.approximateHint') : undefined}
          >
            <span className="dsh-trigger-cal-chip-time">{formatTime(item.at)}</span>
            <span className="dsh-trigger-cal-chip-name">
              {item.approximate === true ? '~' : ''}
              {typeof item.name === 'string' && item.name !== '' ? item.name : String(item.taskId).slice(0, 8)}
            </span>
          </span>
        ))}
        {bucket.overflow > 0 ? (
          <span className="dsh-trigger-cal-more">{t('common.more', { count: bucket.overflow })}</span>
        ) : null}
      </>
    )
  }

  const label = month
    ? formatMonthTitle(cursor.getFullYear(), cursor.getMonth(), locale)
    : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`

  return (
    <div className="dsh-trigger-calendar">
      <div className="dsh-trigger-cal-head">
        <h3 className="dsh-trigger-cal-title">{label}</h3>
        <div className="dsh-trigger-cal-controls">
          <Button variant="icon" aria-label={t('calendar.prev')} onClick={() => shift(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="quiet" onClick={() => onCursorChange(new Date(now))}>
            {t('common.today')}
          </Button>
          <Button variant="icon" aria-label={t('calendar.next')} onClick={() => shift(1)}>
            <ChevronRightIcon />
          </Button>
          <div className="dsh-trigger-seg" role="group" aria-label={t('calendar.month')}>
            <button
              type="button"
              className="dsh-trigger-seg-btn"
              aria-pressed={month}
              onClick={() => onViewChange('month')}
            >
              {t('calendar.month')}
            </button>
            <button
              type="button"
              className="dsh-trigger-seg-btn"
              aria-pressed={!month}
              onClick={() => onViewChange('week')}
            >
              {t('calendar.week')}
            </button>
          </div>
        </div>
      </div>

      {month ? (
        <>
          <div className="dsh-trigger-cal-weekdays" aria-hidden="true">
            {WEEKDAY_KEYS.map((key) => (
              <span key={key}>{t(`calendar.weekday.${key}`)}</span>
            ))}
          </div>
          <div className="dsh-trigger-cal-grid">
            {monthGrid(cursor.getFullYear(), cursor.getMonth(), 1).map((date) => {
              const key = dayKey(date)
              const bucket = buckets.get(key) ?? null
              const outside = date.getMonth() !== cursor.getMonth()
              return (
                <button
                  key={key}
                  type="button"
                  className={[
                    'dsh-trigger-cal-cell',
                    outside ? 'is-outside' : '',
                    isSameDay(date, today) ? 'is-today' : '',
                    // Selected-day highlight used by the P9 inline day list
                    // (design §4.1); the callback signature is unchanged.
                    selectedKey !== undefined && selectedKey === key ? 'is-selected' : '',
                  ].filter(Boolean).join(' ')}
                  aria-current={selectedKey !== undefined && selectedKey === key ? 'date' : undefined}
                  aria-label={t('a11y.calendarCell', {
                    date: `${date.getMonth() + 1}/${date.getDate()}`,
                    count: bucket === null ? 0 : bucket.total,
                  })}
                  onClick={() => select(date)}
                >
                  <span className="dsh-trigger-cal-day">{date.getDate()}</span>
                  {renderChips(bucket)}
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="dsh-trigger-week">
          {weekGrid(cursor, 1).map((date) => {
            const key = dayKey(date)
            const bucket = buckets.get(key) ?? null
            return (
              <div
                key={key}
                className={[
                  'dsh-trigger-week-day',
                  isSameDay(date, today) ? 'is-today' : '',
                  selectedKey !== undefined && selectedKey === key ? 'is-selected' : '',
                ].filter(Boolean).join(' ')}
              >
                <button
                  type="button"
                  className="dsh-trigger-btn dsh-trigger-btn-quiet dsh-trigger-week-head"
                  onClick={() => select(date)}
                >
                  {t(`calendar.weekday.${WEEKDAY_KEYS[(date.getDay() + 6) % 7]}`)} {date.getMonth() + 1}/{date.getDate()}
                </button>
                {renderChips(bucket)}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
