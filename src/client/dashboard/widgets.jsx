/**
 * Dashboard side widgets: delayed tasks, next runs and task statistics.
 */

import { Card, Chip, Empty } from '../shared/ui.jsx'
import { formatCount, formatDateTime, nextRunLabel, sessionLabel, taskLabel } from '../shared/format.js'
import { CalendarIcon, TriggerIcon } from '../shared/ui.jsx'

/**
 * @param {{ items: Array<any>, now: number, t: Function, locale: 'zh' | 'en', onSelect?: Function }} props
 */
export function DelayCard({
  items,
  now,
  t,
  locale,
  onSelect = undefined,
  titleKey = 'dashboard.delayTitle',
  emptyKey = 'dashboard.delayEmpty',
  footer = null,
}) {
  return (
    <Card title={t(titleKey)}>
      {items.length === 0 ? (
        <Empty icon={<TriggerIcon size={28} />} title={t(emptyKey)} />
      ) : (
        <ul className="dsh-trigger-list">
          {items.map((item) => (
            <li key={`${item.taskId}:${item.fireAt}`}>
              <div
                className="dsh-trigger-list-row"
                role={onSelect === undefined ? undefined : 'button'}
                tabIndex={onSelect === undefined ? undefined : 0}
                onClick={onSelect === undefined ? undefined : () => onSelect(item)}
                onKeyDown={onSelect === undefined ? undefined : (event) => {
                  if (event.key === 'Enter' || event.key === ' ') onSelect(item)
                }}
              >
                <span className="dsh-trigger-row-main">
                  <span className="dsh-trigger-row-name">{taskLabel(item)}</span>
                  {item.sessionId === null || item.sessionId === undefined ? null : (
                    <span className="dsh-trigger-row-meta">{t('widget.session')} · {sessionLabel(item.sessionId)}</span>
                  )}
                </span>
                <span className="dsh-trigger-row-time" title={formatDateTime(item.fireAt, locale)}>
                  {nextRunLabel({ nextAt: item.fireAt, nextApproximate: false }, now, t)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {footer === null ? null : <p className="dsh-trigger-card-sub">{footer}</p>}
    </Card>
  )
}

/**
 * @param {{
 *   items: Array<any>,
 *   now: number,
 *   t: Function,
 *   locale: 'zh' | 'en',
 *   onSelect?: Function,
 *   titleKey?: string,
 *   emptyKey?: string,
 *   footer?: any,
 * }} props
 */
export function NextRunsCard({
  items,
  now,
  t,
  locale,
  onSelect = undefined,
  titleKey = 'dashboard.nextTitle',
  emptyKey = 'dashboard.nextEmpty',
  footer = null,
}) {
  return (
    <Card title={t(titleKey)}>
      {items.length === 0 ? (
        <Empty icon={<CalendarIcon size={28} />} title={t(emptyKey)} />
      ) : (
        <ul className="dsh-trigger-list">
          {items.map((item) => (
            <li key={`${item.taskId}:${item.nextAt}`}>
              <div
                className="dsh-trigger-list-row"
                role={onSelect === undefined ? undefined : 'button'}
                tabIndex={onSelect === undefined ? undefined : 0}
                onClick={onSelect === undefined ? undefined : () => onSelect(item)}
                onKeyDown={onSelect === undefined ? undefined : (event) => {
                  if (event.key === 'Enter' || event.key === ' ') onSelect(item)
                }}
              >
                <span className="dsh-trigger-row-main">
                  <span className="dsh-trigger-row-name">{taskLabel(item)}</span>
                  <span className="dsh-trigger-row-meta">
                    <Chip tone="muted">{t(`triggerType.${item.triggerType}`)}</Chip>
                  </span>
                </span>
                <span className="dsh-trigger-row-time" title={formatDateTime(item.nextAt, locale)}>
                  {nextRunLabel(item, now, t)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {footer === null ? null : <p className="dsh-trigger-card-sub">{footer}</p>}
    </Card>
  )
}

/**
 * @param {{ stats: any, t: Function, locale: 'zh' | 'en' }} props
 */
export function StatsCard({ stats, t, locale }) {
  const entries = Object.entries(stats?.byTriggerType ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const cells = [
    ['stats.total', stats?.total],
    ['stats.active', stats?.active],
    ['stats.paused', stats?.paused],
    ['stats.sessions', stats?.sessions],
    ['stats.executedToday', stats?.executedToday],
    ['stats.executedTotal', stats?.executedTotal],
  ]
  return (
    <Card title={t('dashboard.statsTitle')}>
      <div className="dsh-trigger-stats">
        {cells.map(([key, value]) => (
          <div key={key} className="dsh-trigger-stat">
            <div className="dsh-trigger-stat-value">{formatCount(value, locale)}</div>
            <div className="dsh-trigger-stat-label">{t(key)}</div>
          </div>
        ))}
      </div>
      {entries.length === 0 ? null : (
        <>
          <div className="dsh-trigger-card-sub">{t('stats.byType')}</div>
          <div className="dsh-trigger-type-chips">
            {entries.map(([type, count]) => (
              <Chip key={type}>{t(`triggerType.${type}`)} · {formatCount(count, locale)}</Chip>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}
