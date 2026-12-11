/**
 * `at` 触发输入解析（接口层）：把用户/模型的多种时间写法解析成绝对 epoch 毫秒。
 *
 * 支持的写法（存储层仍只保存 canonical 本地时间 `YYYY-MM-DDTHH:mm:ss`）：
 * - 绝对本地时间：`YYYY-MM-DD`、`YYYY-MM-DDTHH[:MM[:SS]]`、空格分隔的同样写法；
 * - 省略时间 → 00:00:00；省略日期（只写时间）→ 下一个可行时间点；
 * - 时区后缀：`Z`、`±HH`、`±HHMM`、`±HH:MM`；
 * - unix 时间戳：整数秒（数字或纯数字字符串）；
 * - 相对时间：`relative` 字段，数字默认秒，或带单位 `ms/s/m/h/d/w`（可组合，如 `1h30m`）。
 *
 * 精度：秒。`at` 的 canonical 形式没有毫秒；相对时间不足 1 秒时向上取整到秒。
 */

import { epochToLocal, localTimeParts, localToEpoch } from './time.js';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2})(?::(\d{2}))?(?::(\d{2}))?$/;
const OFFSET_PATTERN = /^(?:Z|z|([+-])(\d{2})(?::?(\d{2}))?)$/;
const PURE_DIGITS = /^\d+$/;
const DURATION_UNITS = Object.freeze({
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
});

/**
 * @param {string} message
 * @param {string} [syntax]
 */
export class AtInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AtInputError';
  }
}

/** @param {string} message */
function fail(message) {
  throw new AtInputError(message);
}

/**
 * 解析时区后缀；返回相对 UTC 的分钟偏移，或 null（无后缀）。
 *
 * @param {string} text
 * @returns {number | null}
 */
