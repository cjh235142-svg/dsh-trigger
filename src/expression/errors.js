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

/**
 * 把表达式错误渲染成模型/用户可读的多行文案（带出错位置指针和语法提示）。
 *
 * 文案只依赖 error.message / position / source，不改变错误类型；
 * 不认识的对象返回 null，调用方自行回落。
 *
 * @param {unknown} error
 * @param {string} [fallbackSource]
 * @returns {string | null}
 */
export function describeExpressionError(error, fallbackSource = '') {
  if (error === null || typeof error !== 'object') {
    return null;
  }
  if (error.name !== 'ExpressionError' && !(error instanceof ExpressionError)) {
    return null;
  }
  const source = typeof error.source === 'string' && error.source.length > 0
    ? error.source
    : fallbackSource;
  const position = Number.isSafeInteger(error.position) ? error.position : 0;
  const clamped = Math.max(0, Math.min(position, source.length));
  const pointer = source === ''
    ? ''
    : `${source}\n${' '.repeat(clamped)}^`;
  return [
    `${error.message}（位置 ${position}）`,
    pointer,
    '提示：表达式不是 JavaScript，不支持 obj.method()、数组下标 [i]、模板字符串；'
      + '可用函数：len/lower/upper/trim/contains/startsWith/endsWith/number/string/isNone/abs/min/max',
  ]
    .filter((line) => line !== '')
    .join('\n');
}
