/**
 * B00 时间工具：本地 wall-clock ↔ UTC epoch，以及 UNIX 毫秒 → 本地时间字段。
 *
 * B11（at/cron 计算）、B14（time.* 快照）与 B16（at 时间糖）共用，避免多套本地时间实现。
 * 纯函数，不做 IO；时区用 IANA 名称（缺省 = 宿主时区）。
 */

import { isValidDateString } from './paths.js';

const WEEKDAY_NAMES = Object.freeze(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);

export const DAY_MS = 86_400_000;

/** 与 paths.isValidDateString 对齐的年份下界。 */
const MIN_YEAR = 1000;

const LOCAL_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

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

/**
 * 解析本地 wall-clock `YYYY-MM-DDTHH:mm:ss`；非法返回 null。
 *
 * 只做日历合法性校验，不做时区换算。
 *
 * @param {unknown} value
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number } | null}
 */
export function parseLocalDateTime(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = LOCAL_DATETIME_PATTERN.exec(value);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (
    year < MIN_YEAR ||
    month < 1 ||
    month > 12 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  // Date.UTC 会把 2 月 30 日滚到 3 月；回读字段保证日历合法（含闰年）。
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day, hour, minute, second };
}

/**
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} parts
 * @returns {string}
 */
export function formatLocalDateTime(parts) {
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

/**
 * 某一 UTC 瞬间在目标时区的偏移（本地时间 - UTC，毫秒；东区为正）。
 *
 * @param {number} epochMs
 * @param {string | undefined} timeZone
 * @returns {number}
 */
function timeZoneOffsetMs(epochMs, timeZone) {
  const parts = localTimeParts(epochMs, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - epochMs;
}

/**
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} a
 * @param {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} b
 * @returns {boolean}
 */
function sameLocalDateTime(a, b) {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

/**
 * 本地 wall-clock → UTC epoch（毫秒）。
 *
 * DST 规则：
 * - spring-forward gap（本地时间不存在）→ 返回 null；
 * - fall-back overlap（同一本地时间对应两个瞬间）→ 返回较早的 UTC 瞬间。
 *
 * 实现用 Intl 计算目标时区在候选瞬间的偏移，不依赖宿主时区，也不用
 * `new Date(localString)`（那会按宿主时区解析，跨时区会错）。
 *
 * @param {string} localDateTime `YYYY-MM-DDTHH:mm:ss`
 * @param {string | undefined} timeZone IANA；undefined = 宿主时区
 * @returns {number | null}
 */
export function localToEpoch(localDateTime, timeZone) {
  const parts = parseLocalDateTime(localDateTime);
  if (parts === null) {
    throw new TypeError(`trigger-time: 非法本地时间 ${String(localDateTime)}`);
  }

  const target = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );

  // 候选偏移取目标日前后各两天，覆盖 DST 跳变日的两种偏移。
  const offsets = new Set();
  for (const delta of [-2 * DAY_MS, -DAY_MS, 0, DAY_MS, 2 * DAY_MS]) {
    offsets.add(timeZoneOffsetMs(target + delta, timeZone));
  }

  const candidates = [];
  for (const offset of offsets) {
    const epoch = target - offset;
    if (!Number.isFinite(epoch)) {
      continue;
    }
    if (sameLocalDateTime(localTimeParts(epoch, timeZone), parts)) {
      candidates.push(epoch);
    }
  }

  if (candidates.length === 0) {
    return null;
  }
  return Math.min(...candidates);
}

/**
 * UTC epoch（毫秒）→ 目标时区本地 wall-clock `YYYY-MM-DDTHH:mm:ss`。
 *
 * @param {number} epochMs
 * @param {string | undefined} timeZone
 * @returns {string}
 */
export function epochToLocal(epochMs, timeZone) {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs)) {
    throw new TypeError('trigger-time: epochToLocal 需要有限数字（UNIX 毫秒）');
  }
  return formatLocalDateTime(localTimeParts(epochMs, timeZone));
}