function parseOffset(text) {
  const match = OFFSET_PATTERN.exec(text);
  if (match === null) {
    return null;
  }
  if (match[0] === 'Z' || match[0] === 'z') {
    return 0;
  }
  const sign = match[1] === '-' ? -1 : 1;
  const hours = Number(match[2]);
  const minutes = match[3] === undefined ? 0 : Number(match[3]);
  if (hours > 23 || minutes > 59) {
    fail(`时区偏移非法: ${text}`);
  }
  return sign * (hours * 60 + minutes);
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 * @returns {boolean}
 */
function isValidYmdHms(year, month, day, hour, minute, second) {
  if (year < 1000 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  if (day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second, 0));
  return probe.getUTCFullYear() === year
    && probe.getUTCMonth() === month - 1
    && probe.getUTCDate() === day;
}

/**
 * @param {number} epochMs
 * @param {number} offsetMinutes
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number }}
 */
function partsInOffset(epochMs, offsetMinutes) {
  const d = new Date(epochMs + offsetMinutes * 60_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 * @param {number} offsetMinutes
 * @returns {number}
 */
function epochFromPartsAndOffset(year, month, day, hour, minute, second, offsetMinutes) {
  return Date.UTC(year, month - 1, day, hour, minute, second, 0) - offsetMinutes * 60_000;
}

/**
 * @param {string} localString
 * @param {string | undefined} timeZone
 * @returns {number | null}
 */
function safeLocalToEpoch(localString, timeZone) {
  try {
    return localToEpoch(localString, timeZone);
  } catch (error) {
    fail(`时区非法: ${String(timeZone)}`);
    return null;
  }
}

/**
 * @param {number} epochMs
 * @param {string | undefined} timeZone
 * @returns {string}
 */
function localAtOf(epochMs, timeZone) {
  try {
    return epochToLocal(epochMs, timeZone);
  } catch (error) {
    fail(`时区非法: ${String(timeZone)}`);
    return '';
  }
}

/**
 * 解析 `at` 绝对值；返回 epoch 毫秒（秒精度）。
 *
 * @param {unknown} value
 * @param {{ now: number, timeZone?: string }} options
 * @returns {number}
 */
export function parseAtInput(value, options) {
  const { now, timeZone } = options;

  // unix 秒（数字或纯数字字符串）
  if (typeof value === 'number' || (typeof value === 'string' && PURE_DIGITS.test(value.trim()))) {
    const seconds = typeof value === 'number' ? value : Number(value.trim());
    if (!Number.isSafeInteger(seconds) || seconds <= 0) {
      fail('unix 时间戳必须是以秒为单位的正整数');
    }
    return seconds * 1_000;
  }
  if (typeof value !== 'string') {
    fail('at 必须是时间字符串、unix 秒时间戳或数字');
  }

  let source = value.trim().replace(/\s+/g, ' ');
  if (source === '') {
    fail('at 不能为空');
  }

  // 可选时区后缀
  let offsetMinutes = null;
  const offsetMatch = /(Z|z|[+-]\d{2}(?::?\d{2})?)$/.exec(source);
  if (offsetMatch !== null) {
    const suffix = offsetMatch[0];
    const candidate = source.slice(0, -suffix.length).trim();
    // 只有后缀前面还有时间/日期时才当作时区，避免把负号/数字误判。
    if (candidate !== '' && /[T ]|\d{2}:\d{2}/.test(candidate)) {
      offsetMinutes = parseOffset(suffix);
      source = candidate;
    }
  }

  // 分隔符：T/t 或空格
  const [datePartRaw, timePartRaw] = (() => {
    const sep = source.search(/[Tt ]/);
    if (sep === -1) return [source, undefined];
    const datePart = source.slice(0, sep).trim();
    const timePart = source.slice(sep + 1).trim();
    return [datePart, timePart === '' ? undefined : timePart];
  })();

  let datePart = datePartRaw;
  let timePart = timePartRaw;
  // 只写时间时：日期仍为空、时间在 datePart 里。
  if (DATE_PATTERN.exec(datePart) === null && TIME_PATTERN.exec(datePart) !== null && timePart === undefined) {
    timePart = datePart;
    datePart = '';
  }

  let date = null;
  if (datePart !== '') {
    const match = DATE_PATTERN.exec(datePart);
    if (match === null) {
      fail(`无法识别的日期部分: ${datePart}（支持 YYYY-MM-DD）`);
    }
    date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  }

  let time = null;
  if (timePart !== undefined) {
    const match = TIME_PATTERN.exec(timePart);
    if (match === null) {
      fail(`无法识别的时间部分: ${timePart}（支持 HH、HH:MM、HH:MM:SS）`);
    }
    time = {
      hour: Number(match[1]),
      minute: match[2] === undefined ? 0 : Number(match[2]),
      second: match[3] === undefined ? 0 : Number(match[3]),
    };
  }

  if (date === null && time === null) {
    fail('at 至少需要日期或时间');
  }
  if (date === null) {
    // 只写时间：按“下一个可行时间点”算（给定 offset 时按该 offset，否则按本地时区）。
    if (offsetMinutes !== null) {
      const wallNow = partsInOffset(now, offsetMinutes);
      const candidate = {
        year: wallNow.year, month: wallNow.month, day: wallNow.day,
        hour: time.hour, minute: time.minute, second: time.second,
      };
      if (!isValidYmdHms(candidate.year, candidate.month, candidate.day, candidate.hour, candidate.minute, candidate.second)) {
        fail('时间字段超出范围');
      }
      let epoch = epochFromPartsAndOffset(
        candidate.year, candidate.month, candidate.day,
        candidate.hour, candidate.minute, candidate.second, offsetMinutes,
      );
      if (epoch <= now) {
        epoch += 86_400_000;
      }
      return epoch;
    }
    let wallNow;
    try {
      wallNow = localTimeParts(now, timeZone);
    } catch (error) {
      fail(`时区非法: ${String(timeZone)}`);
    }
    const [year, month, day] = wallNow.date.split('-').map(Number);
    for (let addDays = 0; addDays <= 2; addDays += 1) {
      const probe = new Date(Date.UTC(year, month - 1, day + addDays, 12, 0, 0));
      const y = probe.getUTCFullYear();
      const m = probe.getUTCMonth() + 1;
      const d = probe.getUTCDate();
      const localString = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        + `T${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}:${String(time.second).padStart(2, '0')}`;
      const epoch = safeLocalToEpoch(localString, timeZone);
      if (epoch === null) {
        continue; // DST 跳变：换下一天
      }
      if (epoch > now) {
        return epoch;
      }
    }
    fail('无法为只写时间的 at 找到未来的触发点');
  }

  const hour = time === null ? 0 : time.hour;
  const minute = time === null ? 0 : time.minute;
  const second = time === null ? 0 : time.second;
  if (!isValidYmdHms(date.year, date.month, date.day, hour, minute, second)) {
    fail(`日期/时间非法: ${value}`);
  }

  if (offsetMinutes !== null) {
    return epochFromPartsAndOffset(date.year, date.month, date.day, hour, minute, second, offsetMinutes);
  }
  const localString = `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
    + `T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const epoch = safeLocalToEpoch(localString, timeZone);
  if (epoch === null) {
    fail(`该本地时间在时区 ${String(timeZone ?? '本地')} 不存在（DST 跳变）: ${localString}`);
  }
  return epoch;
}

/**
 * 解析相对时间：数字按秒；字符串支持 `ms/s/m/h/d/w` 单位，可组合（如 `1h30m`）。
 *
 * @param {unknown} value
 * @returns {number} 毫秒（正整数）
 */
export function parseRelativeInput(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) {
      fail('relative 必须是正整数（默认单位为秒）');
    }
    return value * 1_000;
  }
  if (typeof value !== 'string') {
    fail('relative 必须是数字或带单位的时间字符串（如 "30m"）');
  }
  const source = value.trim();
  if (source === '') {
    fail('relative 不能为空');
  }
  const segmentPattern = /(\d+)\s*(ms|s|m|h|d|w)?/gi;
  let index = 0;
  let total = 0;
  let matched = false;
  while (index < source.length) {
    if (/^\s/.test(source[index])) {
      index += 1;
      continue;
    }
    segmentPattern.lastIndex = index;
    const match = segmentPattern.exec(source);
    if (match === null || match.index !== index) {
      fail(`无法识别的相对时间: ${source}（支持 500ms/30s/10m/2h/1d/1w 及组合）`);
    }
    const amount = Number(match[1]);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      fail(`相对时间数值非法: ${match[0]}`);
    }
    const unit = (match[2] ?? 's').toLowerCase();
    total += amount * DURATION_UNITS[unit];
    matched = true;
    index = segmentPattern.lastIndex;
  }
  if (!matched || total <= 0) {
    fail(`无法识别的相对时间: ${source}`);
  }
  if (!Number.isSafeInteger(total)) {
    fail('相对时间过大');
  }
  return total;
}

/**
 * 把绝对瞬间格式化成 canonical 本地时间字符串；确保该字符串回解析后仍晚于 now
 * （DST fall-back 重叠时本地时间可能被解释到更早的瞬间）。
 *
 * @param {number} epochMs
 * @param {{ now: number, timeZone?: string }} options
 * @returns {string}
 */
export function canonicalLocalAt(epochMs, options) {
  const { now, timeZone } = options;
  let candidate = epochMs;
  for (let attempt = 0; attempt <= 5; attempt += 1) {
    const localAt = localAtOf(candidate, timeZone);
    const parsed = safeLocalToEpoch(localAt, timeZone);
    if (parsed !== null && parsed > now) {
      return localAt;
    }
    candidate += 1_000;
  }
  fail('无法把解析结果换算成未来的本地时间');
}
