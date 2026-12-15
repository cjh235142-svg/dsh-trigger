/**
 * B22 key-store：key segment 规则与作用域解析。
 *
 * segment 与变量名完全同规则（core/scoped-ref 的 `isValidNameSegment`），
 * 因此 `-` / `:` 一律非法；作用域前缀、读回退、写权限复用 core/scoped-ref。
 */

import { isValidNameSegment, parseScopedRef, readCandidates, writeTarget } from '../core/scoped-ref.js';
import { StoreError } from '../core/errors.js';

export const MAX_KEY_SEGMENT_BYTES = 128;
export const MAX_FULL_KEY_BYTES = 512;

/**
 * @param {string} message
 * @returns {StoreError}
 */
function invalidInput(message) {
  return new StoreError('invalid-input', message);
}

/**
 * @param {unknown} key
 * @returns {boolean}
 */
export function isValidKeySegment(key) {
  return (
    isValidNameSegment(key)
    && Buffer.byteLength(/** @type {string} */ (key), 'utf8') <= MAX_KEY_SEGMENT_BYTES
  );
}

/**
 * 解析 key（裸名/完整名），并检查 full key 字节上限。
 *
 * @param {unknown} key
 * @returns {{
 *   kind: 'bare' | 'sys' | 'global' | 'session',
 *   sessionId: string | null,
 *   segment: string,
 *   fullName: string,
 * }}
 */
export function parseKeyRef(key) {
  const ref = parseScopedRef(key, { validateSegment: isValidKeySegment });
  if (Buffer.byteLength(ref.fullName, 'utf8') > MAX_FULL_KEY_BYTES) {
    throw invalidInput(`key 超过 ${MAX_FULL_KEY_BYTES} 字节上限`);
  }
  if (ref.kind === 'sys') {
    throw invalidInput('sys/ 不能用于 key-store');
  }
  return ref;
}

/**
 * 读候选完整 key（与变量一致：会话裸名 → 自己会话 → global 回退）。
 *
 * @param {string | null} sessionId
 * @param {string} key
 * @returns {string[]}
 */
export function readKeyCandidates(sessionId, key) {
  return readCandidates(parseKeyRef(key), sessionId);
}

/**
 * 写目标完整 key（权限矩阵与变量一致）。
 *
 * @param {string | null} sessionId
 * @param {string} key
 * @returns {string}
 */
export function resolveKeyWriteTarget(sessionId, key) {
  return writeTarget(parseKeyRef(key), sessionId);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isScalarValue(value) {
  return (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value))
  );
}

/**
 * @param {unknown} value
 * @returns {void}
 */
export function assertScalarValue(value) {
  if (!isScalarValue(value)) {
    throw invalidInput(`KV 值只允许标量（null/boolean/number/string）: ${String(value)}`);
  }
  if (typeof value === 'string' && Buffer.byteLength(value, 'utf8') > 8192) {
    throw invalidInput('KV 字符串值不能超过 8 KB（UTF-8）');
  }
}
