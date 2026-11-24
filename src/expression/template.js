/**
 * {{ }} 模板扫描与渲染（设计文档 §6）。
 *
 * 每一段表达式按 filter 模式编译，使用原样求值（顶层 None 渲染成空串，
 * 而不是 public evaluate 的 false）。模板只渲染一次。
 */

import { parse } from './parser.js';
import { evaluateProgram } from './evaluate.js';
import { BUILTIN_FUNCTIONS } from './functions.js';
import { engineError, isEngineError } from './errors.js';

/** 跳过一个字符串字面量；返回结束引号之后的偏移（未闭合时返回文本结尾）。 */
function skipString(text, start) {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === quote) {
      return i + 1;
    }
    i += 1;
  }
  return text.length;
}

/**
 * 从 start 开始查找第一个在字符串外、且不在 ${...} 内部的 }}。
 * 找不到返回 -1。
 */
function findTemplateClose(text, start) {
  let i = start;
  while (i < text.length) {
    const char = text[i];

    if (char === "'" || char === '"') {
      i = skipString(text, i);
      continue;
    }

    if (char === '$' && text[i + 1] === '{') {
      const end = text.indexOf('}', i + 2);
      if (end === -1) {
        return -1;
      }
      i = end + 1;
      continue;
    }

    if (char === '}' && text[i + 1] === '}') {
      return i;
    }

    i += 1;
  }
  return -1;
}

function rethrowWithOffset(error, offset, template) {
  if (isEngineError(error)) {
    throw engineError(
      error.code,
      error.message,
      offset + error.position,
      template,
    );
  }
  // Context / 注入函数抛出的异常原样传播。
  throw error;
}

function formatValue(value, position, template) {
  if (value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  throw engineError('type-error', 'template expression produced a non-scalar value', position, template);
}

/**
 * 只做语法校验：扫描 `{{ }}` 并对每段表达式执行 filter 模式编译，不求值。
 *
 * 创建期调用，让模板语法错误尽早失败（E2E D-04）；运行期 render 仍是最终防线。
 *
 * @param {string} template
 * @returns {void}
 */
export function validateTemplate(template) {
  if (typeof template !== 'string') {
    throw engineError(
      'invalid-value',
      'template must be a string',
      0,
      String(template ?? ''),
    );
  }

  let cursor = 0;
  while (cursor < template.length) {
    const open = template.indexOf('{{', cursor);
    if (open === -1) {
      return;
    }

    const close = findTemplateClose(template, open + 2);
    if (close === -1) {
      throw engineError(
        'unterminated-template',
        'unterminated {{ ... }} template expression',
        open,
        template,
      );
    }

    const expressionSource = template.slice(open + 2, close);
    if (expressionSource.trim() !== '') {
      try {
        parse(expressionSource, { mode: 'filter' });
      } catch (error) {
        rethrowWithOffset(error, open + 2, template);
      }
    }

    cursor = close + 2;
  }
}

/**
 * 渲染 {{ }} 模板。
 *
 * @param {string} template
 * @param {object} [context]
 * @param {Record<string, Function>} [functions]
 * @returns {string}
 */
export function renderTemplate(template, context, functions = BUILTIN_FUNCTIONS) {
  if (typeof template !== 'string') {
    throw engineError(
      'invalid-value',
      'template must be a string',
      0,
      String(template ?? ''),
    );
  }

  let output = '';
  let cursor = 0;

  while (cursor < template.length) {
    const open = template.indexOf('{{', cursor);
    if (open === -1) {
      output += template.slice(cursor);
      break;
    }

    output += template.slice(cursor, open);

    const close = findTemplateClose(template, open + 2);
    if (close === -1) {
      throw engineError(
        'unterminated-template',
        'unterminated {{ ... }} template expression',
        open,
        template,
      );
    }

    const expressionSource = template.slice(open + 2, close);
    if (expressionSource.trim() !== '') {
      const expressionStart = open + 2;
      let value;
      try {
        const program = parse(expressionSource, { mode: 'filter' });
        value = evaluateProgram(program, context, functions);
      } catch (error) {
        rethrowWithOffset(error, expressionStart, template);
      }
      output += formatValue(value, expressionStart, template);
    }

    cursor = close + 2;
  }

  return output;
}
