import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createExpressionEngine,
  compile,
  evaluate,
  ExpressionError,
} from '../../src/expression/index.js';

const engine = createExpressionEngine();
const call = (source) => engine.evaluate(engine.compile(source, { mode: 'action' }), {});

test('len returns UTF-16 code unit length and None for non-strings', () => {
  assert.equal(call('len("abc")'), 3);
  assert.equal(call('len("")'), 0);
  assert.equal(call('len("😀")'), 2);
  assert.equal(call('len(123)'), null);
  assert.equal(call('len()'), null);
});

test('case and trim functions', () => {
  assert.equal(call('lower("AbC")'), 'abc');
  assert.equal(call('upper("AbC")'), 'ABC');
  assert.equal(call('trim("  a b  ")'), 'a b');
  for (const source of ['lower(1)', 'upper(None)', 'trim(false)', 'lower()']) {
    assert.equal(call(source), null, source);
  }
});

test('contains / startsWith / endsWith are case-sensitive and total', () => {
  assert.equal(call('contains("hello", "ell")'), true);
  assert.equal(call('contains("hello", "ELL")'), false);
  assert.equal(call('startsWith("hello", "he")'), true);
  assert.equal(call('startsWith("hello", "HE")'), false);
  assert.equal(call('endsWith("hello", "lo")'), true);
  assert.equal(call('endsWith("hello", "LO")'), false);
  for (const source of [
    'contains("x", 1)',
    'contains(1, "x")',
    'startsWith("x")',
    'endsWith()',
  ]) {
    assert.equal(call(source), null, source);
  }
});

test('number parses decimal strings and passes numbers through', () => {
  assert.equal(call('number("42")'), 42);
  assert.equal(call('number(" 3.5 ")'), 3.5);
  assert.equal(call('number("-1e2")'), -100);
  assert.equal(call('number("+2")'), 2);
  assert.equal(call('number(7)'), 7);
});

test('number returns None for unparseable or non-string/number input', () => {
  for (const source of [
    'number("abc")',
    'number("")',
    'number("   ")',
    'number("0x10")',
    'number("Infinity")',
    'number("NaN")',
    'number(true)',
    'number()',
  ]) {
    assert.equal(call(source), null, source);
  }
});

test('string converts scalars and returns None for missing input', () => {
  assert.equal(call('string("x")'), 'x');
  assert.equal(call('string(12.5)'), '12.5');
  assert.equal(call('string(true)'), 'true');
  assert.equal(call('string(false)'), 'false');
  assert.equal(call('string(None)'), null);
  assert.equal(call('string()'), null);
});

test('abs handles numbers only', () => {
  assert.equal(call('abs(-3)'), 3);
  assert.equal(call('abs(3)'), 3);
  assert.equal(call('abs(0)'), 0);
  assert.equal(call('abs("3")'), null);
  assert.equal(call('abs(true)'), null);
  assert.equal(call('abs()'), null);
});

test('min/max use variadic numbers, with None for bad input', () => {
  assert.equal(call('min(3, 1, 2)'), 1);
  assert.equal(call('max(3, 1, 2)'), 3);
  assert.equal(call('min(5)'), 5);
  assert.equal(call('min()'), null);
  assert.equal(call('max()'), null);
  assert.equal(call('min(1, "2")'), null);
  assert.equal(call('max(true, 1)'), null);
});

test('builtins are total: bad input returns None rather than throwing', () => {
  assert.doesNotThrow(() => call('len(1, true, "x")'));
  assert.equal(call('len(1, true, "x")'), null);
  assert.equal(call('len("abc", 1)'), 3);
  assert.equal(call('min(1, 2, 3, 4)'), 1);
});

test('injected functions override builtins of the same name', () => {
  const custom = createExpressionEngine({ functions: { len: () => 99 } });
  assert.equal(custom.evaluate(custom.compile('len("abc")', { mode: 'action' }), {}), 99);
});

test('injected functions are case-sensitive', () => {
  assert.throws(
    () => engine.evaluate(engine.compile('LEN("a")', { mode: 'filter' }), {}),
    (error) => error instanceof ExpressionError && error.code === 'unknown-function',
  );
});

test('injected function exceptions propagate unchanged', () => {
  const boom = new Error('boom');
  const custom = createExpressionEngine({
    functions: {
      explode() {
        throw boom;
      },
    },
  });
  assert.throws(
    () => custom.evaluate(custom.compile('explode()', { mode: 'action' }), {}),
    (error) => error === boom,
  );
});

test('functions do not see None arguments because the call is skipped', () => {
  let calls = 0;
  const custom = createExpressionEngine({
    functions: {
      probe() {
        calls += 1;
        return true;
      },
    },
  });
  assert.equal(custom.evaluate(custom.compile('probe(None)', { mode: 'action' }), {}), null);
  assert.equal(calls, 0);
});

test('number uses the engine decimal grammar (no leading/trailing bare dot)', () => {
  assert.equal(call('number(".5")'), null);
  assert.equal(call('number("1.")'), null);
  assert.equal(call('number("1e")'), null);
  assert.equal(call('number("-0")'), -0);
});

test('unknown functions with a None argument return None instead of erroring', () => {
  assert.equal(call('totallyUnknown(None)'), null);
});
