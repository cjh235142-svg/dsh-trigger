import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createExpressionEngine,
  compile,
  evaluate,
  render,
  tokenize,
  ExpressionError,
} from '../../src/expression/index.js';

function capture(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected an error');
}

test('ExpressionError exposes the documented fields', () => {
  const error = capture(() => compile('1 + @'));
  assert.ok(error instanceof ExpressionError);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'ExpressionError');
  assert.equal(typeof error.message, 'string');
  assert.equal(typeof error.code, 'string');
  assert.equal(typeof error.position, 'number');
  assert.equal(typeof error.source, 'string');
});

test('all documented error codes are reachable', () => {
  const cases = [
    ['parse-error', () => compile('1 + @')],
    ['unexpected-token', () => compile('1 +')],
    ['unterminated-string', () => compile('"abc')],
    ['unterminated-variable', () => compile('${abc')],
    ['unterminated-template', () => render('a {{ b')],
    ['invalid-assignment', () => compile('1 = 2', { mode: 'action' })],
    ['write-not-allowed', () => compile('x = 1')],
    ['unknown-function', () => evaluate(compile('nope()'))],
    ['missing-context', () => evaluate(compile('x'), {})],
    ['type-error', () => evaluate(compile('1 + "x"'), {})],
    ['invalid-value', () => evaluate(null)],
  ];

  for (const [code, fn] of cases) {
    const error = capture(fn);
    assert.ok(error instanceof ExpressionError, `${code}: ${error}`);
    assert.equal(error.code, code);
    assert.equal(typeof error.position, 'number', code);
    assert.equal(typeof error.source, 'string', code);
  }
});

test('parse errors carry the original source and a position', () => {
  const error = capture(() => compile('1 + @'));
  assert.equal(error.code, 'parse-error');
  assert.equal(error.position, 4);
  assert.equal(error.source, '1 + @');
});

test('unknown function errors point at the call start', () => {
  const error = capture(() => evaluate(compile('1 + nope(2)'), {}));
  assert.equal(error.code, 'unknown-function');
  assert.equal(error.position, 4);
  assert.equal(error.source, '1 + nope(2)');
});

test('unterminated string errors point at the opening quote', () => {
  const error = capture(() => compile('x + "abc'));
  assert.equal(error.code, 'unterminated-string');
  assert.equal(error.position, 4);
  assert.equal(error.source, 'x + "abc');
});

test('engine instances share the ExpressionError class', () => {
  const engine = createExpressionEngine();
  assert.throws(
    () => engine.compile('1 + @'),
    (error) => error instanceof ExpressionError,
  );
  assert.throws(
    () => engine.evaluate(engine.compile('x'), {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
});
