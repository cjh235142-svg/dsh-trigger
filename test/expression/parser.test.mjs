import test from 'node:test';
import assert from 'node:assert/strict';

import { parse, ExpressionError } from '../../src/expression/index.js';

const expr = (source) => parse(source, { mode: 'filter' }).statements[0];
const action = (source) => parse(source, { mode: 'action' }).statements;

function shape(node) {
  switch (node.type) {
    case 'literal':
      return JSON.stringify(node.value);
    case 'variable':
      return node.name;
    case 'unary':
      return `${node.op}(${shape(node.argument)})`;
    case 'binary':
      return `(${shape(node.left)} ${node.op} ${shape(node.right)})`;
    case 'call':
      return `${node.name}(${node.args.map(shape).join(',')})`;
    case 'assign':
      return `${node.name}=${shape(node.expression)}`;
    default:
      throw new Error(`unknown node type ${node.type}`);
  }
}

test('program node has the documented shape', () => {
  const program = parse('1 + 2', { mode: 'filter' });
  assert.equal(program.type, 'program');
  assert.equal(program.mode, 'filter');
  assert.equal(program.source, '1 + 2');
  assert.equal(program.statements.length, 1);
  assert.equal(program.statements[0].type, 'binary');
});

test('defaults to filter mode', () => {
  assert.equal(parse('1').mode, 'filter');
});

test('arithmetic precedence and left associativity', () => {
  assert.equal(shape(expr('1 + 2 * 3')), '(1 + (2 * 3))');
  assert.equal(shape(expr('1 - 2 - 3')), '((1 - 2) - 3)');
  assert.equal(shape(expr('1 * 2 + 3 / 4')), '((1 * 2) + (3 / 4))');
  assert.equal(shape(expr('(1 + 2) * 3')), '((1 + 2) * 3)');
});

test('unary operators bind tighter than binary operators and nest right', () => {
  assert.equal(shape(expr('-a * b')), '(-(a) * b)');
  assert.equal(shape(expr('!!a')), '!(!(a))');
  assert.equal(shape(expr('~-1')), '~(-(1))');
  assert.equal(shape(expr('-(1 + 2)')), '-((1 + 2))');
});

test('bitwise, equality, relational and logical precedence match the table', () => {
  assert.equal(shape(expr('1 | 2 ^ 3 & 4')), '(1 | (2 ^ (3 & 4)))');
  assert.equal(shape(expr('a == b && c || d')), '(((a == b) && c) || d)');
  assert.equal(shape(expr('1 < 2 == true')), '((1 < 2) == true)');
  assert.equal(shape(expr('a | b == c')), '(a | (b == c))');
  assert.equal(shape(expr('true || false && true')), '(true || (false && true))');
});

test('AST nodes carry 0-based start offsets', () => {
  assert.deepEqual(expr('1 + 2 * 3'), {
    type: 'binary',
    op: '+',
    left: { type: 'literal', value: 1, start: 0 },
    right: {
      type: 'binary',
      op: '*',
      left: { type: 'literal', value: 2, start: 4 },
      right: { type: 'literal', value: 3, start: 8 },
      start: 4,
      opStart: 6,
    },
    start: 0,
    opStart: 2,
  });
  assert.deepEqual(expr('!x'), {
    type: 'unary',
    op: '!',
    argument: { type: 'variable', name: 'x', start: 1 },
    start: 0,
  });
});

test('empty ${} is a None literal, not an empty variable', () => {
  assert.deepEqual(expr('${}'), { type: 'literal', value: null, start: 0 });
  assert.deepEqual(expr('${   }'), { type: 'literal', value: null, start: 0 });
  assert.deepEqual(expr('${true}'), { type: 'variable', name: 'true', start: 0 });
});

test('bare identifiers followed by ( become calls; ${name}( does not', () => {
  assert.equal(shape(expr('f()')), 'f()');
  assert.equal(shape(expr('f(1, g(2 + 3), h())')), 'f(1,g((2 + 3)),h())');
  assert.throws(
    () => expr('${f}(1)'),
    (error) => error instanceof ExpressionError && error.code === 'unexpected-token',
  );
});

test('rejects malformed calls and operands with unexpected-token', () => {
  for (const source of ['f(1,)', 'f(1', '()', '1 +', ',', ')', 'f(,1)', '1 2']) {
    assert.throws(
      () => expr(source),
      (error) => error instanceof ExpressionError && error.code === 'unexpected-token',
      `expected unexpected-token for ${source}`,
    );
  }
});

test('filter mode requires exactly one expression and no semicolons', () => {
  for (const source of ['', '   ', '1;', '1; 2', ';1']) {
    assert.throws(
      () => parse(source, { mode: 'filter' }),
      (error) => error instanceof ExpressionError,
      `expected an error for ${source}`,
    );
  }
  assert.throws(
    () => parse('', { mode: 'filter' }),
    (error) => error.code === 'parse-error',
  );
  assert.throws(
    () => parse('1; 2', { mode: 'filter' }),
    (error) => error.code === 'unexpected-token',
  );
});

test('filter mode rejects assignment with write-not-allowed', () => {
  assert.throws(
    () => parse('x = 1', { mode: 'filter' }),
    (error) => error instanceof ExpressionError
      && error.code === 'write-not-allowed'
      && error.position === 2,
  );
});

test('action mode parses zero or more statements and ignores empty statements', () => {
  assert.deepEqual(action(''), []);
  assert.deepEqual(action('   '), []);
  assert.deepEqual(action(';'), []);
  assert.deepEqual(action(' ;; ; '), []);
  assert.deepEqual(action('x = 1; y = x + 1;').map(shape), ['x=1', 'y=(x + 1)']);
  assert.deepEqual(action('x = 1;;y = 2').map(shape), ['x=1', 'y=2']);
  assert.deepEqual(action('1; 2; 3').map(shape), ['1', '2', '3']);
});

test('action assignment accepts ${...} lvalues and passes the name unchanged', () => {
  const [statement] = action('${global/x} = 1');
  assert.equal(statement.type, 'assign');
  assert.equal(statement.name, 'global/x');
  assert.equal(statement.start, 0);
});

test('invalid assignment targets raise invalid-assignment', () => {
  for (const source of ['1 = 2', '${} = 1', 'true = 1', '"x" = 1', '${   } = 1']) {
    assert.throws(
      () => action(source),
      (error) => error instanceof ExpressionError && error.code === 'invalid-assignment',
      `expected invalid-assignment for ${source}`,
    );
  }
});

test('action mode rejects missing separators and chained assignment', () => {
  for (const source of ['x = 1 y = 2', 'x = y = 1']) {
    assert.throws(
      () => action(source),
      (error) => error instanceof ExpressionError && error.code === 'unexpected-token',
    );
  }
});

test('invalid mode raises parse-error', () => {
  assert.throws(
    () => parse('1', { mode: 'template' }),
    (error) => error instanceof ExpressionError
      && error.code === 'parse-error'
      && error.position === 0,
  );
});

test('assignment inside a grouped filter expression is still write-not-allowed', () => {
  assert.throws(
    () => parse('(x = 1)', { mode: 'filter' }),
    (error) => error instanceof ExpressionError && error.code === 'write-not-allowed',
  );
});

test('non-variable assignment targets in action mode are invalid-assignment', () => {
  for (const source of ['f() = 1', '(x) = 1', '1 + 1 = 2']) {
    assert.throws(
      () => action(source),
      (error) => error instanceof ExpressionError && error.code === 'invalid-assignment',
      source,
    );
  }
});
