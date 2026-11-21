/**
 * TimerError：B02 定时器唯一主动抛出的错误类型。
 *
 * 字段与设计文档 §7 一致：
 * - code     'timer-error'（状态冲突/已关闭/已过期）或 'invalid-input'（参数非法）
 * - message  人类可读描述
 *
 * Clock 自身抛出的环境错误不属于 TimerError，原样向上传播。
 */

/**
 * @typedef {'timer-error' | 'invalid-input'} TimerErrorCode
 */

export class TimerError extends Error {
  /**
   * @param {TimerErrorCode} code 稳定错误码
   * @param {string} message 人类可读描述
   */
  constructor(code, message) {
    super(message);
    this.name = 'TimerError';
    this.code = code;
  }
}
