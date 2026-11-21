import test from 'node:test';
import assert from 'node:assert/strict';

import { tokenize, ExpressionError } from '../../src/expression/index.js';

function withoutEof(source) {
  return tokenize(source).filter((token) => token.type !== 'eof');
}

test('tokenizes number literals allowed by the grammar', () => {
  const values = withoutEof('0 123 1.5 1e3 1.5e-2 1E+2').map((token) => token.value);
  assert.deepEqual(values, [0, 123, 1.5, 1000, 0.015, 100]);
  assert.ok(withoutEof('123').every((token) => token.type === 'number'));
});

test('rejects malformed numbers as parse-error', () => {
  for (const source of ['.5', '1.', '1e', '1e+', '1abc', '1_000', '1.2.3', '0x10']) {
    assert.throws(
      () => tokenize(source),
      (error) => error instanceof ExpressionError && error.code === 'parse-error',
      `expected parse-error for ${source}`,
    );
  }
});

test('tokenizes string escapes', () => {
  const source = String.raw`"a\\b\n\t\r\u0041"`;
  const [token] = withoutEof(source);
  assert.equal(token.type, 'string');
  assert.equal(token.value, 'a\\b\n\t\rA');

  assert.equal(withoutEof(String.raw`'it\'s'`)[0].value, "it's");
  assert.equal(withoutEof(String.raw`"say \"hi\""`)[0].value, 'say "hi"');
  assert.equal(withoutEof(String.raw`'\u4f60\u597d'`)[0].value, '你好');
});

test('rejects unknown escapes and unterminated strings', () => {
  assert.throws(
    () => tokenize(String.raw`"a\q"`),
    (error) => error instanceof ExpressionError
      && error.code === 'parse-error'
      && error.position === 2,
  );

  assert.throws(
    () => tokenize('1 + "abc'),
    (error) => error instanceof ExpressionError
      && error.code === 'unterminated-string'
      && error.position === 4
      && error.source === '1 + "abc',
  );

  assert.throws(
    () => tokenize(String.raw`"\u12"`),
    (error) => error instanceof ExpressionError && error.code === 'parse-error',
  );
});

test('tokenizes ${...} variables, trimming inner whitespace', () => {
  assert.deepEqual(withoutEof('${x}'), [{ type: 'variable', value: 'x', start: 0 }]);
  assert.equal(withoutEof('${  x  }')[0].value, 'x');
  assert.equal(withoutEof('${global/weather}')[0].value, 'global/weather');
  assert.equal(withoutEof('${session-1/mood}')[0].value, 'session-1/mood');
  assert.equal(withoutEof('${}')[0].value, '');
  assert.equal(withoutEof('${   }')[0].value, '');
  assert.equal(withoutEof('${a:b.c}')[0].value, 'a:b.c');
});

test('rejects unterminated or malformed variable syntax', () => {
  assert.throws(
    () => tokenize('${foo'),
    (error) => error instanceof ExpressionError
      && error.code === 'unterminated-variable'
      && error.position === 0,
  );
  assert.throws(
    () => tokenize('$foo'),
    (error) => error instanceof ExpressionError && error.code === 'parse-error',
  );
});

test('tokenizes bare identifiers, including dots', () => {
  assert.deepEqual(withoutEof('time.hour').map(({ type, value }) => [type, value]), [
    ['identifier', 'time.hour'],
  ]);
  assert.equal(withoutEof('_x')[0].value, '_x');
  assert.equal(withoutEof('A9.b_2')[0].value, 'A9.b_2');
});

test('tokenizes literal keywords, but only the exact spellings', () => {
  assert.deepEqual(withoutEof('true false'), [
    { type: 'boolean', value: true, start: 0 },
    { type: 'boolean', value: false, start: 5 },
  ]);
  assert.deepEqual(withoutEof('null None none').map(({ type, value }) => [type, value]), [
    ['null', null],
    ['null', null],
    ['null', null],
  ]);
  assert.equal(withoutEof('True')[0].type, 'identifier');
  assert.equal(withoutEof('noneValue')[0].type, 'identifier');
});

test('tokenizes operators with longest-match-first', () => {
  const source = '|| && | ^ & == != < <= > >= + - * / % ! ~ ( ) , ; =';
  assert.deepEqual(withoutEof(source).map((token) => token.value), [
    '||', '&&', '|', '^', '&', '==', '!=', '<', '<=', '>', '>=',
    '+', '-', '*', '/', '%', '!', '~', '(', ')', ',', ';', '=',
  ]);
  assert.ok(withoutEof(source).every((token) => token.type === 'operator'));
});

test('records 0-based token start offsets and ends with eof', () => {
  const tokens = tokenize('1 + foo');
  assert.deepEqual(tokens.map((token) => token.start), [0, 2, 4, 7]);
  assert.deepEqual(tokens.at(-1), { type: 'eof', value: null, start: 7 });
  assert.equal(tokenize('')[0].type, 'eof');
});

test('skips whitespace (space, tab, newline, carriage return) and has no comments', () => {
  assert.equal(withoutEof(' \t\r\n 1 \t\r\n ').length, 1);
  assert.throws(
    () => tokenize('# comment'),
    (error) => error instanceof ExpressionError && error.code === 'parse-error',
  );
});

test('unknown characters raise parse-error at their offset', () => {
  assert.throws(
    () => tokenize('1 + @'),
    (error) => error instanceof ExpressionError
      && error.code === 'parse-error'
      && error.position === 4
      && error.source === '1 + @',
  );
});
