/**
 * Pure formatting helpers (no React, no DOM).
 *
 * All user-visible strings that need translation go through the injected `t`;
 * month/weekday names used by `formatDateTime`/`formatMonthTitle` are the two
 * locales this plugin ships (zh/en).
 */

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

const EN_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]
const EN_MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const DASH = '—'

/**
 * @param {unknown} value
 * @returns {Date | null}
 */
function validDate(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * @param {number} value
 * @returns {string}
 */
function pad2(value) {
  return String(value).padStart(2, '0')
}

/**
 * Local date-time (`YYYY-MM-DD HH:mm` in zh, `Mon D, YYYY HH:mm` in en).
 *
 * @param {number} ms - epoch milliseconds.
 * @param {'zh' | 'en'} [locale]
 * @returns {string}
 */
export function formatDateTime(ms, locale = 'zh') {
  const date = validDate(ms)
  if (date === null) return DASH
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  if (locale === 'en') {
    return `${EN_MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${time}`
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}`
}

/**
 * Local time of day (`HH:mm`) for calendar chips.
 *
 * @param {number} ms - epoch milliseconds.
 * @returns {string} `HH:mm`, or the dash placeholder for invalid input.
 */
export function formatTime(ms) {
  const date = validDate(ms)
  if (date === null) return DASH
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/**
 * Local month title (`2026 年 11 月` / `November 2026`).
 *
 * @param {number} year
 * @param {number} month - 0-based.
 * @param {'zh' | 'en'} [locale]
 * @returns {string}
 */
export function formatMonthTitle(year, month, locale = 'zh') {
  if (locale === 'en') return `${EN_MONTHS_LONG[month] ?? ''} ${year}`
  return `${year} 年 ${month + 1} 月`
}

/**
 * @param {Date} date
 * @returns {number} UTC day number for a local calendar date.
 */
function dayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
}

/**
 * Human relative time ("3 分钟后", "2 小时前", "昨天").
 *
 * @param {number} ms - target epoch milliseconds.
 * @param {number} now - reference epoch milliseconds.
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {string}
 */
export function formatRelative(ms, now, t) {
  const target = validDate(ms)
  const reference = validDate(now)
  if (target === null || reference === null) return t('common.none')
  const delta = ms - now
  const abs = Math.abs(delta)
  if (abs < MINUTE_MS) return t('time.justNow')

  const days = Math.round((dayNumber(target) - dayNumber(reference)) / DAY_MS)
  if (days === 1) return t('time.tomorrow')
  if (days === -1) return t('time.yesterday')

  if (abs < HOUR_MS) {
    const count = Math.max(1, Math.round(abs / MINUTE_MS))
    return delta < 0 ? t('time.minutesAgo', { count }) : t('time.inMinutes', { count })
  }
  if (abs < DAY_MS) {
    const count = Math.max(1, Math.round(abs / HOUR_MS))
    return delta < 0 ? t('time.hoursAgo', { count }) : t('time.inHours', { count })
  }
  const count = Math.max(2, Math.round(abs / DAY_MS))
  return delta < 0 ? t('time.daysAgo', { count }) : t('time.inDays', { count })
}

/**
 * Compact duration with the two largest units ("1d 1h", "1m 30s").
 *
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '0s'
  const units = [
    ['d', DAY_MS],
    ['h', HOUR_MS],
    ['m', MINUTE_MS],
    ['s', 1000],
  ]
  let remaining = Math.floor(ms / 1000) * 1000
  /** @type {string[]} */
  const parts = []
  for (const [label, size] of units) {
    if (parts.length === 2) break
    const value = Math.floor(remaining / size)
    if (value > 0) {
      parts.push(`${value}${label}`)
      remaining -= value * size
    }
  }
  return parts.length === 0 ? '0s' : parts.join(' ')
}

/**
 * Group thousands for counters.
 *
 * @param {number | null | undefined} value
 * @param {'zh' | 'en'} [locale]
 * @returns {string}
 */
export function formatCount(value, locale = 'zh') {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'zh-CN').format(number)
}

/**
 * Simple 5-field cron description; complex expressions are returned as-is.
 *
 * @param {string} expression
 * @param {'zh' | 'en'} [locale]
 * @returns {string}
 */
export function formatCron(expression, locale = 'zh') {
  if (typeof expression !== 'string') return ''
  const source = expression.trim()
  const fields = source.split(/\s+/)
  if (fields.length !== 5) return source
  const [minute, hour, day, month, weekday] = fields
  const zh = locale !== 'en'
  const everyMinute = /^\*\/(\d+)$/.exec(minute)
  if (everyMinute !== null && hour === '*' && day === '*' && month === '*' && weekday === '*') {
    return zh ? `每 ${Number(everyMinute[1])} 分钟` : `every ${Number(everyMinute[1])} min`
  }
  if (source === '* * * * *') return zh ? '每分钟' : 'every minute'
  if (source === '0 * * * *') return zh ? '每小时整点' : 'hourly'
  const isNumber = (field) => /^\d{1,2}$/.test(field)
  if (isNumber(minute) && isNumber(hour) && day === '*' && month === '*') {
    const time = `${pad2(Number(hour))}:${pad2(Number(minute))}`
    if (weekday === '*') return zh ? `每天 ${time}` : `daily ${time}`
    if (weekday === '1-5') return zh ? `工作日 ${time}` : `weekdays ${time}`
    if (weekday === '0,6' || weekday === '6,0') return zh ? `周末 ${time}` : `weekends ${time}`
  }
  return source
}

/**
 * "Next run" label with the approximate marker (contract §10).
 *
 * @param {{ nextAt: number | null | undefined, nextApproximate?: boolean }} entry
 * @param {number} now
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {string}
 */
export function nextRunLabel(entry, now, t) {
  if (entry === null || entry === undefined) return DASH
  const nextAt = /** @type {{ nextAt?: unknown }} */ (entry).nextAt
  if (typeof nextAt !== 'number' || !Number.isFinite(nextAt)) return DASH
  const label = formatRelative(nextAt, now, t)
  return /** @type {{ nextApproximate?: boolean }} */ (entry).nextApproximate === true
    ? `~${label}`
    : label
}

/**
 * Next-run presentation for one task row.
 *
 * A one-shot `at` task whose time already passed is not rescheduled by the
 * Host (startup deliberately keeps the config but does not back-fill missed
 * occurrences), so `nextAt` stays null forever. Show that explicitly instead
 * of the generic dash; other null-next cases (event/variable triggers, paused
 * tasks) keep the dash.
 *
 * @param {{ nextAt?: unknown, nextApproximate?: boolean, triggerType?: string, available?: boolean } | null | undefined} entry
 * @param {number} now
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {{ label: string, expired: boolean, title?: string }}
 */
export function nextRunView(entry, now, t) {
  const label = nextRunLabel(entry, now, t)
  if (label !== DASH) return { label, expired: false }
  if (
    entry !== null
    && entry !== undefined
    && entry.triggerType === 'at'
    && entry.available !== false
  ) {
    return {
      label: t('tasks.nextRunExpired'),
      expired: true,
      title: t('tasks.nextRunExpiredHint'),
    }
  }
  return { label, expired: false }
}

/**
 * Localized label for a Remote error code, falling back to `error.unknown`.
 *
 * @param {(key: string) => string} t
 * @param {string | undefined | null} code
 * @returns {string}
 */
export function errorLabel(t, code) {
  const key = `error.${code ?? 'unknown'}`
  const text = t(key)
  return text === key ? t('error.unknown') : text
}

/**
 * Task display label: explicit name, else the first 8 characters of the id.
 *
 * @param {{ name?: string | null, taskId?: string } | null | undefined} task
 * @returns {string}
 */
export function taskLabel(task) {
  if (task === null || task === undefined) return ''
  if (typeof task.name === 'string' && task.name !== '') return task.name
  if (typeof task.taskId === 'string') return task.taskId.slice(0, 8)
  return ''
}

/**
 * Session label: first 8 characters (contract §10).
 *
 * @param {string | null | undefined} sessionId
 * @returns {string}
 */
export function sessionLabel(sessionId) {
  return typeof sessionId === 'string' ? sessionId.slice(0, 8) : ''
}
