/**
 * dsh-trigger 表达式引擎（B01）公共入口。
 *
 * 无状态：不缓存 AST、不缓存变量值/函数结果；只提供 compile/evaluate/render。
 * 同步 API，不使用 eval/new Function，不依赖其他模块。
 */

import { ExpressionError } from './errors.js';
import { tokenize } from './tokenize.js';
import { parse } from './parser.js';
import { evaluateProgram } from './evaluate.js';
import {
  BUILTIN_FUNCTIONS,
  BUILTIN_SIGNATURES,
  createCallValidator,
  createFunctionTable,
  createSignatureTable,
} from './functions.js';
import { renderTemplate, validateTemplate } from './template.js';

/**
 * 编译表达式源码。
 *
 * @param {string} source
 * @param {{mode?: 'filter'|'action'}} [options]
 */
export function compile(source, options) {
  const mode = options?.mode === undefined ? 'filter' : options.mode;
  const extraSignatures = options?.signatures;
  const signatures = extraSignatures === undefined
    ? BUILTIN_SIGNATURES
    : createSignatureTable(extraSignatures);
  // 默认保持旧的宽松语义（未知函数在运行期报错）；B16/B19 装配的引擎显式 strict。
  const strict = options?.strictCalls === true;
  return parse(source, {
    ...options,
    validateCall: createCallValidator(signatures, { mode, strict, source }),
  });
}

/**
 * 求值一个已编译的 Program。
 * filter 模式的顶层 None 转换为 false；action 模式保留 None。
 *
 * @param {object} program
 * @param {object} [context]
 */
export function evaluate(program, context) {
  const value = evaluateProgram(program, context, BUILTIN_FUNCTIONS);
  return program.mode === 'filter' && value === null ? false : value;
}

/**
 * 渲染 {{ }} 提示词模板。
 *
 * @param {string} template
 * @param {object} [context]
 * @returns {string}
 */
export function render(template, context) {
  return renderTemplate(template, context, BUILTIN_FUNCTIONS);
}

/**
 * 创建一个带自定义函数表的表达式引擎。
 *
 * @param {{
 *   functions?: Record<string, (...args: any[]) => *>,
 *   signatures?: Record<string, object>,
 *   strictCalls?: boolean,
 * }} [options]
 * @returns {{
 *   compile: (source: string, options?: {mode?: 'filter'|'action'}) => object,
 *   evaluate: (program: object, context?: object) => *,
 *   render: (template: string, context?: object) => string,
 * }}
 */
export function createExpressionEngine(options = {}) {
  const functions = createFunctionTable(options?.functions);
  const signatures = createSignatureTable(options?.signatures);
  const strictCalls = options?.strictCalls === true;

  return {
    compile(source, compileOptions) {
      const mode = compileOptions?.mode === undefined ? 'filter' : compileOptions.mode;
      return parse(source, {
        ...compileOptions,
        validateCall: createCallValidator(signatures, { mode, strict: strictCalls, source }),
      });
    },

    evaluate(program, context) {
      const value = evaluateProgram(program, context, functions);
      return program.mode === 'filter' && value === null ? false : value;
    },

    render(template, context) {
      return renderTemplate(template, context, functions);
    },
  };
}

export { tokenize, parse, validateTemplate, ExpressionError };
