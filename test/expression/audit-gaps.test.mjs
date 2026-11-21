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

const runFilter = (source, context = {}) => evaluate(compile(source), context);
const runAction = (source, context = {}) => evaluate(compile(source, { mode: 'action' }), context);
const typeError = (error) => error instanceof ExpressionError && error.code === 'type-error';

test('non-logical binary operators evaluate both sides even when one is None', () => {
  const calls = [];
  const engine = createExpressionEngine({
    functions: {
      tick() {
        calls.push('tick');
        return 1;
      },
    },
  });

  assert.equal(engine.evaluate(engine.compile('None + tick()', { mode: 'action' }), {}), null);
  assert.equal(engine.evaluate(engine.compile('tick() + None', { mode: 'action' }), {}), null);
  assert.equal(engine.evaluate(engine.compile('None == tick()', { mode: 'action' }), {}), null);
  assert.deepEqual(calls, ['tick', 'tick', 'tick']);

  // 右值类型不合法也不影响“先求值再判 None”：None 优先返回。
  assert.equal(runAction('None + "x"'), null);
});

test('short-circuit suppresses missing variables and unknown functions', () => {
  assert.equal(runAction('false && missing', {}), false);
  assert.equal(runFilter('true || nope()', {}), true);
  assert.equal(runAction('None && missing', {}), null);
  assert.throws(
    () => runAction('None || missing', {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
});

test('template scanner skips escaped quotes inside {{ }}', () => {
  assert.equal(render('{{ "a\\"}}b" }}', {}), 'a"}}b');
  assert.equal(render("{{ 'a\\'}}b' }}", {}), "a'}}b");
});

test('template errors report full-template source and absolute position', () => {
  assert.throws(
    () => render('a {{1}} b {{nope()}}', {}),
    (error) => error instanceof ExpressionError
      && error.code === 'unknown-function'
      && error.position === 12
      && error.source === 'a {{1}} b {{nope()}}',
  );
});

test('public source inputs and parser close errors have stable positions', () => {
  for (const fn of [tokenize, parse]) {
    assert.throws(
      () => fn(123),
      (error) => error instanceof ExpressionError
        && error.code === 'parse-error'
        && error.position === 0,
    );
  }

  assert.throws(
    () => compile('(1'),
    (error) => error instanceof ExpressionError
      && error.code === 'unexpected-token'
      && error.position === 2,
  );
  assert.throws(
    () => compile('(1 + 2'),
    (error) => error instanceof ExpressionError
      && error.code === 'unexpected-token'
      && error.position === 6,
  );
});

test('assignment errors distinguish filter mode from bad action lvalues', () => {
  assert.throws(
    () => compile('${} = 1'),
    (error) => error instanceof ExpressionError
      && error.code === 'write-not-allowed'
      && error.position === 4,
  );
  assert.throws(
    () => compile('1 = 2', { mode: 'action' }),
    (error) => error instanceof ExpressionError
      && error.code === 'invalid-assignment'
      && error.position === 0,
  );
  assert.throws(
    () => compile('${} = 1', { mode: 'action' }),
    (error) => error instanceof ExpressionError
      && error.code === 'invalid-assignment'
      && error.position === 0,
  );
});

test('missing-context and type-error carry positions', () => {
  assert.throws(
    () => runFilter('x', {}),
    (error) => error instanceof ExpressionError
      && error.code === 'missing-context'
      && error.position === 0,
  );
  assert.throws(
    () => runFilter('1 + "x"'),
    (error) => error instanceof ExpressionError
      && error.code === 'type-error'
      && error.position === 2,
  );
});

test('function table configuration is validated', () => {
  assert.throws(
    () => createExpressionEngine({ functions: 1 }),
    (error) => error instanceof ExpressionError && error.code === 'type-error',
  );
  assert.throws(
    () => createExpressionEngine({ functions: { x: 1 } }),
    (error) => error instanceof ExpressionError && error.code === 'type-error',
  );
});

test('custom function tables are isolated per engine and from the default engine', () => {
  const custom = createExpressionEngine({ functions: { len: () => 99 } });
  assert.equal(custom.evaluate(custom.compile('len("abc")', { mode: 'action' }), {}), 99);
  assert.equal(runAction('len("abc")'), 3);
  assert.equal(runAction('len("abcd")'), 4);
});

test('prototype-chain names are not resolved as builtins', () => {
  for (const source of ['toString()', 'constructor()', 'hasOwnProperty("x")']) {
    assert.throws(
      () => runFilter(source),
      (error) => error instanceof ExpressionError && error.code === 'unknown-function',
    );
  }
  assert.throws(
    () => runAction('toString()', {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
});

test('operator and input edges', () => {
  assert.equal(runFilter('1 - 2'), -1);
  assert.throws(() => runAction('-"x"'), typeError);
  assert.throws(() => runAction('~"x"'), typeError);
  assert.throws(() => runAction('!"x"'), typeError);
  assert.throws(
    () => compile('x =', { mode: 'action' }),
    (error) => error instanceof ExpressionError && error.code === 'unexpected-token',
  );
});

test('function arguments evaluate left to right', () => {
  const calls = [];
  const engine = createExpressionEngine({
    functions: {
      mark(value) {
        calls.push(value);
        return value;
      },
      pair(a, b) {
        return a + b;
      },
    },
  });

  assert.equal(
    engine.evaluate(engine.compile('pair(mark(1), mark(2))', { mode: 'action' }), {}),
    3,
  );
  assert.deepEqual(calls, [1, 2]);
});

test('string literals may contain raw newlines', () => {
  assert.equal(runFilter('"a\nb"'), 'a\nb');
});
