/**
 * 语法分析（设计文档 §3）。
 *
 * 递归下降 + 优先级爬升，产出纯数据 AST；不使用 eval/new Function。
 * filter 模式必须恰好一个 expression；action 模式允许 0+ 个语句。
 */

import { tokenize } from './tokenize.js';
import { engineError } from './errors.js';

const BINARY_PRECEDENCE = Object.freeze({
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '<=': 7,
  '>': 7,
  '>=': 7,
  '+': 8,
  '-': 8,
  '*': 9,
  '/': 9,
  '%': 9,
});

const UNARY_OPERATORS = new Set(['!', '-', '~']);

class Parser {
  constructor(tokens, source, mode, validateCall = undefined) {
    this.tokens = tokens;
    this.source = source;
    this.mode = mode;
    this.validateCall = typeof validateCall === 'function' ? validateCall : undefined;
    this.index = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.index + offset];
  }

  advance() {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  atEof() {
    return this.peek().type === 'eof';
  }

  checkOp(value) {
    const token = this.peek();
    return token.type === 'operator' && token.value === value;
  }

  matchOp(value) {
    if (!this.checkOp(value)) {
      return false;
    }
    this.advance();
    return true;
  }

  expectOp(value) {
    if (!this.matchOp(value)) {
      this.unexpected(`expected "${value}"`);
    }
  }

  fail(code, message, position) {
    throw engineError(code, message, position, this.source);
  }

  unexpected(message = 'unexpected token') {
    const token = this.peek();
    this.fail('unexpected-token', message, token.start);
  }

  parseProgram() {
    const statements = this.mode === 'action'
      ? this.parseActionStatements()
      : this.parseFilterStatement();

    return {
      type: 'program',
      mode: this.mode,
      source: this.source,
      statements,
    };
  }

  parseFilterStatement() {
    if (this.atEof()) {
      this.fail('parse-error', 'expression source must not be empty', 0);
    }

    const expression = this.parseTernary();
    if (!this.atEof()) {
      this.unexpected('unexpected trailing token');
    }
    return [expression];
  }

  parseActionStatements() {
    const statements = [];

    while (!this.atEof()) {
      if (this.matchOp(';')) {
        continue;
      }

      statements.push(this.parseStatement());
      if (this.atEof()) {
        break;
      }
      if (!this.matchOp(';')) {
        this.unexpected('expected ";" between statements');
      }
    }

    return statements;
  }

  parseStatement() {
    const first = this.peek();
    const second = this.peek(1);

    if (second.type === 'operator' && second.value === '=') {
      if (first.type !== 'variable' && first.type !== 'identifier') {
        this.fail('invalid-assignment', 'assignment target must be a variable', first.start);
      }
      if (first.type === 'variable' && first.value === '') {
        this.fail('invalid-assignment', 'empty ${} cannot be assigned', first.start);
      }

      this.advance();
      this.advance();
      const expression = this.parseTernary();
      return {
        type: 'assign',
        name: first.value,
        expression,
        start: first.start,
      };
    }

    const expression = this.parseTernary();
    if (this.checkOp('=')) {
      this.fail('invalid-assignment', 'assignment target must be a variable', expression.start);
    }
    return expression;
  }

  parseTernary() {
    const condition = this.parseExpression();
    if (!this.matchOp('?')) {
      return condition;
    }
    const consequent = this.parseTernary();
    this.expectOp(':');
    const alternate = this.parseTernary();
    return {
      type: 'ternary',
      condition,
      consequent,
      alternate,
      start: condition.start,
    };
  }

  parseExpression(minPrecedence = 1) {
    let left = this.parseUnary();

    while (true) {
      const token = this.peek();
      if (token.type !== 'operator') {
        break;
      }
      if (this.mode === 'filter' && token.value === '=') {
        this.fail('write-not-allowed', 'assignment is not allowed in filter/template mode', token.start);
      }
      const precedence = BINARY_PRECEDENCE[token.value];
      if (precedence === undefined || precedence < minPrecedence) {
        break;
      }

      this.advance();
      const right = this.parseExpression(precedence + 1);
      left = {
        type: 'binary',
        op: token.value,
        left,
        right,
        start: left.start,
        opStart: token.start,
      };
    }

    return left;
  }

  parseUnary() {
    const token = this.peek();
    if (token.type === 'operator' && UNARY_OPERATORS.has(token.value)) {
      this.advance();
      return {
        type: 'unary',
        op: token.value,
        argument: this.parseUnary(),
        start: token.start,
      };
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.peek();

    switch (token.type) {
      case 'number':
      case 'string':
      case 'boolean':
      case 'null':
        this.advance();
        return { type: 'literal', value: token.value, start: token.start };

      case 'variable':
        this.advance();
        if (token.value === '') {
          return { type: 'literal', value: null, start: token.start };
        }
        return { type: 'variable', name: token.value, start: token.start };

      case 'identifier':
        this.advance();
        if (this.checkOp('(')) {
          return this.parseCall(token);
        }
        return { type: 'variable', name: token.value, start: token.start };

      case 'operator':
        if (token.value === '(') {
          this.advance();
          if (this.checkOp(')')) {
            this.unexpected('empty parentheses');
          }
          const expression = this.parseTernary();
          this.expectOp(')');
          return expression;
        }
        this.unexpected('unexpected operator');
        break;

      case 'eof':
        this.unexpected('unexpected end of input');
        break;

      default:
        this.unexpected('unexpected token');
    }
  }

  parseCall(nameToken) {
    this.expectOp('(');
    const args = [];

    if (this.checkOp(')')) {
      this.advance();
      const node = { type: 'call', name: nameToken.value, args, start: nameToken.start };
      this.validateCall?.(node);
      return node;
    }

    while (true) {
      args.push(this.parseTernary());
      if (this.matchOp(',')) {
        continue;
      }
      if (this.matchOp(')')) {
        break;
      }
      this.unexpected('expected "," or ")" in argument list');
    }

    const node = { type: 'call', name: nameToken.value, args, start: nameToken.start };
    this.validateCall?.(node);
    return node;
  }
}

/**
 * 解析表达式/动作源码。
 *
 * @param {string} source
 * @param {{mode?: 'filter'|'action', validateCall?: (node: object) => void}} [options]
 * @returns {{type: 'program', mode: 'filter'|'action', source: string, statements: object[]}}
 */
export function parse(source, options = {}) {
  if (typeof source !== 'string') {
    throw engineError('parse-error', 'expression source must be a string', 0, String(source ?? ''));
  }

  const mode = options?.mode === undefined ? 'filter' : options.mode;
  if (mode !== 'filter' && mode !== 'action') {
    throw engineError('parse-error', `invalid mode "${String(mode)}"`, 0, source);
  }

  const parser = new Parser(tokenize(source), source, mode, options?.validateCall);
  return parser.parseProgram();
}
