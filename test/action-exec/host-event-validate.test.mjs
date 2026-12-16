/**
 * B14 sendHostEvent 创建期校验。
 *
 * 先于实现编写。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { compile } from '../../src/expression/index.js';
import { validateActionAst } from '../../src/action-exec/validate.js';
import { assertInvalidInput } from './helpers.mjs';

function validate(source, options = { sessionId: 'sess-1' }) {
  return validateActionAst(compile(source, { mode: 'action' }), options);
}

test('validate sendHostEvent: 合法裸名/任意字符串字面量通过', () => {
  assert.doesNotThrow(() => validate('sendHostEvent("deploy.done")'));
  assert.doesNotThrow(() => validate(`sendHostEvent("deploy.done", '{"ok":true}')`));
  assert.doesNotThrow(() => validate(`sendHostEvent("deploy.done", 'plain text')`));
  assert.doesNotThrow(() => validate('sendHostEvent(name)'));
  assert.doesNotThrow(() => validate('sendHostEvent(name, data)'));
});

test('validate sendHostEvent: 非法字面量名拒绝', () => {
  for (const source of [
    'sendHostEvent("")',
    'sendHostEvent(123)',
    'sendHostEvent("a/b")',
    'sendHostEvent("var:x")',
    'sendHostEvent("bad-name")',
  ]) {
    assertInvalidInput(() => validate(source), source);
  }
});
