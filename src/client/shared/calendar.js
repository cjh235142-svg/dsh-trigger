/**
 * Calendar grid and occurrence-bucketing helpers (pure, no DOM).
 *
 * All dates are local wall-clock (`new Date(y, m, d)`), so DST transitions do
 * not skip or duplicate a grid day. `month` follows the Date convention
 * (0 = January).
 */

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * @param {number} value
 * @returns {string}
 */
function pad2(value) {
  return String(value).padStart(2, '0')
}

/**
 * @param {Date} date
 * @returns {string} local `YYYY-MM-DD`
 */
export function dayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/**
 * @param {Date | number | null | undefined} value
 * @returns {Date | null}
 */
function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value)
  return null
}

/**
 * @param {Date | number} value
 * @returns {Date}
 */
export function startOfDay(value) {
  const date = toDate(value)
  if (date === null) return new Date(Number.NaN)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

/**
 * Add calendar days while keeping the local wall-clock time fixed.
 *
 * @param {Date | number} value
 * @param {number} days
 * @returns {Date}
 */
export function addDays(value, days) {
  const date = toDate(value)
  if (date === null) return new Date(Number.NaN)
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  )
}

/**
 * Add months and land on the first day of the shifted month (month navigation).
 *
 * @param {Date | number} value
 * @param {number} months
 * @returns {Date}
 */
export function addMonths(value, months) {
  const date = toDate(value)
  if (date === null) return new Date(Number.NaN)
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

/**
 * @param {Date | number | null | undefined} left
 * @param {Date | number | null | undefined} right
 * @returns {boolean}
 */
export function isSameDay(left, right) {
  const a = toDate(left)
  const b = toDate(right)
  if (a === null || b === null) return false
  return (
    a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate()
  )
}

/**
 * Six-week grid covering one month.
 *
 * @param {number} year
 * @param {number} month - 0-based month.
 * @param {number} [weekStartsOn] - 0 = Sunday, 1 = Monday (default).
 * @returns {Date[]} 42 local dates at midnight.
 */
export function monthGrid(year, month, weekStartsOn = 1) {
  const first = new Date(year, month, 1, 0, 0, 0, 0)
  const offset = (first.getDay() - weekStartsOn + 7) % 7
  const start = new Date(year, month, 1 - offset, 0, 0, 0, 0)
  /** @type {Date[]} */
  const cells = []
  for (let index = 0; index < 42; index += 1) {
    cells.push(addDays(start, index))
  }
  return cells
}

/**
 * One week of local days.
 *
 * @param {Date | number} value
 * @param {number} [weekStartsOn] - 0 = Sunday, 1 = Monday (default).
 * @returns {Date[]} 7 local dates at midnight.
 */
export function weekGrid(value, weekStartsOn = 1) {
  const date = toDate(value)
  if (date === null) return []
  const offset = (date.getDay() - weekStartsOn + 7) % 7
  const start = addDays(startOfDay(date), -offset)
  /** @type {Date[]} */
  const cells = []
  for (let index = 0; index < 7; index += 1) {
    cells.push(addDays(start, index))
  }
  return cells
}

/**
 * Inclusive epoch range covering exactly the month grid (42 days).
 *
 * @param {number} year
 * @param {number} month - 0-based month.
 * @param {number} [weekStartsOn]
 * @returns {{ from: number, to: number }}
 */
export function monthRange(year, month, weekStartsOn = 1) {
  const cells = monthGrid(year, month, weekStartsOn)
  return {
    from: cells[0].getTime(),
    to: addDays(cells[cells.length - 1], 1).getTime() - 1,
  }
}

/**
 * Inclusive epoch range covering one week.
 *
 * @param {Date | number} value
 * @param {number} [weekStartsOn]
 * @returns {{ from: number, to: number }}
 */
export function weekRange(value, weekStartsOn = 1) {
  const cells = weekGrid(value, weekStartsOn)
  return {
    from: cells[0].getTime(),
    to: addDays(cells[cells.length - 1], 1).getTime() - 1,
  }
}

/**
 * Bucket occurrences by local calendar day.
 *
 * Each bucket keeps at most `maxPerCell` items (sorted by `at`) and reports how
 * many were dropped as `overflow`, so a cell can render "+N".
 *
 * Passing a numeric `timeZoneOffset` (minutes east of UTC) buckets by that
 * fixed offset instead of the browser-local zone; used by deterministic tests.
 *
 * @param {ReadonlyArray<{ at?: unknown }>} occurrences
 * @param {number | null} [timeZoneOffset]
 * @param {{ maxPerCell?: number }} [options]
 * @returns {Map<string, { dayKey: string, date: Date, items: any[], total: number, overflow: number }>}
 */
export function occurrencesToCells(occurrences, timeZoneOffset = null, options = {}) {
  const maxPerCell = Number.isSafeInteger(options.maxPerCell) && options.maxPerCell > 0
    ? options.maxPerCell
    : 3
  const fixedOffset = typeof timeZoneOffset === 'number' && Number.isFinite(timeZoneOffset)
    ? timeZoneOffset
    : null
  /** @type {Map<string, { dayKey: string, date: Date, items: any[], total: number, overflow: number }>} */
  const buckets = new Map()
  if (!Array.isArray(occurrences)) return buckets

  for (const occurrence of occurrences) {
    if (occurrence === null || typeof occurrence !== 'object') continue
    const at = /** @type {{ at?: unknown }} */ (occurrence).at
    if (typeof at !== 'number' || !Number.isFinite(at)) continue

    let year
    let month
    let day
    if (fixedOffset === null) {
      const local = new Date(at)
      year = local.getFullYear()
      month = local.getMonth()
      day = local.getDate()
    } else {
      const shifted = new Date(at + fixedOffset * 60_000)
      year = shifted.getUTCFullYear()
      month = shifted.getUTCMonth()
      day = shifted.getUTCDate()
    }
    const date = new Date(year, month, day, 0, 0, 0, 0)
    const key = dayKey(date)
    let bucket = buckets.get(key)
    if (bucket === undefined) {
      bucket = { dayKey: key, date, items: [], total: 0, overflow: 0 }
      buckets.set(key, bucket)
    }
    bucket.total += 1
    if (bucket.items.length < maxPerCell) {
      bucket.items.push(occurrence)
    } else {
      bucket.overflow = bucket.total - bucket.items.length
    }
  }

  for (const bucket of buckets.values()) {
    bucket.items.sort((a, b) => a.at - b.at)
  }
  return buckets
}

/** Export for callers that need the constant without duplicating it. */
export { DAY_MS }
