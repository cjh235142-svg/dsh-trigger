/**
 * B00 共享路径规则：存储根下的 scope 目录、按天文件名、本地日期、sessionId 编码。
 *
 * 纯函数、不做 IO；B04 config-store / B05 state-store / B06 run-store 只通过这里
 * 拼业务路径，避免三个模块各自 path.join 导致布局漂移。
 *
 * 目录布局见《存储模块设计.md》§1.1：
 *   <root>/global/...
 *   <root>/sessions/<base64url(sessionId)>/...
 */

import path from 'node:path';

/**
 * @param {unknown} root
 */
function assertRoot(root) {
  if (typeof root !== 'string' || root.length === 0) {
    throw new TypeError('paths: root 必须是非空字符串');
  }
}

/**
 * @param {unknown} sessionId
 */
function assertSessionId(sessionId) {
  if (sessionId !== null && (typeof sessionId !== 'string' || sessionId.length === 0)) {
    throw new TypeError('paths: sessionId 必须是 null 或非空字符串');
  }
}

/**
 * 作用域目录：`<root>/global` 或 `<root>/sessions/<enc>`。
 *
 * @param {string} root
 * @param {string | null} sessionId
 * @returns {string}
 */
export function scopeDir(root, sessionId) {
  assertRoot(root);
  assertSessionId(sessionId);
  if (sessionId === null) {
    return path.join(root, 'global');
  }
  return path.join(root, 'sessions', encodeSessionId(sessionId));
}

/**
 * @param {string} root
 * @param {string | null} sessionId
 * @returns {string}
 */
export function configFile(root, sessionId) {
  return path.join(scopeDir(root, sessionId), 'tasks.json');
}

/**
 * @param {string} root
 * @param {string | null} sessionId
 * @returns {string}
 */
export function stateDir(root, sessionId) {
  return path.join(scopeDir(root, sessionId), 'state');
}

/**
 * @param {string} root
 * @param {string | null} sessionId
 * @returns {string}
 */
export function runsDir(root, sessionId) {
  return path.join(scopeDir(root, sessionId), 'runs');
}

/**
 * B22 key-store 文件：`<scopeDir>/keys.jsonl`。
 *
 * @param {string} root
 * @param {string | null} sessionId
 * @returns {string}
 */
export function keysFile(root, sessionId) {
  return path.join(scopeDir(root, sessionId), 'keys.jsonl');
}

/**
 * 全局池目录：`<root>/pools`。
 *
 * @param {string} root
 * @returns {string}
 */
export function poolsDir(root) {
  assertRoot(root);
  return path.join(root, 'pools');
}

/**
 * 提示词池文件：`<root>/pools/prompts.json`。
 *
 * @param {string} root
 * @returns {string}
 */
export function promptPoolsFile(root) {
  return path.join(poolsDir(root), 'prompts.json');
}

/**
 * 事件池文件：`<root>/pools/events.json`。
 *
 * @param {string} root
 * @returns {string}
 */
export function eventPoolsFile(root) {
  return path.join(poolsDir(root), 'events.json');
}

/**
 * 全局安全策略文件：`<root>/security.json`。
 *
 * @param {string} root
 * @returns {string}
 */
export function securityFile(root) {
  assertRoot(root);
  return path.join(root, 'security.json');
}

const DAY_FILE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})\.jsonl$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * 校验 `YYYY-MM-DD` 是否是真实存在的日历日期（年份 >= 1000）。
 *
 * @param {string} date
 * @returns {boolean}
 */
export function isValidDateString(date) {
  if (typeof date !== 'string') {
    return false;
  }
  const match = DATE_PATTERN.exec(date);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/**
 * 日期（`YYYY-MM-DD`）→ 按天文件名。
 *
 * @param {string} date
 * @returns {string}
 */
export function dayFileName(date) {
  if (!isValidDateString(date)) {
    throw new TypeError(`paths: 非法日期 ${String(date)}`);
  }
  return `${date}.jsonl`;
}

/**
 * 按天文件名 → 日期；不是合法日期文件名时返回 null。
 *
 * @param {unknown} name
 * @returns {string | null}
 */
export function parseDayFileName(name) {
  if (typeof name !== 'string') {
    return null;
  }
  const match = DAY_FILE_PATTERN.exec(name);
  if (!match) {
    return null;
  }
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidDateString(date) ? date : null;
}

/**
 * UNIX 毫秒 → host 本地时区的 `YYYY-MM-DD`。
 *
 * @param {number} ms
 * @returns {string}
 */
export function localDateString(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new TypeError('paths: localDateString 需要有限数字（UNIX 毫秒）');
  }
  const date = new Date(ms);
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 日期 → 整数天（UTC epoch day），用于保留窗口比较。
 *
 * @param {string} date
 * @returns {number}
 */
export function epochDay(date) {
  if (!isValidDateString(date)) {
    throw new TypeError(`paths: 非法日期 ${String(date)}`);
  }
  const [year, month, day] = date.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/** sessionId 编码后的目录名长度上限（Windows 单段 255 字符，留出余量）。 */
export const MAX_ENCODED_SESSION_ID_LENGTH = 200;

/**
 * sessionId → 目录名（base64url，无填充）。
 *
 * @param {unknown} sessionId
 * @returns {string}
 */
export function encodeSessionId(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new TypeError('paths: sessionId 必须是非空字符串');
  }
  return Buffer.from(sessionId, 'utf8').toString('base64url');
}

/**
 * 输入边界校验：sessionId 编码成目录名后不能过长（Windows 单段 255 字符，
 * 也覆盖 POSIX 的 255 字节 NAME_MAX）。读取路径不调用本函数，保证旧目录仍可访问。
 *
 * @param {unknown} sessionId
 * @returns {void}
 */
export function assertSessionIdStorable(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new TypeError('paths: sessionId 必须是非空字符串');
  }
  const encoded = encodeSessionId(sessionId);
  if (encoded.length > MAX_ENCODED_SESSION_ID_LENGTH) {
    throw new TypeError(
      `paths: sessionId 过长（编码后 ${encoded.length} 字符，上限 ${MAX_ENCODED_SESSION_ID_LENGTH}）`,
    );
  }
}

/**
 * 目录名 → sessionId；非法或非规范编码返回 null。
 *
 * @param {unknown} dirName
 * @returns {string | null}
 */
export function decodeSessionId(dirName) {
  if (typeof dirName !== 'string' || dirName.length === 0) {
    return null;
  }
  const decoded = Buffer.from(dirName, 'base64url').toString('utf8');
  if (decoded.length === 0) {
    return null;
  }
  // base64 解码是宽松的：非法字符会被忽略、坏 UTF-8 会变 U+FFFD。
  // 用「重新编码必须完全一致」保证只有规范编码才被接受。
  if (Buffer.from(decoded, 'utf8').toString('base64url') !== dirName) {
    return null;
  }
  return decoded;
}
