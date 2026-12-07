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
});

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
