/**
 * B06 查询参数与日期窗口（设计 §4.5）。
 *
 * 遍历顺序由日期窗口决定：文件日期降序 + 文件内行号逆序 = 时间倒序；
 * 不额外按 `time` 排序，同毫秒下也稳定（追加顺序的逆序）。
 */

import { epochDay, isValidDateString, localDateString } from '../core/paths.js';
import { StoreError } from '../core/errors.js';
import { isPlainObject } from './record.js';
import { RETENTION_DAYS, shiftDate } from './retention.js';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 500;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError('invalid-input', message);
}

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidInput(`run-store: read 的 ${name} 必须是有限数字`);
  }
  return value;
}

/**
 * `from`/`to` 必须能落成一个合法本地日期（4 位年份），否则后续 epochDay 会抛裸 TypeError。
 * 这里提前转成 StoreError('invalid-input')，保持 Promise 方法只 reject 的约定。
 *
 * @param {unknown} value
 * @param {string} name
 * @returns {number}
 */
function requireTimestamp(value, name) {
  const number = requireFiniteNumber(value, name);
  if (!isValidDateString(localDateString(number))) {
    throw invalidInput(`run-store: read 的 ${name} 超出可表示的时间范围`);
  }
  return number;
}

/**
 * 校验并归一化查询参数。
 *
 * `empty: true` 表示 `from > to`，按设计返回空页而不是报错。
 *
 * @param {unknown} options
 * @returns {{ empty: true } | {
 *   empty: false,
 *   from: number | undefined,
 *   to: number | undefined,
 *   taskId: string | undefined,
 *   result: string | undefined,
 *   simulated: boolean | undefined,
 *   limit: number,
 *   offset: number,
 * }}
 */
export function normalizeQuery(options) {
  const input = options === undefined ? {} : options;
  if (!isPlainObject(input)) {
    throw invalidInput('run-store: read 的 options 必须是 plain object');
  }

  const { from, to, taskId, result, simulated } = input;
  if (from !== undefined) {
    requireTimestamp(from, 'from');
  }
  if (to !== undefined) {
    requireTimestamp(to, 'to');
  }
  if (taskId !== undefined && typeof taskId !== 'string') {
    throw invalidInput('run-store: read 的 taskId 必须是字符串');
  }
  if (result !== undefined && typeof result !== 'string') {
    throw invalidInput('run-store: read 的 result 必须是字符串');
  }
  if (simulated !== undefined && typeof simulated !== 'boolean') {
    throw invalidInput('run-store: read 的 simulated 必须是布尔值');
  }
  if (from !== undefined && to !== undefined && from > to) {
    return { empty: true };
  }

  let limit = DEFAULT_LIMIT;
  if (input.limit !== undefined) {
    limit = Math.trunc(requireFiniteNumber(input.limit, 'limit'));
    limit = Math.min(MAX_LIMIT, Math.max(1, limit));
  }

  let offset = 0;
  if (input.offset !== undefined) {
    offset = Math.trunc(requireFiniteNumber(input.offset, 'offset'));
    offset = Math.max(0, offset);
  }

  return { empty: false, from, to, taskId, result, simulated, limit, offset };
}

/**
 * 计算要遍历的日期文件（降序，且与 30 天保留窗口取交集）。
 *
 * @param {{ from: number | undefined, to: number | undefined }} query
 * @param {string} today
 * @returns {string[] | null} null 表示交集为空
 */
export function resolveDateRange(query, today) {
  const todayEpoch = epochDay(today);
  const windowStart = shiftDate(today, -(RETENTION_DAYS - 1));

  let startEpoch =
    query.from === undefined
      ? epochDay(windowStart)
      : epochDay(localDateString(query.from));
  let endEpoch =
    query.to === undefined ? todayEpoch : epochDay(localDateString(query.to));

  startEpoch = Math.max(startEpoch, epochDay(windowStart));
  // 缺省上界是今天（保留窗口的右端）；显式 to 不压到今天：
  // 时钟回拨时"未来日期"的文件仍保留在磁盘（§1.3），显式查询应当能读到。
  if (query.to === undefined) {
    endEpoch = Math.min(endEpoch, todayEpoch);
  }
  if (startEpoch > endEpoch) {
    return null;
  }

  const dates = [];
  for (let day = endEpoch; day >= startEpoch; day -= 1) {
    dates.push(shiftDate(today, day - todayEpoch));
  }
  return dates;
}

/**
 * @param {{ from: number | undefined, to: number | undefined, taskId: string | undefined, result: string | undefined, simulated: boolean | undefined }} query
 * @param {Record<string, unknown>} record
 * @returns {boolean}
 */
export function matchesQuery(query, record) {
  if (query.from !== undefined && record.time < query.from) {
    return false;
  }
  if (query.to !== undefined && record.time > query.to) {
    return false;
  }
  if (query.taskId !== undefined && record.taskId !== query.taskId) {
    return false;
  }
  if (query.result !== undefined && record.result !== query.result) {
    return false;
  }
  // 缺省字段 = 真实记录（旧记录没有 simulated 字段）。
  if (query.simulated !== undefined && (record.simulated === true) !== query.simulated) {
    return false;
  }
  return true;
}
