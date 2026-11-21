import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createExpressionEngine,
  render,
  ExpressionError,
} from '../../src/expression/index.js';

const context = {
  getVar(name) {
    const values = {
      'time.hour': 9,
      mood: 'happy',
      flag: true,
      count: 3,
      nested: '{{mood}}',
      'global/weather': 'fine',
      '}}': 'braces',
    };
    return values[name];
  },
};

test('renders literal text unchanged and substitutes expressions', () => {
  assert.equal(render('现在是 {{time.hour}} 点', context), '现在是 9 点');
  assert.equal(render('{{mood}}!', context), 'happy!');
  assert.equal(render('a {{flag}} b {{count}} c', context), 'a true b 3 c');
});

test('renders multiple segments and leaves text without braces untouched', () => {
  assert.equal(render('no braces here', context), 'no braces here');
  assert.equal(render('', context), '');
  assert.equal(render('a }} b', context), 'a }} b');
  assert.equal(render('{{mood}} {{${global/weather}}}', context), 'happy fine');
});

test('None renders as an empty string', () => {
  assert.equal(render('x{{missing}}y', context), 'xy');
  assert.equal(render('{{!missing}}', context), '');
  assert.equal(render('{{missing || true}}', context), '');
  assert.equal(render('{{None}}', context), '');
});

test('booleans and numbers use String()', () => {
  assert.equal(render('{{true}}', context), 'true');
  assert.equal(render('{{false}}', context), 'false');
  assert.equal(render('{{1.5}}', context), '1.5');
  assert.equal(render('{{-0}}', context), '0');
});

test('empty and whitespace-only template expressions render empty', () => {
  assert.equal(render('a{{}}b', context), 'ab');
  assert.equal(render('a{{   }}b', context), 'ab');
  assert.equal(render('a{{\t\n}}b', context), 'ab');
});

test('}} inside strings does not close the expression', () => {
  assert.equal(render('{{ "}}" }}', context), '}}');
  assert.equal(render('{{ contains("a}}b", "}}") }}', context), 'true');
  assert.equal(render('{{${mood}}}', context), 'happy');
});

test('${...} works inside template expressions', () => {
  assert.equal(render('{{ ${mood} }}', context), 'happy');
  assert.equal(render('{{ ${} }}', context), '');
  assert.equal(render('{{ ${global/weather} }}', context), 'fine');
});

test('${...} outside template expressions stays literal', () => {
  assert.equal(render('literal ${mood} here', context), 'literal ${mood} here');
  assert.equal(render('${mood} {{mood}}', context), '${mood} happy');
});

test('a literal {{ is produced by an expression', () => {
  assert.equal(render('{{ "{{" }}', context), '{{');
  assert.equal(render('x{{ "{{" }}y', context), 'x{{y');
});

test('rendering happens only once', () => {
  assert.equal(render('{{nested}}', context), '{{mood}}');
});

test('no escape for template delimiters: a backslash is literal text', () => {
  assert.equal(render('\\{{mood}}', context), '\\happy');
});

test('unterminated template raises unterminated-template at the opening', () => {
  assert.throws(
    () => render('abc {{mood'),
    (error) => error instanceof ExpressionError
      && error.code === 'unterminated-template'
      && error.position === 4
      && error.source === 'abc {{mood',
  );
  assert.throws(
    () => render('{{ "abc }}'),
    (error) => error instanceof ExpressionError && error.code === 'unterminated-template',
  );
});

test('errors inside template expressions report offsets into the template', () => {
  assert.throws(
    () => render('abc {{ 1 + }}'),
    (error) => error instanceof ExpressionError
      && error.code === 'unexpected-token'
      && error.source === 'abc {{ 1 + }}'
      && error.position >= 6,
  );
  assert.throws(
    () => render('x {{nope()}}'),
    (error) => error instanceof ExpressionError
      && error.code === 'unknown-function'
      && error.position === 4
      && error.source === 'x {{nope()}}',
  );
  assert.throws(
    () => render('x {{ write = 1 }}'),
    (error) => error instanceof ExpressionError && error.code === 'write-not-allowed',
  );
});

test('template expressions are filter mode: no assignment, no special functions', () => {
  assert.throws(
    () => render('{{ x = 1 }}', { ...context, setVar() {} }),
    (error) => error instanceof ExpressionError && error.code === 'write-not-allowed',
  );
  assert.throws(
    () => render('{{ sendEvent("e") }}', { callSpecial() {} }),
    (error) => error instanceof ExpressionError && error.code === 'unknown-function',
  );
});

test('engine-specific injected functions work in templates', () => {
  const engine = createExpressionEngine({
    functions: { greet: (name) => `hi ${name}` },
  });
  assert.equal(engine.render('{{ greet("bob") }}', {}), 'hi bob');
  assert.equal(engine.render('{{ greet(mood) }}', context), 'hi happy');
});

test('invalid context values inside a template raise type-error', () => {
  assert.throws(
    () => render('{{ x }}', { getVar: () => [] }),
    (error) => error instanceof ExpressionError && error.code === 'type-error',
  );
});

test('plain ${} outside template expressions stays literal', () => {
  assert.equal(render('${} {{1}}', context), '${} 1');
});

test('semicolons are rejected inside template expressions', () => {
  assert.throws(
    () => render('{{1; 2}}', context),
    (error) => error instanceof ExpressionError && error.code === 'unexpected-token',
  );
});

test('non-string templates raise invalid-value', () => {
  for (const value of [null, 1, {}, []]) {
    assert.throws(
      () => render(value),
      (error) => error instanceof ExpressionError && error.code === 'invalid-value',
    );
  }
});

test('context and injected-function ExpressionErrors propagate unchanged', () => {
  const contextBoom = new ExpressionError('type-error', 'context boom', 3, 'ctx');
  assert.throws(
    () => render('{{ x }}', { getVar: () => { throw contextBoom; } }),
    (error) => error === contextBoom,
  );

  const functionBoom = new ExpressionError('type-error', 'function boom', 4, 'fn');
  const engine = createExpressionEngine({
    functions: {
      boom() {
        throw functionBoom;
      },
    },
  });
  assert.throws(
    () => engine.render('{{ boom() }}', {}),
    (error) => error === functionBoom,
  );
});
