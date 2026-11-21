import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createExpressionEngine,
  compile,
  evaluate,
  render,
  tokenize,
  parse,
  ExpressionError,
} from '../../src/expression/index.js';

test('top-level compile/evaluate/render work without a context when unused', () => {
  const program = compile('1 + 2', { mode: 'filter' });
  assert.equal(program.type, 'program');
  assert.equal(program.mode, 'filter');
  assert.equal(evaluate(program), 3);
  assert.equal(render('plain'), 'plain');
  assert.equal(render('{{1 + 2}}'), '3');
});

test('compile defaults to filter mode and supports action mode', () => {
  assert.equal(compile('1').mode, 'filter');
  assert.equal(compile('1', { mode: 'action' }).mode, 'action');
  assert.equal(evaluate(compile('', { mode: 'action' })), null);
});

test('invalid mode is rejected by compile', () => {
  assert.throws(
    () => compile('1', { mode: 'runtime' }),
    (error) => error instanceof ExpressionError && error.code === 'parse-error',
  );
});

test('program objects from compile are independent (no AST cache)', () => {
  const first = compile('1 + 2');
  const second = compile('1 + 2');
  assert.notEqual(first, second);
  assert.notEqual(first.statements[0], second.statements[0]);
  assert.deepEqual(first, second);
});

test('createExpressionEngine builds an isolated function table', () => {
  const engine = createExpressionEngine({ functions: { triple: (n) => n * 3 } });
  const program = engine.compile('triple(4)', { mode: 'action' });
  assert.equal(engine.evaluate(program, {}), 12);

  assert.throws(
    () => evaluate(program, {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
});

test('engine.render and top-level render agree for builtins', () => {
  const engine = createExpressionEngine();
  assert.equal(engine.render('{{ upper("ab") }}'), 'AB');
  assert.equal(render('{{ upper("ab") }}'), 'AB');
});

test('createExpressionEngine works with no arguments', () => {
  const engine = createExpressionEngine();
  assert.equal(engine.evaluate(engine.compile('len("abc")', { mode: 'action' }), {}), 3);
  assert.equal(engine.render('x'), 'x');
});

test('tokenize and parse are re-exported at the top level', () => {
  assert.equal(tokenize('1')[0].type, 'number');
  assert.equal(parse('1').type, 'program');
});

test('filter program with any invalid shape is invalid-value', () => {
  assert.throws(
    () => evaluate({ type: 'program', mode: 'filter', source: '1', statements: [] }),
    (error) => error instanceof ExpressionError && error.code === 'invalid-value',
  );
  assert.throws(
    () => evaluate({ type: 'program', mode: 'action', source: '', statements: 'nope' }),
    (error) => error instanceof ExpressionError && error.code === 'invalid-value',
  );
});

test('evaluation does not mutate the context or program', () => {
  const context = {
    getVar: () => 1,
  };
  const program = compile('x + 1');
  const before = JSON.stringify(program);
  const contextBefore = Object.keys(context).sort();

  assert.equal(evaluate(program, context), 2);
  assert.equal(JSON.stringify(program), before);
  assert.deepEqual(Object.keys(context).sort(), contextBefore);
});
