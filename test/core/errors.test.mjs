import test from 'node:test';
import assert from 'node:assert/strict';

import { StoreError } from '../../src/core/errors.js';

test('errors: StoreError 字段与原型链', () => {
  const error = new StoreError('storage-error', 'disk full');
  assert.ok(error instanceof Error);
  assert.ok(error instanceof StoreError);
  assert.equal(error.name, 'StoreError');
  assert.equal(error.code, 'storage-error');
  assert.equal(error.message, 'disk full');
  assert.equal(error.cause, undefined);
});

test('errors: StoreError 保留 cause', () => {
  const cause = new Error('EACCES');
  const error = new StoreError('storage-error', '写入失败', { cause });
  assert.equal(error.cause, cause);

  const noCause = new StoreError('invalid-input', 'bad', { cause: undefined });
  assert.equal('cause' in noCause, false, '未提供的 cause 不应出现该字段');
});

test('errors: StoreError 支持全部 code', () => {
  for (const code of ['storage-error', 'invalid-input', 'not-found', 'format-version']) {
    const error = new StoreError(code, code);
    assert.equal(error.code, code);
    assert.equal(error.name, 'StoreError');
  }
});
