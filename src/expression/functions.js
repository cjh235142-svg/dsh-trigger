/**
 * 内置纯函数表（设计文档 §5.1）。
 *
 * 内置函数是“总函数”：错误输入返回 None（null），不抛错。
 * 调用方注入的函数可以覆盖同名内置函数。
 */

import { engineError } from './errors.js';

// 与词法分析的十进制数字规则保持一致；额外允许正负号。
const DECIMAL_RE = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * 把十进制字符串解析为 number；失败返回 None。
 * 只接受十进制（含符号、小数、指数），不接受十六进制/Infinity/NaN。
 */
function parseDecimalString(value) {
  const text = value.trim();
  if (text === '' || !DECIMAL_RE.test(text)) {
    return null;
  }
  return Number(text);
}

export const BUILTIN_FUNCTIONS = Object.freeze({
  len(value) {
    return typeof value === 'string' ? value.length : null;
  },

  lower(value) {
    return typeof value === 'string' ? value.toLowerCase() : null;
  },

  upper(value) {
    return typeof value === 'string' ? value.toUpperCase() : null;
  },

  trim(value) {
    return typeof value === 'string' ? value.trim() : null;
  },

  contains(value, part) {
    if (typeof value !== 'string' || typeof part !== 'string') {
      return null;
    }
    return value.includes(part);
  },

  startsWith(value, prefix) {
    if (typeof value !== 'string' || typeof prefix !== 'string') {
      return null;
    }
    return value.startsWith(prefix);
  },

  endsWith(value, suffix) {
    if (typeof value !== 'string' || typeof suffix !== 'string') {
      return null;
    }
    return value.endsWith(suffix);
  },

  number(value) {
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      return parseDecimalString(value);
    }
    return null;
  },

  string(value) {
    if (typeof value === 'string') {
      return value;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    return null;
  },

  /**
   * None 判定（唯一允许接收 None 参数的内置函数）。
   *
   * 因为 None 参与任何比较/运算都会得到 None（filter 里永远不通过），
   * `x == null` / `x != null` 无法用于判空；需要判空/判存在时用：
   * `isNone(x)`（不存在/None → true）或 `!isNone(x)`（存在且非 None → true）。
   */
  isNone(value) {
    return value === null || value === undefined;
  },

  abs(value) {
    return typeof value === 'number' ? Math.abs(value) : null;
  },

  min(...values) {
    if (values.length === 0 || !values.every((value) => typeof value === 'number')) {
      return null;
    }
    return Math.min(...values);
  },

  max(...values) {
    if (values.length === 0 || !values.every((value) => typeof value === 'number')) {
      return null;
    }
    return Math.max(...values);
  },

  // —— P1 字符串处理（标量模型：不引入数组） ——

  substring(value, start, end) {
    if (typeof value !== 'string' || !Number.isSafeInteger(start)) {
      return null;
    }
    if (end !== undefined && !Number.isSafeInteger(end)) {
      return null;
    }
    return end === undefined ? value.slice(start) : value.slice(start, end);
  },

  part(value, separator, index) {
    if (typeof value !== 'string' || typeof separator !== 'string' || separator === '') {
      return null;
    }
    if (!Number.isSafeInteger(index)) {
      return null;
    }
    const parts = value.split(separator);
    const resolved = index < 0 ? parts.length + index : index;
    if (resolved < 0 || resolved >= parts.length) {
      return null;
    }
    return parts[resolved];
  },

  count(value, separator) {
    if (typeof value !== 'string' || typeof separator !== 'string' || separator === '') {
      return null;
    }
    return value.split(separator).length;
  },

  before(value, separator) {
    if (typeof value !== 'string' || typeof separator !== 'string' || separator === '') {
      return null;
    }
    const index = value.indexOf(separator);
    return index < 0 ? null : value.slice(0, index);
  },

  after(value, separator) {
    if (typeof value !== 'string' || typeof separator !== 'string' || separator === '') {
      return null;
    }
    const index = value.indexOf(separator);
    return index < 0 ? null : value.slice(index + separator.length);
  },

  between(value, start, end) {
    if (
      typeof value !== 'string'
      || typeof start !== 'string'
      || start === ''
      || typeof end !== 'string'
      || end === ''
    ) {
      return null;
    }
    const from = value.indexOf(start);
    if (from < 0) {
      return null;
    }
    const begin = from + start.length;
    const to = value.indexOf(end, begin);
    if (to < 0) {
      return null;
    }
    return value.slice(begin, to);
  },

  toNumber(value) {
    if (typeof value !== 'string') {
      return null;
    }
    const match = /[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/.exec(value);
    if (match === null) {
      return null;
    }
    const parsed = Number(match[0]);
    return Number.isFinite(parsed) ? parsed : null;
  },

  matches(value, pattern) {
    if (typeof value !== 'string' || typeof pattern !== 'string' || pattern === '') {
      return null;
    }
    if (pattern.length > 200) {
      return null;
    }
    try {
      return new RegExp(pattern).test(value);
    } catch {
      return null;
    }
  },

  match(value, pattern, group) {
    if (typeof value !== 'string' || typeof pattern !== 'string' || pattern === '') {
      return null;
    }
    if (pattern.length > 200) {
      return null;
    }
    if (group !== undefined && !Number.isSafeInteger(group)) {
      return null;
    }
    let regexp;
    try {
      regexp = new RegExp(pattern);
    } catch {
      return null;
    }
    const match = regexp.exec(value);
    if (match === null) {
      return null;
    }
    const resolved = group === undefined ? 0 : group;
    return typeof match[resolved] === 'string' ? match[resolved] : null;
  },

  replace(value, from, to) {
    if (typeof value !== 'string' || typeof from !== 'string' || from === '' || typeof to !== 'string') {
      return null;
    }
    return value.split(from).join(to);
  },

  isNumber(value) {
    return typeof value === 'number';
  },

  isString(value) {
    return typeof value === 'string';
  },

  isBoolean(value) {
    return typeof value === 'boolean';
  },

  default(value, fallback) {
    return value === null || value === undefined ? fallback : value;
  },
});

/**
 * 内置函数签名（与实现放在一起，供 parser 在生成 call 节点时校验）。
 *
 * 类型只是“期望类型”，用于**字面量/可静态推断**参数的早期报错；
 * 运行时仍按“总函数”语义处理动态值（错误输入返回 None）。
 */
export const BUILTIN_SIGNATURES = Object.freeze({
  len: { args: ['string'], returns: 'number' },
  lower: { args: ['string'] },
  upper: { args: ['string'] },
  trim: { args: ['string'] },
  contains: { args: ['string', 'string'], returns: 'boolean' },
  startsWith: { args: ['string', 'string'], returns: 'boolean' },
  endsWith: { args: ['string', 'string'], returns: 'boolean' },
  number: { args: ['any'] },
  string: { args: ['any'] },
  isNone: { args: ['any'], returns: 'boolean' },
  abs: { args: ['number'] },
  min: { args: ['number'], variadic: true },
  max: { args: ['number'], variadic: true },
  substring: { args: ['string', 'number', 'number'], optional: 1 },
  part: { args: ['string', 'string', 'number'] },
  count: { args: ['string', 'string'], returns: 'number' },
  before: { args: ['string', 'string'] },
  after: { args: ['string', 'string'] },
  between: { args: ['string', 'string', 'string'] },
  toNumber: { args: ['string'] },
  matches: { args: ['string', 'string'], returns: 'boolean' },
  match: { args: ['string', 'string', 'number'], optional: 1 },
  replace: { args: ['string', 'string', 'string'] },
  isNumber: { args: ['any'], returns: 'boolean' },
  isString: { args: ['any'], returns: 'boolean' },
  isBoolean: { args: ['any'], returns: 'boolean' },
  default: { args: ['any', 'any'] },
});

/**
 * 合并内置签名与调用方提供的签名（同名覆盖）。
 *
 * @param {Record<string, object>} [extra]
 * @returns {Readonly<Record<string, object>>}
 */
export function createSignatureTable(extra) {
  if (extra === undefined || extra === null) {
    return BUILTIN_SIGNATURES;
  }
  if (typeof extra !== 'object' || Array.isArray(extra)) {
    throw engineError('type-error', 'signatures must be an object', 0, '');
  }
  return Object.freeze({ ...BUILTIN_SIGNATURES, ...extra });
}

/**
 * @param {object} node
 * @returns {'string' | 'number' | 'boolean' | 'null' | null}
 */
function literalType(node) {
  if (node === null || typeof node !== 'object') {
    return null;
  }
  if (node.type === 'literal') {
    if (node.value === null) return 'null';
    if (typeof node.value === 'string') return 'string';
    if (typeof node.value === 'number') return 'number';
    if (typeof node.value === 'boolean') return 'boolean';
    return null;
  }
  return null;
}

/**
 * 构造 call 节点校验器（parser 在构造每个 call 节点时调用）。
 *
 * 检查：方法/链式调用、函数是否已知（strict 时）、模式、参数个数、字面量参数类型。
 * 动态值（变量/表达式）不做静态类型判断，交给运行时 None 语义。
 *
 * @param {Readonly<Record<string, object>>} signatures
 * @param {{ mode?: 'filter' | 'action', strict?: boolean, source?: string }} [options]
 * @returns {(node: object) => void}
 */
export function createCallValidator(signatures, options = {}) {
  const mode = options.mode ?? 'filter';
  const strict = options.strict === true;
  const source = options.source ?? '';

  return function validateCall(node) {
    const name = node.name;
    if (typeof name !== 'string' || name === '') {
      return;
    }
    if (name.includes('.')) {
      throw engineError(
        'method-call-not-supported',
        `不支持方法/链式调用 "${name}"；表达式是过程式函数调用，`
          + '字符串请用 substring/part/before/after/between/contains/toNumber/match 等函数',
        node.start,
        source,
      );
    }
    // 非严格模式保持旧的运行期语义（未知函数/参数错误在 evaluate 时处理），
    // 只有 B16/B19 的装配引擎会开启 strict 做创建期校验。
    if (!strict) {
      return;
    }
    const signature = signatures[name];
    if (signature === undefined) {
      throw engineError(
        'unknown-function',
        `未知函数 "${name}"（可用函数见工具说明；不支持 obj.method() 链式调用）`,
        node.start,
        source,
      );
    }
    if (Array.isArray(signature.modes) && !signature.modes.includes(mode)) {
      throw engineError(
        'function-mode-denied',
        `函数 "${name}" 只能在 ${signature.modes.join('/')} 模式使用`,
        node.start,
        source,
      );
    }
    const count = Array.isArray(node.args) ? node.args.length : 0;
    const optional = Number.isSafeInteger(signature.optional) ? signature.optional : 0;
    const required = signature.args.length - optional;
    const maximum = signature.variadic === true ? Infinity : signature.args.length;
    if (count < required || count > maximum) {
      const expected = signature.variadic === true
        ? `至少 ${required} 个参数`
        : optional === 0
          ? `${required} 个参数`
          : `${required}~${signature.args.length} 个参数`;
      throw engineError(
        'invalid-arguments',
        `函数 "${name}" 需要${expected}（实际 ${count} 个）`,
        node.start,
        source,
      );
    }
    for (let index = 0; index < count; index += 1) {
      const expectedType = signature.args[Math.min(index, signature.args.length - 1)];
      const actualType = literalType(node.args[index]);
      if (
        expectedType !== undefined
        && expectedType !== 'any'
        && actualType !== null
        && actualType !== 'null'
        && actualType !== expectedType
      ) {
        throw engineError(
          'argument-type',
          `函数 "${name}" 第 ${index + 1} 个参数需要 ${expectedType}，收到 ${actualType} 字面量`,
          node.args[index].start ?? node.start,
          source,
        );
      }
    }
  };
}

/**
 * 合并内置函数与调用方注入函数（同名覆盖）。
 *
 * @param {Record<string, (...args: any[]) => *>} [injected]
 * @returns {Readonly<Record<string, Function>>}
 */
export function createFunctionTable(injected) {
  if (injected === undefined || injected === null) {
    return BUILTIN_FUNCTIONS;
  }
  if (typeof injected !== 'object') {
    throw engineError('type-error', 'functions must be an object', 0, '');
  }

  const table = { ...BUILTIN_FUNCTIONS };
  for (const [name, fn] of Object.entries(injected)) {
    if (typeof fn !== 'function') {
      throw engineError(
        'type-error',
        `injected function "${name}" must be a function`,
        0,
        '',
      );
    }
    table[name] = fn;
  }
  return Object.freeze(table);
}
