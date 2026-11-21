/**
 * B03 security 错误类型。
 *
 * 所有安全边界失败都用 SecurityError；策略文件的 I/O/隔离失败用 StoreError
 * （见 core/errors.js），因为那属于存储层错误。
 */

export const SECURITY_ERROR_CODES = Object.freeze([
  'invalid-input',
  'not-whitelisted',
  'blocked-url',
  'sandbox-unavailable',
  'timeout',
  'spawn',
  'http-error',
  'storage-error',
]);

export class SecurityError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'SecurityError';
    this.code = code;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * @param {unknown} code
 * @returns {boolean}
 */
export function isSecurityErrorCode(code) {
  return typeof code === 'string' && SECURITY_ERROR_CODES.includes(code);
}
