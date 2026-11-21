/**
 * B00 日历工具：一天中的时间段、中国法定节假日判断。
 *
 * - 时间段：纯时间切分（不区分工作日/节假日）；
 * - 节假日：数据来自自动生成的 `calendar-data.js`（上游 NateScarlet/holiday-cn，MIT），
 *   支持用额外数据按年整体覆盖（运行时可由 `<root>/calendar.json` 提供）。
 *
 * 纯函数、不做 IO；B14 用它生成 `time.*` 快照。
 */

import { isValidDateString } from './paths.js';
import { CHINA_HOLIDAY_YEARS } from './calendar-data.js';
import { weekdayOfDate } from './time.js';

export { CALENDAR_SOURCE, CHINA_HOLIDAY_YEARS } from './calendar-data.js';

/**
 * 一天中的时间段（左闭右开）。`startMinute` 为当天 0 点起的分钟数。
 *
 * 边界：07:30 起床、08:30 上班、12:00–13:30 午餐、17:30 下班、19:00–20:00 晚餐、23:00 睡觉。
 */
export const TIME_SLOTS = Object.freeze([
  Object.freeze({ slot: 'sleep', startMinute: 0 }),
  Object.freeze({ slot: 'dawn', startMinute: 450 }),
  Object.freeze({ slot: 'work_morning', startMinute: 510 }),
  Object.freeze({ slot: 'lunch', startMinute: 720 }),
  Object.freeze({ slot: 'work_afternoon', startMinute: 810 }),
  Object.freeze({ slot: 'evening', startMinute: 1050 }),
  Object.freeze({ slot: 'dinner', startMinute: 1140 }),
  Object.freeze({ slot: 'night', startMinute: 1200 }),
  Object.freeze({ slot: 'sleep', startMinute: 1380 }),
]);

/** 上班时间段（`time.isWorkTime` 用）。 */
export const WORK_TIME_SLOTS = Object.freeze(['work_morning', 'work_afternoon']);

/**
 * 按小时/分钟判断时间段。
 *
 * @param {number} hour 0-23
 * @param {number} minute 0-59
 * @returns {'sleep'|'dawn'|'work_morning'|'lunch'|'work_afternoon'|'evening'|'dinner'|'night'}
 */
export function timeSlotOf(hour, minute) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new TypeError(`calendar: 非法小时 ${String(hour)}`);
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new TypeError(`calendar: 非法分钟 ${String(minute)}`);
  }
  const minuteOfDay = hour * 60 + minute;
  let current = TIME_SLOTS[0].slot;
  for (const entry of TIME_SLOTS) {
    if (minuteOfDay >= entry.startMinute) {
      current = entry.slot;
    }
  }
  return current;
}

/**
 * @param {unknown} years
 * @returns {asserts years is Record<string, { holidays: Record<string, string>, workdays: Record<string, true> | string[] }>}
 */
function assertYearsShape(years) {
  if (years === null || typeof years !== 'object' || Array.isArray(years)) {
    throw new TypeError('calendar: 节假日数据必须是按年份的对象');
  }
}

/**
 * @param {{ holidays?: Record<string, string>, workdays?: readonly string[] }} bucket
 * @returns {{ holidays: Record<string, string>, workdays: Set<string> }}
 */
function normalizeBucket(bucket) {
  const holidays = bucket?.holidays ?? {};
  if (holidays === null || typeof holidays !== 'object' || Array.isArray(holidays)) {
    throw new TypeError('calendar: holidays 必须是对象');
  }
  for (const [date, name] of Object.entries(holidays)) {
    if (!isValidDateString(date) || typeof name !== 'string' || name.length === 0) {
      throw new TypeError(`calendar: 非法节假日条目 ${String(date)}`);
    }
  }
  const workdays = new Set();
  for (const date of bucket?.workdays ?? []) {
    if (!isValidDateString(date)) {
      throw new TypeError(`calendar: 非法调休上班日 ${String(date)}`);
    }
    workdays.add(date);
  }
  return { holidays: { ...holidays }, workdays };
}

/**
 * 合并内置节假日数据与覆盖数据（同一年的覆盖**整体替换**内置年份，行为可预测）。
 *
 * @param {Record<string, object>} base
 * @param {Record<string, object>} extra
 * @returns {Record<string, { holidays: Record<string, string>, workdays: Set<string> }>}
 */
export function mergeHolidayYears(base = CHINA_HOLIDAY_YEARS, extra = {}) {
  assertYearsShape(base);
  assertYearsShape(extra);
  /** @type {Record<string, { holidays: Record<string, string>, workdays: Set<string> }>} */
  const merged = {};
  for (const [year, bucket] of Object.entries(base)) {
    merged[year] = normalizeBucket(bucket);
  }
  for (const [year, bucket] of Object.entries(extra)) {
    merged[year] = normalizeBucket(bucket);
  }
  return merged;
}

/**
 * 某一天的节假日/工作日信息。
 *
 * @param {string} date `YYYY-MM-DD`
 * @param {Record<string, object>} [years] 默认内置数据（调用方可传 merge 后的数据）
 * @returns {{ known: boolean, isHoliday: boolean, isWorkday: boolean, holiday: string | null }}
 */
export function holidayInfo(date, years = CHINA_HOLIDAY_YEARS) {
  if (!isValidDateString(date)) {
    throw new TypeError(`calendar: 非法日期 ${String(date)}`);
  }
  assertYearsShape(years);

  const year = Number(date.slice(0, 4));
  const bucket = Object.prototype.hasOwnProperty.call(years, String(year))
    ? years[String(year)]
    : years[year];
  const weekday = weekdayOfDate(date);
  const isWeekend = weekday >= 6;

  if (bucket === undefined || bucket === null) {
    return {
      known: false,
      isHoliday: false,
      isWorkday: !isWeekend,
      holiday: null,
    };
  }

  const normalized = normalizeBucket(
    /** @type {{ holidays?: Record<string, string>, workdays?: readonly string[] }} */ (bucket),
  );
  const holiday = normalized.holidays[date] ?? null;
  const isHoliday = holiday !== null;
  const isMakeupWorkday = normalized.workdays.has(date);
  return {
    known: true,
    isHoliday,
    isWorkday: isMakeupWorkday || (!isHoliday && !isWeekend),
    holiday,
  };
}
