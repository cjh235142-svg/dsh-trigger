import { ERROR_CODE } from '../contracts/index.js';

/**
 * TriggerCoreError：B10 trigger-core 唯一主动抛出的错误类型。
 *
 * 只用于装配期（createTriggerManager / register）的参数与依赖校验；
 * manager 的运行时方法（listenTask/removeTask/updateTask/listenAll）不抛错。
 *
 * code：
 * - 'invalid-input'   构造参数/register 参数非法
 * - 'invalid-config'  触发器配置非法（B16 创建期会把它翻译成创建失败）
 * - 'internal-error'  触发器内部错误（与 contracts ERROR_CODE.INTERNAL 一致）
 */

/**
 * @typedef {'invalid-config' | 'invalid-input' | 'internal-error'} TriggerCoreErrorCode
 */

export class TriggerCoreError extends Error {
  /**
   * @param {TriggerCoreErrorCode} code 稳定错误码
   * @param {string} message 人类可读描述
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'TriggerCoreError';
    this.code = code;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export const TRIGGER_CORE_CODES = Object.freeze({
  INVALID_INPUT: ERROR_CODE.INVALID_INPUT,
  INVALID_CONFIG: ERROR_CODE.INVALID_CONFIG,
  INTERNAL: ERROR_CODE.INTERNAL,
});
