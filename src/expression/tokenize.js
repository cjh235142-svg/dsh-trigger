/**
 * 词法分析（设计文档 §2）。
 *
 * Token 形状：{ type, value, start }；start 是 0-based 字符偏移。
 * 不使用任何第三方依赖，也不做变量名/作用域校验。
 */

import { engineError } from './errors.js';

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);

const OPERATORS = [
  '||', '&&', '|', '^', '&', '==', '!=', '<', '<=', '>', '>=',
  '+', '-', '*', '/', '%', '!', '~', '(', ')', ',', ';', '=', '?', ':',
].sort((a, b) => b.length - a.length);

const NULL_KEYWORDS = new Set(['null', 'None', 'none']);

const NUMBER_RE = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/;

function isDigit(char) {
  return char >= '0' && char <= '9';
}

function isIdentifierStart(char) {
  return (char >= 'A' && char <= 'Z')
    || (char >= 'a' && char <= 'z')
    || char === '_';
}

function isIdentifierPart(char) {
  return isIdentifierStart(char) || isDigit(char) || char === '.';
}

function isHex(char) {
  return isDigit(char)
    || (char >= 'a' && char <= 'f')
    || (char >= 'A' && char <= 'F');
}

function fail(code, message, position, source) {
  throw engineError(code, message, position, source);
}

/** @returns {{token: object, end: number}} */
function readString(source, start) {
  const quote = source[start];
  let i = start + 1;
  let value = '';

  while (i < source.length) {
    const char = source[i];

    if (char === quote) {
      return { token: { type: 'string', value, start }, end: i + 1 };
    }

    if (char === '\\') {
      const escapeStart = i;
      i += 1;
      if (i >= source.length) {
        fail('unterminated-string', 'unterminated string literal', start, source);
      }

      const escaped = source[i];
      switch (escaped) {
        case '\\':
          value += '\\';
          i += 1;
          break;
        case "'":
          value += "'";
          i += 1;
          break;
        case '"':
          value += '"';
          i += 1;
          break;
        case 'n':
          value += '\n';
          i += 1;
          break;
        case 'r':
          value += '\r';
          i += 1;
          break;
        case 't':
          value += '\t';
          i += 1;
          break;
        case 'u': {
          const hex = source.slice(i + 1, i + 5);
          if (hex.length !== 4 || ![...hex].every(isHex)) {
            fail('parse-error', 'invalid unicode escape', escapeStart, source);
          }
          value += String.fromCharCode(Number.parseInt(hex, 16));
          i += 5;
          break;
        }
        default:
          fail('parse-error', `unknown escape sequence \\${escaped}`, escapeStart, source);
      }
      continue;
    }

    value += char;
    i += 1;
  }

  fail('unterminated-string', 'unterminated string literal', start, source);
}

/** @returns {{token: object, end: number}} */
function readNumber(source, start) {
  const match = NUMBER_RE.exec(source.slice(start));
  const text = match[0];
  const end = start + text.length;
  const next = source[end];

  // 数字后紧跟标识符字符或点号，不是两个合法 token 的拼接，而是非法数字。
  if (next !== undefined && isIdentifierPart(next)) {
    fail('parse-error', `invalid number literal near "${text}${next}"`, start, source);
  }

  return { token: { type: 'number', value: Number(text), start }, end };
}

/** @returns {{token: object, end: number}} */
function readVariable(source, start) {
  let i = start + 2;
  while (i < source.length && source[i] !== '}') {
    i += 1;
  }
  if (i >= source.length) {
    fail('unterminated-variable', 'unterminated ${...} variable', start, source);
  }

  return {
    token: {
      type: 'variable',
      value: source.slice(start + 2, i).trim(),
      start,
    },
    end: i + 1,
  };
}

/**
 * 把表达式源码切分成 token 数组（末尾带 eof token）。
 *
 * @param {string} source
 * @returns {Array<{type: string, value: *, start: number}>}
 */
export function tokenize(source) {
  if (typeof source !== 'string') {
    fail('parse-error', 'expression source must be a string', 0, String(source ?? ''));
  }

  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const char = source[i];

    if (WHITESPACE.has(char)) {
      i += 1;
      continue;
    }

    if (isDigit(char)) {
      const { token, end } = readNumber(source, i);
      tokens.push(token);
      i = end;
      continue;
    }

    if (isIdentifierStart(char)) {
      let end = i + 1;
      while (end < source.length && isIdentifierPart(source[end])) {
        end += 1;
      }
      const name = source.slice(i, end);
      if (name === 'true' || name === 'false') {
        tokens.push({ type: 'boolean', value: name === 'true', start: i });
      } else if (NULL_KEYWORDS.has(name)) {
        tokens.push({ type: 'null', value: null, start: i });
      } else {
        tokens.push({ type: 'identifier', value: name, start: i });
      }
      i = end;
      continue;
    }

    if (char === "'" || char === '"') {
      const { token, end } = readString(source, i);
      tokens.push(token);
      i = end;
      continue;
    }

    if (char === '$') {
      if (source[i + 1] !== '{') {
        fail('parse-error', 'unexpected "$"; variables must use ${...}', i, source);
      }
      const { token, end } = readVariable(source, i);
      tokens.push(token);
      i = end;
      continue;
    }

    let operator = null;
    for (const candidate of OPERATORS) {
      if (source.startsWith(candidate, i)) {
        operator = candidate;
        break;
      }
    }
    if (operator === null) {
      fail('parse-error', `unexpected character "${char}"`, i, source);
    }

    tokens.push({ type: 'operator', value: operator, start: i });
    i += operator.length;
  }

  tokens.push({ type: 'eof', value: null, start: source.length });
  return tokens;
}
