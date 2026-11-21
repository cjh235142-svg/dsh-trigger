/**
 * B00 存储模块错误类型。
 *
 * B04/B05/B06 只抛 StoreError；`storage-error` 时用 cause 保留底层 I/O 错误。
 * 错误码集合见 contracts 的 StoreErrorCode。
 */

export class StoreError extends Error {
  /**
   * @param {import('../contracts/index.js').StoreErrorCode} code
   * @param {string} message
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}
