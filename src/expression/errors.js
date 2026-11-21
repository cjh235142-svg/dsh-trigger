/**
 * ExpressionError：表达式引擎唯一主动抛出的错误类型。
 *
 * 字段与设计文档 §8 一致：
 * - code     稳定错误码
 * - position 0-based 字符偏移
 * - source   原始表达式/模板
 */

export class ExpressionError extends Error {
  /**
   * @param {string} code 稳定错误码
   * @param {string} message 人类可读描述
   * @param {number} [position] 0-based 字符偏移
   * @param {string} [source] 原始表达式/模板
   */
  constructor(code, message, position = 0, source = '') {
    super(message);
    this.name = 'ExpressionError';
    this.code = code;
    this.position = position;
    this.source = source;
  }
}

const ENGINE_ERROR = Symbol('dsh.expression.engineError');

/**
 * 创建一个引擎内部错误（带内部标记）。模板渲染只对这类错误做偏移包装，
 * 从而保证 Context / 注入函数抛出的异常原样传播。
 */
export function engineError(code, message, position = 0, source = '') {
  const error = new ExpressionError(code, message, position, source);
  Object.defineProperty(error, ENGINE_ERROR, { value: true });
  return error;
}

export function isEngineError(error) {
  return error instanceof ExpressionError && error[ENGINE_ERROR] === true;
}
