/**
 * B00 时间工具：把 UNIX 毫秒转成指定时区/宿主时区的本地时间字段。
 *
 * B11（at/cron 计算）与 B14（time.* 快照）共用，避免两套本地时间实现。
 * 纯函数，不做 IO；时区用 IANA 名称（缺省 = 宿主时区）。
 */

import { isValidDateString } from './paths.js';

const WEEKDAY_NAMES = Object.freeze(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);

/**
 * @param {number} ms
 * @param {string | undefined} timeZone IANA 时区；缺省宿主
 * @returns {{
 *   year: number, month: number, day: number,
 *   hour: number, minute: number, second: number,
 *   weekday: number, weekdayName: string, date: string, timestamp: number,
 * }}
 */
export function localTimeParts(ms, timeZone) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new TypeError('time: ms 必须是有限数字（UNIX 毫秒）');
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });

  /** @type {Record<string, string>} */
  const parts = {};
  for (const part of formatter.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }

  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const weekdayName = (parts.weekday ?? '').toLowerCase().slice(0, 3);
  const weekdayIndex = WEEKDAY_NAMES.indexOf(weekdayName);
  // 1 = 周一 … 7 = 周日
  const weekday = weekdayIndex === -1 ? 0 : weekdayIndex === 0 ? 7 : weekdayIndex;

  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return { year, month, day, hour, minute, second, weekday, weekdayName, date, timestamp: ms };
}

/**
 * 日期字符串的星期：1 = 周一 … 7 = 周日。
 *
 * @param {string} date `YYYY-MM-DD`
 * @returns {number}
 */
export function weekdayOfDate(date) {
  if (!isValidDateString(date)) {
    throw new TypeError(`time: 非法日期 ${String(date)}`);
  }
  const [year, month, day] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utc === 0 ? 7 : utc;
}
