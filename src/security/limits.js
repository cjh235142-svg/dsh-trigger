/**
 * B03 数值边界：超时与输出/响应体大小。
 *
 * 设计文档 §3.3 / §4.6：
 * - 超时默认 10s，clamp [1s, 60s]（shell 与 web 相同）；
 * - shell stdout/stderr 各自默认 64KB，clamp [1KB, 1MB]；
 * - web 响应体默认 256KB，clamp [1KB, 4MB]。
 */

import { SecurityError } from './errors.js';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MIN_TIMEOUT_MS = 1_000;
export const MAX_TIMEOUT_MS = 60_000;

export const DEFAULT_SHELL_OUTPUT_BYTES = 64 * 1024;
export const MIN_SHELL_OUTPUT_BYTES = 1024;
export const MAX_SHELL_OUTPUT_BYTES = 1024 * 1024;

export const DEFAULT_WEB_MAX_BYTES = 256 * 1024;
export const MIN_WEB_MAX_BYTES = 1024;
export const MAX_WEB_MAX_BYTES = 4 * 1024 * 1024;

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {number}
 */
function requireFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SecurityError('invalid-input', `${name} 必须是有限数字`);
  }
  return value;
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * @param {unknown} [value]
 * @param {number} [fallback]
 * @returns {number}
 */
export function clampTimeout(value, fallback = DEFAULT_TIMEOUT_MS) {
  const raw = value === undefined ? fallback : requireFiniteNumber(value, 'timeoutMs');
  return clamp(raw, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
}

/**
 * @param {unknown} [value]
 * @returns {number}
 */
export function clampShellOutputBytes(value) {
  const raw =
    value === undefined
      ? DEFAULT_SHELL_OUTPUT_BYTES
      : requireFiniteNumber(value, 'maxOutputBytes');
  return clamp(raw, MIN_SHELL_OUTPUT_BYTES, MAX_SHELL_OUTPUT_BYTES);
}

/**
 * @param {unknown} [value]
 * @returns {number}
 */
export function clampWebMaxBytes(value) {
  const raw =
    value === undefined ? DEFAULT_WEB_MAX_BYTES : requireFiniteNumber(value, 'maxBytes');
  return clamp(raw, MIN_WEB_MAX_BYTES, MAX_WEB_MAX_BYTES);
}
