import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createExpressionEngine,
  compile,
  evaluate,
  ExpressionError,
} from '../../src/expression/index.js';

const runFilter = (source, context = {}) => evaluate(compile(source), context);
const runAction = (source, context = {}) => evaluate(compile(source, { mode: 'action' }), context);

const typeError = (error) => error instanceof ExpressionError && error.code === 'type-error';

test('literals and arithmetic evaluate to scalars', () => {
  assert.equal(runFilter('1 + 2 * 3'), 7);
  assert.equal(runFilter('(1 + 2) * 3'), 9);
  assert.equal(runFilter('7 / 2'), 3.5);
  assert.equal(runFilter('7 % 2'), 1);
  assert.equal(runFilter('-5 + 2'), -3);
  assert.equal(runFilter('"abc"'), 'abc');
  assert.equal(runFilter('true'), true);
  assert.equal(runFilter('false'), false);
});

test('bare and ${...} variables pass their names verbatim to getVar', () => {
  const calls = [];
  const values = {
    'time.hour': 15,
    'global/weather': 'fine',
    mood: 'happy',
  };
  const context = {
    getVar(name) {
      calls.push(name);
      return values[name];
    },
  };

  assert.equal(runFilter('time.hour >= 12', context), true);
  assert.equal(runFilter('${global/weather} == "fine"', context), true);
  assert.equal(runFilter('mood', context), 'happy');
  assert.equal(runFilter('${ x }', { getVar: () => 'x' }), 'x');
  assert.deepEqual(calls, ['time.hour', 'global/weather', 'mood']);
});

test('missing variables become None and filter converts a top-level None to false', () => {
  assert.equal(runFilter('missing', { getVar: () => undefined }), false);
  assert.equal(runFilter('${}'), false);
  assert.equal(runFilter('null'), false);
  assert.equal(runAction('missing', { getVar: () => undefined }), null);
});

test('empty ${} never calls getVar', () => {
  let calls = 0;
  const context = { getVar: () => { calls += 1; } };
  assert.equal(runAction('${}'), null);
  assert.equal(calls, 0);
});

test('context getVar values are validated as scalars', () => {
  assert.throws(() => runFilter('x', { getVar: () => [] }), typeError);
  assert.throws(() => runFilter('x', { getVar: () => ({}) }), typeError);
  assert.throws(() => runFilter('x', { getVar: () => () => 1 }), typeError);
  assert.equal(runAction('x', { getVar: () => undefined }), null);
});

