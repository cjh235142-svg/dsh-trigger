/**
 * B19 配置归一化（《入口装配设计》§3）。
 *
 * 纯函数：不读环境、不碰宿主；非法值统一抛 StoreError('invalid-input')。
 */

import { StoreError } from '../core/errors.js';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError('invalid-input', message);
}

/**
 * 校验 IANA 时区；空字符串表示使用宿主时区。
 *
 * @param {unknown} value
 * @returns {string | undefined}
 */
function normalizeTimeZone(value) {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw invalidInput('resolveRuntimeConfig: timeZone 必须是字符串');
  }
  if (value === '') {
    return undefined;
  }
  try {
    // 只构造一次，让 Intl 校验时区名（非法 → RangeError）。
    // eslint-disable-next-line no-new
    new Intl.DateTimeFormat('en-US', { timeZone: value });
  } catch (error) {
    throw new StoreError('invalid-input', `resolveRuntimeConfig: 非法 IANA 时区: ${value}`, {
      cause: error,
    });
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {string} name
 * @param {number} min
 * @returns {number}
 */
function resolveInteger(value, fallback, name, min) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw invalidInput(`resolveRuntimeConfig: ${name} 必须是 >= ${min} 的整数`);
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {boolean} fallback
 * @param {string} name
 * @returns {boolean}
 */
function resolveBoolean(value, fallback, name) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw invalidInput(`resolveRuntimeConfig: ${name} 必须是布尔值`);
  }
  return value;
}

/**
 * 归一化 Host 行配置。
 *
 * @param {unknown} raw
 * @param {{ defaultRoot: string }} options
 * @returns {{
 *   enabled: boolean,
 *   root: string,
 *   timeZone: string | undefined,
 *   maxRounds: number,
 *   inboxQueueSize: number,
 *   calendarRefresh: boolean,
 * }}
 */
export function resolveRuntimeConfig(raw, options) {
  if (!isPlainObject(options) || typeof options.defaultRoot !== 'string' || options.defaultRoot.length === 0) {
    throw invalidInput('resolveRuntimeConfig: defaultRoot 必须是非空字符串');
  }
  const defaultRoot = options.defaultRoot;
  if (raw === undefined || raw === null) {
    raw = {};
  }
  if (!isPlainObject(raw)) {
    throw invalidInput('resolveRuntimeConfig: 配置必须是对象');
  }

  const enabled = resolveBoolean(raw.enabled, true, 'enabled');
  const calendarRefresh = resolveBoolean(raw.calendarRefresh, true, 'calendarRefresh');
  const maxRounds = resolveInteger(raw.maxRounds, 64, 'maxRounds', 1);
  const inboxQueueSize = resolveInteger(raw.inboxQueueSize, 1000, 'inboxQueueSize', 0);
  const timeZone = normalizeTimeZone(raw.timeZone);

  let root = raw.root;
  if (root === undefined) {
    root = '';
  }
  if (typeof root !== 'string') {
    throw invalidInput('resolveRuntimeConfig: root 必须是字符串');
  }
  if (root === '') {
    root = defaultRoot;
  }

  return Object.freeze({
    enabled,
    root,
    timeZone,
    maxRounds,
    inboxQueueSize,
    calendarRefresh,
  });
}
