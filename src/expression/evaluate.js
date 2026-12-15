/**
 * AST 解释器与运算语义（设计文档 §4）。
 *
 * 只处理标量：None(null) / boolean / number / string。
 * 除 && / || 外，所有一元/二元运算与函数参数都正常求值；
 * 非赋值节点实际求值到 None 时结果为 None。
 */

import { engineError } from './errors.js';
import { BUILTIN_FUNCTIONS } from './functions.js';

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * 允许接收 None 参数的内置函数（"None 短路"的豁免名单）。
 *
 * 默认语义：函数参数实际求值到 None → 不调用函数、返回 None。
 * `isNone` 必须能收到 None，否则永远返回 None、无法用于判空。
 */
const NONE_ARG_TOLERANT_FUNCTIONS = new Set(['isNone', 'default', 'storeKey']);

function isScalar(value) {
  return value === null
    || typeof value === 'boolean'
    || typeof value === 'number'
    || typeof value === 'string';
}

function describe(value) {
  if (value === null) {
    return 'None';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value;
}

function assertProgram(program) {
  const source = typeof program?.source === 'string' ? program.source : '';
  const valid = program !== null
    && typeof program === 'object'
    && program.type === 'program'
    && (program.mode === 'filter' || program.mode === 'action')
    && Array.isArray(program.statements)
    && typeof program.source === 'string'
    && (program.mode !== 'filter' || program.statements.length === 1);

  if (!valid) {
    throw engineError(
      'invalid-value',
      'evaluate() expects a program returned by compile()',
      0,
      source,
    );
  }
}

/**
 * 原样求值一个 Program，不做 filter 顶层 None -> false 的转换。
 * 模板渲染使用这个函数，再单独把顶层 None 渲染成空串。
 *
 * @param {object} program compile/parse 的返回值
 * @param {object} [context]
 * @param {Record<string, Function>} [functions]
 * @returns {null|boolean|number|string}
 */
export function evaluateProgram(program, context, functions = BUILTIN_FUNCTIONS) {
  assertProgram(program);

  const ctx = context ?? {};
  const source = program.source;
  const mode = program.mode;
  const table = functions ?? BUILTIN_FUNCTIONS;

  const fail = (code, message, position) => {
    throw engineError(code, message, position, source);
  };

  const normalize = (value, position) => {
    if (value === undefined) {
      return null;
    }
    if (!isScalar(value)) {
      fail('type-error', `expected a scalar value, got ${describe(value)}`, position);
    }
    return value;
  };

  const requireMethod = (name, position) => {
    const method = ctx[name];
    if (typeof method !== 'function') {
      fail('missing-context', `context.${name}() is required`, position);
    }
    return method;
  };

  const typeError = (op, position, left, right) => {
    if (right === undefined) {
      fail('type-error', `operator "${op}" cannot be applied to ${describe(left)}`, position);
    }
    fail(
      'type-error',
      `operator "${op}" cannot be applied to ${describe(left)} and ${describe(right)}`,
      position,
    );
  };

  const applyBinary = (node, left, right) => {
    const { op, start } = node;
    const errorPosition = node.opStart ?? start;

    switch (op) {
      case '+':
      case '-':
      case '*':
      case '/':
      case '%': {
        if (typeof left !== 'number' || typeof right !== 'number') {
          return typeError(op, errorPosition, left, right);
        }
        if ((op === '/' || op === '%') && right === 0) {
          return null;
        }
        if (op === '+') return left + right;
        if (op === '-') return left - right;
        if (op === '*') return left * right;
        if (op === '/') return left / right;
        return left % right;
      }

      case '&':
      case '|':
      case '^': {
        if (typeof left !== 'number' || typeof right !== 'number') {
          return typeError(op, errorPosition, left, right);
        }
        if (op === '&') return left & right;
        if (op === '|') return left | right;
        return left ^ right;
      }

      case '==':
        return left === right;

      case '!=':
        return left !== right;

      case '<':
      case '<=':
      case '>':
      case '>=': {
        const comparable = (typeof left === 'number' && typeof right === 'number')
          || (typeof left === 'string' && typeof right === 'string');
        if (!comparable) {
          return false;
        }
        if (op === '<') return left < right;
        if (op === '<=') return left <= right;
        if (op === '>') return left > right;
        return left >= right;
      }

      default:
        return fail('invalid-value', `unsupported binary operator "${op}"`, start);
    }
  };

  const evaluateNode = (node) => {
    if (node === null || typeof node !== 'object') {
      return fail('invalid-value', 'encountered an invalid AST node', 0);
    }

    switch (node.type) {
      case 'literal': {
        if (!isScalar(node.value)) {
          return fail('invalid-value', 'literal is not a scalar', node.start ?? 0);
        }
        return node.value;
      }

      case 'variable': {
        if (typeof node.name !== 'string') {
          return fail('invalid-value', 'variable name must be a string', node.start ?? 0);
        }
        const getVar = requireMethod('getVar', node.start);
        return normalize(getVar.call(ctx, node.name), node.start);
      }

      case 'unary': {
        const value = evaluateNode(node.argument);
        if (value === null) {
          return null;
        }
        switch (node.op) {
          case '!':
            return typeof value === 'boolean'
              ? !value
              : typeError('!', node.start, value);
          case '-':
            return typeof value === 'number'
              ? -value
              : typeError('-', node.start, value);
          case '~':
            return typeof value === 'number'
              ? ~value
              : typeError('~', node.start, value);
          default:
            return fail('invalid-value', `unsupported unary operator "${node.op}"`, node.start);
        }
      }

      case 'ternary': {
        // 只认 true 走 consequent；其余（false/None/数字/字符串）一律走 alternate（不做 JS truthy）。
        const condition = evaluateNode(node.condition);
        return condition === true
          ? evaluateNode(node.consequent)
          : evaluateNode(node.alternate);
      }

      case 'binary': {
        const { op } = node;

        if (op === '&&') {
          const left = evaluateNode(node.left);
          if (left === false) {
            return false;
          }
          if (left === null) {
            return null;
          }
          if (left !== true) {
            return typeError(op, node.left.start, left);
          }
          const right = evaluateNode(node.right);
          if (right === true || right === false || right === null) {
            return right;
          }
          return typeError(op, node.right.start, left, right);
        }

        if (op === '||') {
          const left = evaluateNode(node.left);
          if (left === true) {
            return true;
          }
          if (left === false) {
            const right = evaluateNode(node.right);
            if (right === true || right === false || right === null) {
              return right;
            }
            return typeError(op, node.right.start, left, right);
          }
          if (left === null) {
            // 左侧 None 当 false，右侧仍求值并做类型检查，但结果固定为 None。
            const right = evaluateNode(node.right);
            if (right === true || right === false || right === null) {
              return null;
            }
            return typeError(op, node.right.start, left, right);
          }
          return typeError(op, node.left.start, left);
        }

        const left = evaluateNode(node.left);
        const right = evaluateNode(node.right);
        if (left === null || right === null) {
          return null;
        }
        return applyBinary(node, left, right);
      }

      case 'call': {
        const args = node.args.map((argument) => evaluateNode(argument));
        if (
          args.some((argument) => argument === null)
          && !NONE_ARG_TOLERANT_FUNCTIONS.has(node.name)
        ) {
          return null;
        }

        if (hasOwn(table, node.name) && typeof table[node.name] === 'function') {
          return normalize(table[node.name](...args), node.start);
        }

        const filterSpecial =
          mode === 'filter'
          && typeof ctx.isFilterSpecial === 'function'
          && ctx.isFilterSpecial(node.name) === true;
        if (mode === 'action' || filterSpecial) {
          if (typeof ctx.callSpecial !== 'function') {
            return fail(
              'missing-context',
              'context.callSpecial() is required to resolve special functions',
              node.start,
            );
          }
          return normalize(ctx.callSpecial.call(ctx, node.name, args), node.start);
        }

        return fail('unknown-function', `unknown function "${node.name}"`, node.start);
      }

      case 'assign': {
        const value = evaluateNode(node.expression);
        const setVar = requireMethod('setVar', node.start);
        setVar.call(ctx, node.name, value);
        return null;
      }

      default:
        return fail('invalid-value', `unsupported AST node type "${node.type}"`, node.start ?? 0);
    }
  };

  let result = null;
  for (const statement of program.statements) {
    result = evaluateNode(statement);
  }
  return result;
}

/** 底层求值别名：与 index.js 的 evaluate 不同，不做 filter 顶层 None -> false 转换。 */
export const evaluate = evaluateProgram;
