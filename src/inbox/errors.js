/**
 * InboxError：B08 消息队列唯一主动抛出的错误类型。
 *
 * 字段：
 * - code    'invalid-message'（消息非法/无对应 handler）、'queue-full'（队列达上限）、
 *           'closed'（close() 之后 post）、'invalid-input'（createInbox/register 参数非法）
 * - message 人类可读描述
 *
 * 契约（contracts.InboxError）包含以上四个 code。
 */

/**
 * @typedef {'invalid-message' | 'queue-full' | 'closed' | 'invalid-input'} InboxErrorCode
 */

export class InboxError extends Error {
  /**
   * @param {InboxErrorCode} code 稳定错误码
   * @param {string} message 人类可读描述
   */
  constructor(code, message) {
    super(message);
    this.name = 'InboxError';
    this.code = code;
  }
}
