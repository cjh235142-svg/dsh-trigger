import test from 'node:test';
import assert from 'node:assert/strict';

import { TriggerCoreError } from '../../src/trigger-core/errors.js';

const CODES = ['invalid-config', 'invalid-input', 'internal-error'];

test('B10 errors: TriggerCoreError 是 Error 子类，name/code/message 正确', () => {
  for (const code of CODES) {
    const error = new TriggerCoreError(code, `message-${code}`);

    assert.ok(error instanceof Error, '必须继承 Error');
    assert.ok(error instanceof TriggerCoreError, '必须是 TriggerCoreError');
    assert.equal(error.name, 'TriggerCoreError');
    assert.equal(error.code, code);
    assert.equal(error.message, `message-${code}`);
    assert.equal(typeof error.stack, 'string');
  }
});

test('B10 errors: 三个 code 互不混淆，错误可被 catch 后按 code 分派', () => {
  const caught = [];
  for (const code of CODES) {
    try {
      throw new TriggerCoreError(code, code);
    } catch (error) {
      caught.push(error.code);
    }
  }
  assert.deepEqual(caught, CODES);
});
