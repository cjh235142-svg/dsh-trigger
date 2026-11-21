/**
 * B00 `time.*` 快照（B14/B13 共用）：把触发消息的 `triggerUtcTime` 固定成一次分发内不变的本地时间字段。
 *
 * 复用 B00 `core/time.js`（本地时间）与 `core/calendar.js`（时间段、中国法定节假日）；
 * 节假日数据默认内置，可用 `holidayYears`（同 `CHINA_HOLIDAY_YEARS` 结构）按年覆盖。
 */

import {
  CHINA_HOLIDAY_YEARS,
  WORK_TIME_SLOTS,
  holidayInfo,
  mergeHolidayYears,
  timeSlotOf,
} from './calendar.js';
import { localTimeParts } from './time.js';

/** 快照字段（与 contracts `TimeSnapshot` 一致）。 */
export const TIME_SNAPSHOT_FIELDS = Object.freeze([
  'year',
  'month',
  'day',
  'hour',
  'minute',
  'second',
  'weekday',
  'weekdayName',
  'date',
  'timestamp',
  'slot',
  'isWorkTime',
  'isWorkday',
  'isHoliday',
  'holiday',
  'holidayKnown',
]);

/**
 * 未传 `warnState` 时的兜底去重集合。生产路径由 B14 executor 注入自己的 Set，
 * 直接调用（如测试）时用这份兜底，保证"一天只 warn 一次"不会刷屏。
 */
const FALLBACK_WARNED_DATES = new Set();
const MAX_WARN_DATES = 1024;

/**
 * @param {string} date `YYYY-MM-DD`
 * @param {import('../contracts/index.js').Logger} logger
 * @param {Set<string> | undefined} warnState
 */
function warnUnknownYear(date, logger, warnState) {
  const state = warnState instanceof Set ? warnState : FALLBACK_WARNED_DATES;
  if (state.has(date)) {
    return;
  }
  if (state.size >= MAX_WARN_DATES) {
    state.clear();
  }
  state.add(date);
  logger.warn(
    `action-exec: ${date.slice(0, 4)} 年节假日数据未收录，time.isWorkday 只按周末规则判断`,
  );
}

/**
 * 生成一次分发内固定的 `time.*` 快照（冻结对象）。
 *
 * @param {number} triggerUtcTime 触发消息的 UNIX 毫秒时间戳
 * @param {string | undefined} timeZone IANA 时区；缺省宿主
 * @param {{
 *   holidayYears?: Record<string, { holidays?: Record<string, string>, workdays?: readonly string[] }>,
 *   holidayData?: Readonly<Record<string, object>>,  // 已合并好的年份数据（calendar 注入时直接用）
 *   logger?: import('../contracts/index.js').Logger,
 *   warnState?: Set<string>,
 * }} [options]
 * @returns {Readonly<import('../contracts/index.js').TimeSnapshot>}
 */
export function resolveTimeSnapshot(triggerUtcTime, timeZone, options = {}) {
  const parts = localTimeParts(triggerUtcTime, timeZone);
  const slot = timeSlotOf(parts.hour, parts.minute);

  const holidayYears = options?.holidayYears;
  const years = options?.holidayData !== undefined
    ? options.holidayData
    : holidayYears === undefined
      ? undefined
      : mergeHolidayYears(CHINA_HOLIDAY_YEARS, holidayYears);
  const info = holidayInfo(parts.date, years);

  const logger = options?.logger;
  if (!info.known && logger !== null && typeof logger === 'object' && typeof logger.warn === 'function') {
    warnUnknownYear(parts.date, logger, options?.warnState);
  }

  return Object.freeze({
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
    weekday: parts.weekday,
    weekdayName: parts.weekdayName,
    date: parts.date,
    timestamp: triggerUtcTime,
    slot,
    isWorkTime: WORK_TIME_SLOTS.includes(slot),
    isWorkday: info.isWorkday,
    isHoliday: info.isHoliday,
    holiday: info.holiday,
    holidayKnown: info.known,
  });
}