test('missing context methods raise missing-context', () => {
  assert.throws(
    () => runFilter('x', {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
  assert.throws(
    () => runAction('x = 1', {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
  assert.throws(
    () => runAction('sendEvent("e")', {}),
    (error) => error instanceof ExpressionError && error.code === 'missing-context',
  );
});

test('context exceptions propagate unchanged', () => {
  const boom = new Error('boom');
  assert.throws(
    () => runFilter('x', { getVar: () => { throw boom; } }),
    (error) => error === boom,
  );
  assert.throws(
    () => runAction('x = 1', { setVar: () => { throw boom; } }),
    (error) => error === boom,
  );
});

test('&& short-circuits false and None on the left', () => {
  assert.equal(runAction('true && true'), true);
  assert.equal(runAction('true && false'), false);
  assert.equal(runAction('false && true'), false);
  assert.equal(runAction('true && None'), null);
  assert.equal(runAction('None && true'), null);
  assert.equal(runAction('false && None'), false);
});

test('&& does not evaluate the skipped right side', () => {
  const calls = [];
  const engine = createExpressionEngine({
    functions: {
      touch() {
        calls.push('touch');
        return true;
      },
    },
  });
  const context = {};

  assert.equal(engine.evaluate(engine.compile('false && touch()'), context), false);
  assert.equal(engine.evaluate(engine.compile('None && touch()'), context), false);
  assert.equal(calls.length, 0);

  assert.equal(engine.evaluate(engine.compile('false && (1 + "x")'), context), false);
  assert.equal(engine.evaluate(engine.compile('None && (1 + "x")'), context), false);
});

test('&& requires boolean or None operands', () => {
  assert.throws(() => runAction('1 && true'), typeError);
  assert.throws(() => runAction('true && 1'), typeError);
  assert.throws(() => runAction('"x" && true'), typeError);
});

test('|| short-circuits true and handles false / None as documented', () => {
  assert.equal(runAction('true || false'), true);
  assert.equal(runAction('true || None'), true);
  assert.equal(runAction('false || true'), true);
  assert.equal(runAction('false || false'), false);
  assert.equal(runAction('false || None'), null);
  assert.equal(runAction('None || true'), null);
  assert.equal(runAction('None || false'), null);
  assert.equal(runAction('None || None'), null);
});

test('|| evaluates the right side after None on the left and type-checks it', () => {
  const calls = [];
  const engine = createExpressionEngine({
    functions: {
      touch() {
        calls.push('touch');
        return true;
      },
    },
  });

  assert.equal(engine.evaluate(engine.compile('None || touch()', { mode: 'action' }), {}), null);
  assert.equal(calls.length, 1);

  assert.equal(engine.evaluate(engine.compile('true || touch()'), {}), true);
  assert.equal(calls.length, 1);

  assert.equal(engine.evaluate(engine.compile('false || touch()'), {}), true);
  assert.equal(calls.length, 2);

  assert.throws(
    () => engine.evaluate(engine.compile('None || 1', { mode: 'action' }), {}),
    typeError,
  );
  assert.throws(() => runAction('1 || false'), typeError);
});

test('logical operators do not use truthiness for non-boolean values', () => {
  assert.throws(() => runAction('1 && true'), typeError);
  assert.throws(() => runAction('false || 1'), typeError);
  assert.equal(runAction('!true'), false);
  assert.equal(runAction('!false'), true);
  assert.equal(runAction('!None'), null);
  assert.throws(() => runAction('!1'), typeError);
});

test('None propagates through unary and non-logical binary operators', () => {
  for (const source of [
    'None == None',
    'None != None',
    'None != "x"',
    'None < 1',
    'None + 1',
    '1 + None',
    'None * 2',
    'None & 1',
    'None | 1',
    'None ^ 1',
    '-None',
    '~None',
  ]) {
    assert.equal(runAction(source), null, `expected None for ${source}`);
  }
});

test('arithmetic does not concatenate strings and errors on mixed types', () => {
  assert.throws(() => runAction('"a" + "b"'), typeError);
  assert.throws(() => runAction('1 + "2"'), typeError);
  assert.throws(() => runAction('"2" - 1'), typeError);
  assert.throws(() => runAction('1 * true'), typeError);
  assert.throws(() => runAction('1 / "2"'), typeError);
  assert.throws(() => runAction('1 % true'), typeError);
});

test('division and modulo by zero return None', () => {
  assert.equal(runAction('1 / 0'), null);
  assert.equal(runAction('0 / 0'), null);
  assert.equal(runAction('1 % 0'), null);
  assert.equal(runAction('1 / -0'), null);
});

test('bitwise operators use JS ToInt32 semantics', () => {
  assert.equal(runAction('5 & 3'), 1);
  assert.equal(runAction('5 | 3'), 7);
  assert.equal(runAction('5 ^ 3'), 6);
  assert.equal(runAction('~0'), -1);
  assert.equal(runAction('4294967295 | 0'), -1);
  assert.throws(() => runAction('"5" & 3'), typeError);
});

test('equality is strict, with None dominate and cross-type rules', () => {
  assert.equal(runAction('1 == 1'), true);
  assert.equal(runAction('1 == 1.0'), true);
  assert.equal(runAction('true == true'), true);
  assert.equal(runAction('true == false'), false);
  assert.equal(runAction('"a" == "a"'), true);
  assert.equal(runAction('"1" == 1'), false);
  assert.equal(runAction('"1" != 1'), true);
  assert.equal(runAction('true == 1'), false);
  assert.equal(runAction('null != "x"'), null);
});

test('relational comparison returns false for mixed types and booleans', () => {
  assert.equal(runAction('1 < 2'), true);
  assert.equal(runAction('2 <= 2'), true);
  assert.equal(runAction('3 > 2'), true);
  assert.equal(runAction('3 >= 4'), false);
  assert.equal(runAction('"a" < "b"'), true);
  assert.equal(runAction('"b" <= "a"'), false);
  assert.equal(runAction('1 < "2"'), false);
  assert.equal(runAction('"1" < 2'), false);
  assert.equal(runAction('true < false'), false);
  assert.equal(runAction('false >= false'), false);
});

test('function arguments are evaluated left-to-right; any None skips the call', () => {
  const calls = [];
  const engine = createExpressionEngine({
    functions: {
      mark() {
        calls.push('mark');
        return 1;
      },
      sum(...args) {
        calls.push('sum');
        return args.reduce((a, b) => a + b, 0);
      },
    },
  });

  assert.equal(engine.evaluate(engine.compile('sum(1, 2, 3)', { mode: 'action' }), {}), 6);
  assert.deepEqual(calls, ['sum']);
  calls.length = 0;

  assert.equal(engine.evaluate(engine.compile('sum(None, mark())', { mode: 'action' }), {}), null);
  assert.deepEqual(calls, ['mark']);
  calls.length = 0;

  assert.equal(engine.evaluate(engine.compile('sum(1, mark())', { mode: 'action' }), {}), 2);
  assert.deepEqual(calls, ['mark', 'sum']);
});

test('function return values are normalized and validated', () => {
  const engine = createExpressionEngine({
    functions: {
      returnsUndefined() {},
      returnsObject() {
        return {};
      },
    },
  });
  assert.equal(engine.evaluate(engine.compile('returnsUndefined()', { mode: 'action' }), {}), null);
  assert.throws(
    () => engine.evaluate(engine.compile('returnsObject()', { mode: 'action' }), {}),
    typeError,
  );
});

test('special functions are action-only and receive evaluated arguments', () => {
  const calls = [];
  const context = {
    callSpecial(name, args) {
      calls.push([name, args]);
      return 'sent';
    },
  };

  assert.equal(runAction('sendEvent("mood.changed")', context), 'sent');
  assert.deepEqual(calls, [['sendEvent', ['mood.changed']]]);

  assert.equal(runAction('sendPrompt("hi there")', context), 'sent');
  assert.deepEqual(calls.at(-1), ['sendPrompt', ['hi there']]);

  assert.throws(
    () => runFilter('sendEvent("e")', { callSpecial: () => 'sent' }),
    (error) => error instanceof ExpressionError && error.code === 'unknown-function',
  );
  assert.equal(calls.length, 2);
});

test('special functions are not called when an argument is None', () => {
  let calls = 0;
  const context = { callSpecial: () => { calls += 1; return 'sent'; } };
  assert.equal(runAction('sendEvent(None)', context), null);
  assert.equal(runAction('sendEvent(missing)', { ...context, getVar: () => undefined }), null);
  assert.equal(calls, 0);
});

test('special function results are normalized as scalars', () => {
  assert.equal(
    runAction('sendEvent("e")', { callSpecial: () => undefined }),
    null,
  );
  assert.equal(
    runAction('sendEvent("e")', { callSpecial: () => 3 }),
    3,
  );
  assert.throws(
    () => runAction('sendEvent("e")', { callSpecial: () => [] }),
    typeError,
  );
});

test('unknown functions raise unknown-function with a useful position', () => {
  assert.throws(
    () => runFilter('1 + nope()'),
    (error) => error instanceof ExpressionError
      && error.code === 'unknown-function'
      && error.position === 4
      && error.source === '1 + nope()',
  );
  assert.throws(
    () => runFilter('LEN("a")'),
    (error) => error instanceof ExpressionError && error.code === 'unknown-function',
  );
});

test('action assignments call setVar, including with None, and evaluate in order', () => {
  const writes = [];
  let stored = 0;
  const context = {
    getVar: () => stored,
    setVar(name, value) {
      writes.push([name, value]);
      if (name === 'x' && typeof value === 'number') stored = value;
    },
  };

  assert.equal(runAction('x = 1; x + 1', context), 2);
  assert.deepEqual(writes, [['x', 1]]);

  writes.length = 0;
  assert.equal(runAction('x = None', context), null);
  assert.deepEqual(writes, [['x', null]]);

  writes.length = 0;
  assert.equal(runAction('${global/y} = "v"', context), null);
  assert.deepEqual(writes, [['global/y', 'v']]);
});

test('action statement values and ordering', () => {
  assert.equal(runAction(''), null);
  assert.equal(runAction(';'), null);
  assert.equal(runAction('1; 2; 3'), 3);
  assert.equal(runAction('x = 1', { setVar() {} }), null);
  assert.equal(runAction('false'), false);
  assert.equal(runAction('None'), null);
});

test('an error stops the remaining action statements', () => {
  const writes = [];
  const context = { setVar: (name, value) => writes.push([name, value]) };
  assert.throws(
    () => runAction('a = 1; 1 + "x"; b = 2', context),
    typeError,
  );
  assert.deepEqual(writes, [['a', 1]]);
});

test('filter evaluation converts only the top-level None to false', () => {
  assert.equal(runFilter('None'), false);
  assert.equal(runFilter('missing', { getVar: () => undefined }), false);
  assert.equal(runFilter('1'), 1);
  assert.equal(runFilter('"x"'), 'x');
  assert.equal(runFilter('false'), false);
  assert.equal(runFilter('None == None'), false);
});

test('evaluate rejects values that are not compiled programs', () => {
  for (const value of [null, undefined, 1, 'x', {}, { type: 'program' }]) {
    assert.throws(
      () => evaluate(value),
      (error) => error instanceof ExpressionError && error.code === 'invalid-value',
    );
  }
});

test('each variable occurrence calls getVar again (no caching)', () => {
  let reads = 0;
  const context = {
    getVar() {
      reads += 1;
      return 1;
    },
  };
  assert.equal(runAction('x + x', context), 2);
  assert.equal(reads, 2);
});

test('each function occurrence calls the function again (no memoization)', () => {
  let calls = 0;
  const engine = createExpressionEngine({
    functions: {
      tick() {
        calls += 1;
        return 1;
      },
    },
  });
  assert.equal(engine.evaluate(engine.compile('tick() + tick()', { mode: 'action' }), {}), 2);
  assert.equal(calls, 2);
});

test('assignment accepts bare dotted variable names', () => {
  const writes = [];
  assert.equal(runAction('time.hour = -1', { setVar: (name, value) => writes.push([name, value]) }), null);
  assert.deepEqual(writes, [['time.hour', -1]]);
});

test('action mode requires callSpecial for every non-builtin function', () => {
  for (const source of ['sendEvent("e")', 'typo("e")']) {
    assert.throws(
      () => runAction(source, {}),
      (error) => error instanceof ExpressionError && error.code === 'missing-context',
    );
  }

  const calls = [];
  runAction('typo("e")', {
    callSpecial(name, args) {
      calls.push([name, args]);
      return null;
    },
  });
  assert.deepEqual(calls, [['typo', ['e']]]);
});

test('nested special calls evaluate arguments first and skip the outer call on None', () => {
  const calls = [];
  const context = {
    callSpecial(name, args) {
      calls.push([name, args]);
      return null;
    },
  };
  assert.equal(runAction('sendEvent(sendPrompt("x"))', context), null);
  assert.deepEqual(calls, [['sendPrompt', ['x']]]);
});

test('a special function returning None short-circuits && but returning a non-boolean is a type error', () => {
  let calls = 0;
  const noneContext = {
    callSpecial() {
      calls += 1;
      return null;
    },
  };
  assert.equal(runAction('sendEvent("a") && sendEvent("b")', noneContext), null);
  assert.equal(calls, 1);

  const scalarContext = {
    callSpecial() {
      return 'ok';
    },
  };
  assert.throws(
    () => runAction('sendEvent("a") && sendEvent("b")', scalarContext),
    typeError,
  );
});

test('a filter top-level None returned by a function becomes false', () => {
  const engine = createExpressionEngine({
    functions: { nothing: () => undefined },
  });
  assert.equal(engine.evaluate(engine.compile('nothing()'), {}), false);
});

test('${...} can name keyword-looking variables', () => {
  const names = [];
  const context = {
    getVar(name) {
      names.push(name);
      return `v:${name}`;
    },
  };
  assert.equal(runAction('${null}', context), 'v:null');
  assert.equal(runAction('${true}', context), 'v:true');
  assert.deepEqual(names, ['null', 'true']);
});
